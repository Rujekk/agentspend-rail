// agentvault.ts — shared helpers for the Agent Vault (Self) track pivot.
//
// The agent's Agent Vault credentials live ONLY in the keys dir, in a file
// named agentvault.env (KEY=VALUE lines), created by the operator from the
// dashboard. Nothing here ever prints the API key; scripts print handles,
// labels and tx hashes only.
//
//   SELF_AGENT_PAY_API_KEY   av_… (shown once in the dashboard)
//   SELF_AGENT_PAY_PROXY_URL wss://proxy.agentvault.io/v1 (default)
//   SELF_AGENT_PAY_API_URL   https://api.agentvault.io (default)
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { KEYS_DIR } from "./lib.js";

export const AV_ENV_PATH = join(KEYS_DIR, "agentvault.env");

export const OPERATOR_STEP_HINT = [
  "Agent Vault is not connected yet. The operator must, at https://app.agentvault.io:",
  "  1. Sign in with email (account is created on first sign-in; stay on the FREE plan,",
  "     decline any Plus trial — it asks for a card).",
  "  2. Vault -> Wallet -> Set up wallet (accept the terms).",
  "  3. Vault -> API keys -> New key: Cards = All cards, Logins = All logins,",
  "     Signing up = ON ('Let this key create and change its own logins'),",
  "     Verification = test card OFF. Copy the av_ key (shown once) into:",
  `     ${AV_ENV_PATH}`,
  "     as one line: SELF_AGENT_PAY_API_KEY=av_...",
  "  Full checklist: SUBMISSION.md, 'Operator steps'.",
].join("\n");

/** Load agentvault.env from the keys dir into process.env (without overriding). */
export function loadAvEnv(): void {
  if (!existsSync(AV_ENV_PATH)) return;
  for (const line of readFileSync(AV_ENV_PATH, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
  process.env.SELF_AGENT_PAY_PROXY_URL ??= "wss://proxy.agentvault.io/v1";
  process.env.SELF_AGENT_PAY_API_URL ??= "https://api.agentvault.io";
}

/** True when an Agent Vault API key is available to this process. */
export function avConnected(): boolean {
  loadAvEnv();
  return Boolean(process.env.SELF_AGENT_PAY_API_KEY);
}

/** Throw the ⛔ operator-step error when the key is missing. */
export function requireAvKey(): void {
  if (!avConnected()) throw new Error(`⛔ STOP — no Agent Vault API key.\n${OPERATOR_STEP_HINT}`);
}

/** Run a main() and turn the missing-key case into a clean ⛔ report. */
export function avMain(main: () => Promise<void>): void {
  main().catch((e) => {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("⛔ STOP")) {
      console.error(msg);
    } else {
      console.error("FAILED:", msg);
      if (e instanceof Error && "code" in e) console.error("code:", (e as { code?: unknown }).code);
    }
    process.exit(1);
  });
}
