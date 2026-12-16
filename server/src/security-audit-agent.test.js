import test from "node:test";
import assert from "node:assert/strict";
import { createSecurityAuditAgent } from "./security-audit-agent.js";

const configuredEnv = {
  WLMS_SECURITY_REVIEW_LLM_URL: "https://security-model.example/v1",
  WLMS_SECURITY_REVIEW_LLM_MODEL: "security-review-model",
  WLMS_SECURITY_REVIEW_LLM_API_KEY: "test-model-key",
  WLMS_GITHUB_REVIEW_TOKEN: "read-only-test-token",
};

function response(payload, ok = true) {
  return { ok, async json() { return payload; } };
}

test("Security Agent fails closed when separate reviewer credentials are absent", async () => {
  const agent = createSecurityAuditAgent({ env: {}, fetchImpl: async () => { throw new Error("must not fetch"); } });
  const result = await agent({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } } });
  assert.equal(result.status, "security_agent_unconfigured");
});

test("Security Agent requires a valid pull request number", async () => {
  const agent = createSecurityAuditAgent({ env: configuredEnv, fetchImpl: async () => { throw new Error("must not fetch"); } });
  const result = await agent({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: "not-a-number" } } });
  assert.equal(result.status, "needs_pull_request_number");
});

test("Security Agent performs read-only GitHub retrieval and returns a non-authorizing report", async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    url = String(url);
    requests.push({ url, method: options.method });
    if (url.endsWith("/pulls/28")) return response({
      title: "Shared orchestration foundation",
      state: "closed",
      merged: true,
      html_url: "https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/pull/28",
      base: { ref: "main", sha: "base-sha", repo: { full_name: "bikash-ananda/Nepal-Wild--Life--Management--System" } },
      head: { sha: "head-sha", repo: { full_name: "bikash-ananda/Nepal-Wild--Life--Management--System" } },
    });
    if (url.includes("/pulls/28/files")) return response([{ filename: "server/src/agents.js", status: "modified", additions: 2, deletions: 1, patch: "@@ -1 +1 @@\n-safe\n+changed" }]);
    if (url === "https://security-model.example/v1/chat/completions") return response({
      choices: [{ message: { content: JSON.stringify({ verdict: "findings", summary: "One issue found.", findings: [{ severity: "high", file: "server/src/agents.js", issue: "Example issue", recommendation: "Add a guard." }], tests: ["Add a regression test."] }) } }],
    });
    throw new Error("Unexpected URL: " + url);
  };
  const agent = createSecurityAuditAgent({
    env: configuredEnv,
    fetchImpl,
    now: () => new Date("2026-12-16T06:30:00.000Z"),
  });
  const result = await agent({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: 28 } } });
  assert.equal(result.status, "review_completed");
  assert.equal(result.report.verdict, "findings");
  assert.equal(result.report.retrospective, true);
  assert.equal(result.report.merge_authorized, undefined);
  assert.equal(result.report.permissions.github_access, "read_only");
  assert.equal(result.report.permissions.merge, false);
  assert.ok(requests.filter((item) => item.url.startsWith("https://api.github.com/")).every((item) => item.method === "GET"));
  assert.equal(requests.find((item) => item.url.startsWith("https://security-model.example")).method, "POST");
});

test("Security Agent blocks a pull request from another repository", async () => {
  const agent = createSecurityAuditAgent({
    env: configuredEnv,
    fetchImpl: async () => response({
      title: "Untrusted PR",
      state: "open",
      merged: false,
      html_url: "https://github.com/other/repo/pull/1",
      base: { repo: { full_name: "other/repo" } },
      head: { repo: { full_name: "other/repo" } },
    }),
  });
  const result = await agent({ task: { requested_capability: "secure_code_review", payload: { pull_request_number: 1 } } });
  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "pull_request_repository_mismatch");
});
