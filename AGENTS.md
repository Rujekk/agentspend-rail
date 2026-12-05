# AGENTS.md — working on AgentSpend Rail

Conventions for any coding agent (or human) changing this repo. Everything
here is verifiable from the repo itself; if this file and the code disagree,
the code and SUBMISSION.md win.

## Commands that must work

```bash
npm ci            # exact install from package-lock.json (Node 22+)
npm run build     # typecheck: tsc --noEmit
npm test          # offline test suite (node:test via tsx) — 26 tests
npm run typecheck # same check as build
```

CI (`.github/workflows/ci.yml`) runs install + build + test on every push
and pull request. Do not merge with either command red.

## Layout in one paragraph

`agents/` holds the TypeScript scripts (run with `tsx`). Side-effect-free
logic lives in cores — `agents/job_core.ts` (the paid x402 job) and
`agents/identity_core.ts` (ERC-8004 registration) — and the runnable
scripts (`av_job.ts`, `register_identity.ts`, …) are thin shells that wire
real dependencies into the cores. `tests/` drives the cores with stubs.
`dashboard/` is a static status page; `demo/` holds the demo video recorded
from the real 2026-11-30 run; `contracts/` is intentionally empty (see its
README). Altana scripts (`provision*.ts`, `run_job.ts`, `revoke.ts`,
`quote_probe*.ts`) are DEPRECATED history — do not revive them.

## Hard rules

- **Keys never enter this repo.** Real keys live outside it in
  `~/workspace/agents-open-for-business-keys/` (mode 600): the burner EOA
  files (`admin.txt`, `session.txt`) and `agentvault.env` (the Agent Vault
  API key + signup identity). Code loads them from files at runtime via
  `KEYS_DIR`; scripts print addresses, handles and tx hashes only — never a
  private key or the `av_…` API key. Tests must use fake values in temp
  dirs, never the real keys dir.
- **Do not move real funds.** The on-chain run already happened
  (2026-11-30). Tests run fully offline: stub `listTokens` / `payRequest`,
  keep files in memory, never call the real Agent Vault API, an RPC, or
  send a transaction.
- **Do not edit submitted facts.** The on-chain addresses, tx hashes and
  settled-payment records in `SUBMISSION.md` (and the evidence table that
  mirrors them in `README.md`) are the hackathon submission of record —
  they are historical facts, not configuration. Likewise, do not change the
  published behavior of the live dashboard (`dashboard/index.html`,
  served at https://rujekk.github.io/agentspend-rail/dashboard/).
- **Preserve the identity facts.** ERC-8004 registry
  `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, agent id `10186`, and the
  `agentURI` in `agents/identity_core.ts` must keep pointing at
  `agent-card.json` on this repo's `main` branch — the registry resolves
  it live.
- **Preserve attribution.** Every self-originated transaction carries the
  ERC-8021 suffix for `APP_CODES` in `agents/lib.ts` (`agentspend_rail`,
  `celo_51ff2ced5a72`, `celo_2033b0b19346`) via `taggedSend`. Tests pin the
  codes and the suffix round-trip; a rename of the GitHub repo changes the
  derived `celo_…` code and must be reflected in `APP_CODES` and the tests.
- **Preserve the payment guards.** The job's hard budget (max 2 calls ×
  `maxAmount` 0.005 USDC, token pinned to USDC) and the deterministic
  per-day idempotency keys in `agents/job_core.ts` are safety properties,
  not constants to tune. A re-run must never be able to pay twice.
- **No new money.** The project's operating rule is $0 spend: free tiers
  and the existing faucet-derived balance only. Do not add paid services,
  and do not "fix" the Dailymotion form step by paying for anything — it
  waits on Agent Vault's proxy egress (see SUBMISSION.md row 9).

## Style

TypeScript, ESM (`"type": "module"`), NodeNext module resolution — relative
imports in `agents/` and `tests/` carry the `.js` extension. Strict mode is
on; `npm run build` must stay clean. Comments explain *why*, and operator-
facing stop conditions use the ⛔ STOP pattern with the exact dashboard step
the operator must take.
