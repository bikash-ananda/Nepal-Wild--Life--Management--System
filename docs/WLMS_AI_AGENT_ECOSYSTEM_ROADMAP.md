# WLMS AI Agent Ecosystem — Conservation-first Architecture

## Design principle

Build a small number of accountable specialist agents around one shared WLMS data and evidence platform. Do not create a separate database, memory store, or vector index for every agent. Agents share the canonical Master Species catalogue and permission-aware APIs. Each agent owns a narrow responsibility, uses approved tools, and hands consequential decisions to a human.

## Core coordination

### 1. Project Director / Conservation Programme Orchestrator
Owns the outcome roadmap, milestones, dependencies, delivery evidence and cross-agent task routing. It measures conservation outcomes, not feature count. It cannot approve its own milestone or bypass human approvals.

### 2. Data & Master Biodiversity Agent
Owns data quality, taxonomy provenance, record reconciliation, data lifecycle, retention inspection, storage/cost monitoring and governed master-data synchronization. It never invents authoritative species facts and never deletes or merges records autonomously.

## Specialist agents (recommended order)

| Priority | Agent | Main responsibility | Human gate |
|---|---|---|---|
| P0 | Data & Master Biodiversity Agent | Canonical taxonomy, provenance, quality, lifecycle and data governance | Approve taxonomy publish, merge, delete, external sync |
| P0 | Field Observation & Case Triage Agent | Convert voice/photo/GPS submissions into structured drafts; detect missing fields and route reports | Reviewer confirms species, location, incident severity |
| P0 | Wildlife Identification & Evidence Agent | Use pretrained vision/audio models to propose species candidates with confidence and evidence | Human confirmation for consequential identification |
| P1 | Human–Wildlife Conflict Early Warning Agent | Combine verified reports, time, habitat and approved sensor signals to estimate risk and notify field teams | Ranger/administrator approves public warning or intervention |
| P1 | Camera, Sensor & Edge Operations Agent | Monitor camera/ESP32 health, stream availability, battery/network status and event metadata | Human approval for PTZ, siren, light or physical deterrent |
| P1 | Conservation Response Coordinator | Assign verified incidents, recommend response protocols, track acknowledgement and closure | Human controls dispatch and physical action |
| P2 | Habitat & Ecosystem Monitoring Agent | Analyze approved satellite, weather, vegetation, water and field datasets for habitat change | Expert validates ecological interpretation |
| P2 | Research & Knowledge Synthesis Agent | Summarize studies, laws, conservation plans and evidence with citations and uncertainty | Researcher validates publication and policy advice |
| P2 | Community & Multilingual Engagement Agent | Nepali/local-language reporting help, education, accessible notices and feedback | Staff approve official notices and sensitive messaging |
| P3 | Conservation Impact & Policy Analytics Agent | Evaluate interventions, trends, species recovery and programme indicators | Analysts validate causal claims and public reporting |

## Shared services (not separate agents)

- Canonical Master Species and location/administrative reference data.
- Permission-aware API and audit trail.
- Evidence/provenance registry with source, licence, timestamp, model/version and reviewer.
- Model registry and inference gateway for pretrained models.
- Event bus / task queue with bounded retries and expiry.
- Notification service with deduplication and rate limits.
- Retention and legal-hold registry.
- Human review and approval inbox.
- Project Director milestone/evidence board.

Avoid separate per-agent vector databases, copied species catalogues, duplicated media stores and indefinite conversation logs. Use database search and existing records first; introduce embeddings only when a measurable retrieval need justifies the storage and maintenance cost.

## Safety and quality rules

1. Agents propose; authorized humans publish, merge, delete, dispatch or operate physical equipment.
2. Every biological identification and conservation claim carries provenance, confidence, model/version and review status.
3. Never expose exact locations of endangered or vulnerable species to public interfaces.
4. No autonomous deterrence, siren, PTZ, animal handling, capture, or relocation.
5. Use pretrained models and external inference where practical; keep edge devices lightweight.
6. Keep only the minimum data required for a defined conservation purpose.
7. No agent-specific shadow database or unlimited memory. Shared retention policies apply.
8. Measure precision/recall, false-alert rate, response time, verified case closure and conservation impact before scaling.

## Delivery sequence

1. Complete Data & Master Biodiversity Agent, including storage lifecycle visibility and approved Master Data integration.
2. Complete field observation triage and human review workflow.
3. Validate species identification models on locally sourced, consented and reviewed data.
4. Pilot conflict early warning and notifications in Pokhara with clear false-alarm controls.
5. Add camera/IoT health and safe operator-controlled response.
6. Add habitat, research, community and impact analytics after data provenance is mature.
7. Expand to additional municipalities/species only after field validation, governance, funding and operational ownership are demonstrated.
