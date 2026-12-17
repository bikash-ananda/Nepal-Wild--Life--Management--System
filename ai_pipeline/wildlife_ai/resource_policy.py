"""Fail-closed resource admission policy for WLMS model workers.

This module does not load models or inspect the host. The worker supplies a
fresh ResourceSnapshot and benchmark-derived ModelProfile before requesting a
lease. Unknown model memory requirements must not be guessed.
"""
from __future__ import annotations

from dataclasses import dataclass
from threading import Lock
from typing import Optional


@dataclass(frozen=True)
class ResourceSnapshot:
    total_bytes: int
    available_bytes: int
    system_reserve_bytes: int

    def __post_init__(self) -> None:
        values = (self.total_bytes, self.available_bytes, self.system_reserve_bytes)
        if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
            raise ValueError("memory values must be integer bytes")
        if self.total_bytes <= 0:
            raise ValueError("total_bytes must be positive")
        if self.available_bytes < 0 or self.available_bytes > self.total_bytes:
            raise ValueError("available_bytes must be between zero and total memory")
        if self.system_reserve_bytes < 0 or self.system_reserve_bytes >= self.total_bytes:
            raise ValueError("system reserve must be non-negative and below total memory")


@dataclass(frozen=True)
class ModelProfile:
    model_id: str
    measured_peak_bytes: int
    safety_multiplier: float = 1.25
    max_parallel_inferences: int = 1

    def __post_init__(self) -> None:
        if not isinstance(self.model_id, str) or not self.model_id.strip():
            raise ValueError("model_id must be a non-empty string")
        if isinstance(self.measured_peak_bytes, bool) or not isinstance(self.measured_peak_bytes, int) or self.measured_peak_bytes <= 0:
            raise ValueError("measured_peak_bytes must be a positive integer byte count")
        if isinstance(self.safety_multiplier, bool) or not isinstance(self.safety_multiplier, (int, float)) or not 1.0 <= self.safety_multiplier <= 4.0:
            raise ValueError("safety_multiplier must be a number between 1 and 4")
        if isinstance(self.max_parallel_inferences, bool) or self.max_parallel_inferences != 1:
            raise ValueError("initial WLMS CPU policy permits one inference per worker")

    @property
    def admission_bytes(self) -> int:
        return int(self.measured_peak_bytes * self.safety_multiplier)


@dataclass(frozen=True)
class ResourceDecision:
    admitted: bool
    required_bytes: int
    usable_bytes: int
    reason: str


@dataclass(frozen=True)
class ModelLease:
    lease_id: int
    model_id: str
    reserved_bytes: int


def evaluate_admission(snapshot: ResourceSnapshot, profile: ModelProfile) -> ResourceDecision:
    """Admit only when measured peak plus margin fits above the system reserve."""
    usable = max(0, snapshot.available_bytes - snapshot.system_reserve_bytes)
    required = profile.admission_bytes
    admitted = required <= usable
    return ResourceDecision(
        admitted=admitted,
        required_bytes=required,
        usable_bytes=usable,
        reason="memory_budget_satisfied" if admitted else "insufficient_memory_keep_job_queued",
    )


class ModelLeaseManager:
    """Process-local single-heavy-model gate; not a distributed lock or loader."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._next_id = 1
        self._active: Optional[ModelLease] = None

    def acquire(self, snapshot: ResourceSnapshot, profile: ModelProfile) -> tuple[Optional[ModelLease], ResourceDecision]:
        decision = evaluate_admission(snapshot, profile)
        if not decision.admitted:
            return None, decision
        with self._lock:
            if self._active is not None:
                return None, ResourceDecision(
                    admitted=False,
                    required_bytes=decision.required_bytes,
                    usable_bytes=decision.usable_bytes,
                    reason="another_model_lease_is_active",
                )
            lease = ModelLease(self._next_id, profile.model_id, decision.required_bytes)
            self._next_id += 1
            self._active = lease
            return lease, decision

    def release(self, lease: ModelLease) -> bool:
        """Release only the exact active lease; stale/double releases are harmless."""
        with self._lock:
            if self._active != lease:
                return False
            self._active = None
            return True

    @property
    def active_lease(self) -> Optional[ModelLease]:
        with self._lock:
            return self._active
