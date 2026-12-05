// agentvault_env_missing.test.ts — Agent Vault env loading, missing case.
//
// With an empty KEYS_DIR (no agentvault.env), the gate must report
// "not connected" and requireAvKey must throw the ⛔ operator-step error
// that points at the dashboard checklist — the failure mode every av_*
// script relies on instead of proceeding without a key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "asr-test-keys-empty-"));
process.env.KEYS_DIR = dir;
delete process.env.SELF_AGENT_PAY_API_KEY;

const av = await import("../agents/agentvault.ts");

test("no key file means not connected", () => {
  assert.equal(av.avConnected(), false);
});

test("requireAvKey throws the operator-step error naming the dashboard", () => {
  assert.throws(
    () => av.requireAvKey(),
    /⛔ STOP — no Agent Vault API key\.[\s\S]*app\.agentvault\.io/,
  );
});

test("AV_ENV_PATH resolves inside KEYS_DIR, never inside the repo", () => {
  assert.equal(av.AV_ENV_PATH, join(dir, "agentvault.env"));
});
