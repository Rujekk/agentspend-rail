// agentvault_env.test.ts — Agent Vault env loading, connected case.
//
// agentvault.ts reads the operator's agentvault.env from KEYS_DIR. This
// test points KEYS_DIR at a throwaway temp dir with a FAKE key (never the
// real one) and verifies parsing, defaults, and the connected gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "asr-test-keys-"));
process.env.KEYS_DIR = dir;
delete process.env.SELF_AGENT_PAY_API_KEY;
delete process.env.SELF_AGENT_PAY_PROXY_URL;
delete process.env.SELF_AGENT_PAY_API_URL;
writeFileSync(
  join(dir, "agentvault.env"),
  [
    "# fake operator env for tests — not a real key",
    "SELF_AGENT_PAY_API_KEY=av_test_fake_000000000000000000000000",
    "SIGNUP_EMAIL=agent@example.com",
    "",
  ].join("\n"),
);

const av = await import("../agents/agentvault.ts");

test("a present key file connects, without the key ever being the real one", () => {
  assert.equal(av.avConnected(), true);
  assert.doesNotThrow(() => av.requireAvKey());
  assert.equal(process.env.SELF_AGENT_PAY_API_KEY, "av_test_fake_000000000000000000000000");
});

test("proxy and API URLs default to the Agent Vault endpoints", () => {
  av.loadAvEnv();
  assert.equal(process.env.SELF_AGENT_PAY_PROXY_URL, "wss://proxy.agentvault.io/v1");
  assert.equal(process.env.SELF_AGENT_PAY_API_URL, "https://api.agentvault.io");
});

test("loadAvEnv does not override values already in the environment", () => {
  process.env.SELF_AGENT_PAY_API_URL = "https://example.invalid/custom";
  av.loadAvEnv();
  assert.equal(process.env.SELF_AGENT_PAY_API_URL, "https://example.invalid/custom");
});
