# AgentSpend Rail

**A credential-blind agent: it signs in to a regular website through Agent Vault (Self) — the vault invents and holds the password, the agent only ever fills mock tokens — and it pays per-request over x402 on Celo mainnet from an Agent Vault wallet whose key it never holds, bounded by a hard budget enforced in its own code.**

Built for the Loops House hackathon **Agents Open for Business** (Celo mainnet), track **Agent Vault: Online & Onchain Checkouts (Self)**. Operator / named user: **elsanani**.

> **Pivot note (2026-11-30).** This entry began on the Altana track. That path is abandoned: Altana's relay bundles a KeyStore key-registration fee (≈ 8.56 CELO per key, ≈ 19 CELO per grant — read live from the KeyStoreController) that the hackathon faucets (0.50 CELO total) cannot cover, and the operator's rule for this event is *$0 new money*. The Altana scripts remain in `agents/` marked **DEPRECATED** for history; the live design is below. Research for both paths: [RESEARCH.md](RESEARCH.md).

---

## Quickstart

Prereqs: Node 22+. Two key stores live **outside** this repo (see [Keys](#keys-never-in-this-repo)):

- `$KEYS_DIR/admin.txt`, `$KEYS_DIR/session.txt` — burner EOA keys in `cast wallet new` format (default `KEYS_DIR=~/workspace/agents-open-for-business-keys`)
- `$KEYS_DIR/agentvault.env` — the operator's one-time Agent Vault dashboard setup (checklist in [SUBMISSION.md](SUBMISSION.md), "Operator steps") produces this file with the vault API key

```bash
npm install
npm test            # offline test suite — no network, no keys, no wallet needed
npm run build       # typecheck (tsc --noEmit)

npm run av:status   # AV connection, catalog summary, balances
npm run av:fund     # 0.011 USDC -> AV wallet (needs AGENTVAULT_WALLET_ADDRESS from the dashboard)
npm run av:signup   # Dailymotion signup through the vault + fresh sign-in proof
npm run av:job      # 2 paid x402 calls -> brief.md + evidence-payments.json
npm run register    # ERC-8004 registration (gas only) — already done: agent #10186
```

## Architecture

| Component | Where | Role |
|---|---|---|
| Job core | `agents/job_core.ts` | The paid job's logic with all side effects injected: wallet selection, x402 request construction, settlement verification, budget-bite demo, brief + evidence generation. Pure enough to be driven end-to-end by stubs in tests. |
| Job shell | `agents/av_job.ts` | Checks the vault key, creates the run dir, wires the real SDK + filesystem into the core. |
| Agent Vault gate | `agents/agentvault.ts` | Loads `agentvault.env` from the keys dir (never prints the key); the ⛔ operator-step gate every `av_*` script passes through. |
| Sign-in leg | `agents/av_signup.ts` | Vault-minted login + the site's own form inside the vault proxy browser + a fresh sign-in proof. |
| Funding | `agents/av_fund.ts` | Sends exactly 0.011 USDC to the AV wallet in an ERC-8021-tagged transaction, out of the existing faucet-derived balance. |
| Identity core | `agents/identity_core.ts` | ERC-8004 registry ABI, agentURI, `register()` calldata and `Registered`-event parsing (side-effect free, test-pinned). |
| Identity shell | `agents/register_identity.ts` | Sends the registration transaction (direct registry call, gas only). |
| Shared chain helpers | `agents/lib.ts` | Burner key loading (files outside the repo), viem clients, `taggedSend` (appends the ERC-8021 suffix to every self-originated tx), state file. |
| Catalog / status | `agents/av_catalog.ts`, `agents/av_status.ts` | Read-only views of the vault catalog (handles/labels only) and balances. |

### The job

The operator gives the agent a research job: *"What are builders shipping in the Celo agent economy right now?"* To do it, the agent must act like a real user of the web **and** a real payer onchain:

1. **Sign in like a user, without secrets.** Through Agent Vault's agent-signup flow, the agent gets a login for a regular website (Dailymotion) — the vault generates the password, the operator approves the request once, and the login is saved in the vault; the agent only ever handles mock tokens (`av_login_…`) that the proxy substitutes with the real values. At no point does the agent (or the operator) see the password. The final step — submitting the site's own form inside the vault proxy browser and the fresh sign-in proof — is scripted in `av_signup.ts`; during the 2026-11-30 run it was blocked by an Agent Vault proxy egress outage (verified destination-independent; see SUBMISSION.md status note) and completes as soon as that egress recovers.
2. **Pay like an agent, without a wallet key.** The agent pays **0.005 USDC per call** over **x402** to real data services on the usebuy.ai gateway (X post search) using Agent Vault's `payRequest` — the payment is made from the **Agent Vault agent wallet** (a Celo-mainnet wallet Self creates and holds the key for; only the account holder can withdraw). The agent holds no payment key and signs nothing.
3. **Deliver.** The paid results are synthesized into a research brief (`agents/job-runs/<ts>-av/brief.md`) with a full payment-evidence file.

**Budget, enforced in code** (`agents/job_core.ts`): at most **2 paid calls**, `maxAmount` **0.005 USDC** each, token pinned to USDC — and the wallet is funded with exactly **0.011 USDC** (transferred from our existing faucet-derived balance, in a tagged transaction we originate). A third call is attempted on purpose: with ~0.001 USDC left, it cannot be paid — the budget bites in public, in the evidence file.

### How the payment flow works

```
agent (job_core)                Agent Vault (Self)           usebuy.ai gateway        Celo
      | listTokens()                    |                          |                     |
      |-------------------------------->|                          |                     |
      |<--- wallet handle + tokens -----|                          |                     |
      | payRequest(card, url, body,     |                          |                     |
      |   maxAmount 0.005, token USDC,  |                          |                     |
      |   idempotencyKey asr-<day>-q1)  |                          |                     |
      |-------------------------------->|-- x402 payment from ---->|                     |
      |                                 |   the AV wallet -------->|--- settlement ----->|
      |<--- outcome "paid" + txHash ----|<--- paid data (posts) ---|                     |
      | verify outcome == "paid",       |                          |                     |
      | record evidence, extract posts  |                          |                     |
```

- **Request → quote → settlement:** `payRequest` presents the request to the vault; the gateway's x402 price quote is checked against `maxAmount` by the vault (a route costing more is refused with `price_over_max`, nothing paid), the vault pays from the agent wallet, the facilitator settles on Celo, and the SDK returns the outcome plus the settlement `txHash`.
- **Settlement verification (in `job_core.ts`):** anything other than `outcome: "paid"` is a failure — `pending` stops the job with the evidence written and the approval id named (the operator approves the seller once in the dashboard; the same idempotency key then completes the *same* payment), `unpaid` and thrown errors abort. Only `paid` payments are recorded as settlements, with `txHash`, amount, token, network and payment id in `evidence-payments.json`.
- **Duplicate-payment guard:** idempotency keys are deterministic per day + query (`asr-<yyyymmdd>-q1`, `-q2`, `-over` for the budget demo). Re-running the job replays the first call's answer (`replay: true` in the evidence) instead of paying again. A fresh key is used only after an approval expired *unpaid* (`AV_ATTEMPT=<n>` suffix) — an expired key never paid, so a new key cannot double-pay.

### Agent flow

```mermaid
sequenceDiagram
    participant O as Operator (elsanani)
    participant V as Agent Vault (Self)
    participant A as Agent (this repo)
    participant D as dailymotion.com
    participant G as usebuy.ai gateway (x402)
    participant C as Celo mainnet
    O->>V: sign in (email), set up agent wallet, issue API key (Free plan)
    O->>V: approve signup request + first seller (one click each)
    A->>C: fund AV wallet with 0.011 USDC (tagged ERC-8021 tx, from faucet balance)
    A->>V: createLogin(dailymotion.com, operator email)
    V-->>A: mock tokens only — vault generated the password
    A->>D: signup form inside vault proxy browser (tokens substituted by proxy)
    Note over A,D: form step blocked 2026-11-30 by an Agent Vault proxy egress outage; login + approval live in the vault
    A->>D: fresh sign-in with the created login (proof it works, same script)
    A->>V: payRequest: POST X-search (query 1), maxAmount 0.005 USDC
    V->>G: x402 payment from AV wallet, settled on Celo
    G-->>A: paid data (posts)
    A->>V: payRequest: query 2 — same paid flow
    A-->>O: brief.md + evidence-payments.json
    A->>V: payRequest: query 3 (budget demo)
    V-->>A: REFUSED — only ~0.001 USDC remains of the 0.011 budget
```

## Security architecture

| Control | Mechanism | Enforced where |
|---|---|---|
| Password blindness | The vault **generates** the website password; the agent receives only mock tokens (`av_login_…`); the proxy substitutes real values inside the page. Neither agent nor operator ever sees the password | Agent Vault |
| Login scope | A login is locked to its website (domain + authorized subdomains); fills on any other origin are refused by the proxy | Agent Vault proxy |
| Payment key custody | The agent wallet's key is held by Agent Vault; the agent can only *request* payments via `payRequest`; only the account holder can withdraw | Agent Vault |
| Seller approval | The first payment to a new seller requires the holder's explicit approval (dashboard, ~15-min window); per-payment prompts are configurable | Agent Vault dashboard |
| Agent-card limits | The wallet is spent through an agent card with holder-set per-transaction / daily / monthly limits and a merchant block list | Agent Vault dashboard |
| Hard budget in code | Max 2 paid calls, `maxAmount` 0.005 USDC each, USDC only; deterministic per-day idempotency keys — a re-run can never pay twice | `agents/job_core.ts` |
| Bounded funding | The AV wallet is funded with exactly 0.011 USDC — even a total agent failure cannot spend more than that | `agents/av_fund.ts` (tagged tx) |
| Kill switches | Holder can pause the agent card, revoke the API key, or deny a seller at any time; every session is recorded on the vault's Activity page, a record the agent cannot edit | Agent Vault dashboard |
| Our own keys | The two EOAs we control are burners (faucet-funded), stored outside this repo (mode 600); they only ever held the faucet CELO/USDC used to fund the AV wallet | Operational |

### Keys: never in this repo

No secret ever enters this repository. Burner private keys and the Agent Vault API key live in the keys dir (`$KEYS_DIR`, default `~/workspace/agents-open-for-business-keys`, mode 600), are loaded from files at runtime, and are never printed — scripts print addresses, handles and tx hashes only. [.env.example](.env.example) documents the shape with placeholders.

## Identity & attribution

- **ERC-8004** Identity Registry (Celo): `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` — this agent is **agent #10186** ([agent-card.json](agent-card.json), the registration file the on-chain `agentURI` points at). Registration was a direct, gas-only registry call; the encoding and event parsing live in `agents/identity_core.ts` and are pinned by tests to the submitted values.
- **ERC-8021 attribution**: every transaction *we* originate carries the suffix for codes `agentspend_rail` + `celo_51ff2ced5a72` (repo-derived via `@celo/attribution-tags`) + `celo_2033b0b19346` (Loops-assigned at enrollment) — including the AV-wallet funding transfer.
- Honest limitation: x402 settlements are submitted by the facilitator, so they cannot carry our calldata suffix (the event FAQ says the same; sellers register a PayTo address instead). The payment tx hashes are still recorded in the job evidence.

## On-chain proof (Celo mainnet, chainId 42220)

| Fact | Proof |
|---|---|
| ERC-8004 registration — agent **#10186** | [tx `0x938521cbb4…`](https://celoscan.io/tx/0x938521cbb4d9f07d96af1e41154350a9375739e7a567ba17db6dbf26c2fee1ff) · registry [`0x8004A169FB4a…`](https://celoscan.io/address/0x8004A169FB4a3325136EB29fA0ceB6D2e539a432) |
| Agent Vault wallet funded with exactly 0.011 USDC (tagged) | [tx `0x1ad224580f…`](https://celoscan.io/tx/0x1ad224580fb157e176d4af3513ebbdbb290f1ca039b19643dff8bb93da051dcc) |
| **x402 payment 1** — "Celo agent hackathon", 0.005 USDC from the AV wallet | [tx `0x5fc6b8aa19…`](https://celoscan.io/tx/0x5fc6b8aa1901471e75d281ad5d96510733a26265e246a862bbde1cae6b45e646) |
| **x402 payment 2** — "x402 agent payments", 0.005 USDC | [tx `0x09de0844fe…`](https://celoscan.io/tx/0x09de0844fe717c617a6f32efe941be30490dd80ec61245d50808ce6ec5c12c75) |
| Budget-bite: third call refused (`insufficient_balance`, nothing paid) | recorded in `agents/job-runs/2026-11-30T13-46-39-941Z-av/evidence-payments.json` (see SUBMISSION.md row 12) |
| Attribution fix: 0 CELO self-transfer carrying all three ERC-8021 codes | [tx `0x44722f4a7c…`](https://celoscan.io/tx/0x44722f4a7c4e1cb17d1040b2b9a23be6660353869ac2e05ad3730f58d7499704) (block 84148536) |
| Agent Vault wallet | [`0xdbb240c0e43d7c343593a7052843ce2808f7ea34`](https://celoscan.io/address/0xdbb240c0e43d7c343593a7052843ce2808f7ea34) (handle `av_wallet_95evf`, network celo) |
| Seller payTo (usebuy.ai gateway) | `0x20faAca5F980E29639A0FCC6dcA6988E18ed333B` |

Full evidence table (faucet claims, swap, approvals): [SUBMISSION.md](SUBMISSION.md).

## Status (honest, verifiable)

| Step | State |
|---|---|
| Faucet funding (2 × 0.25 CELO, official hackathon faucets) | ✅ done |
| CELO → USDC swap for the budget (Uniswap v3, Celo) — admin holds 0.011625 USDC | ✅ done |
| ERC-8004 registration (agent #10186) | ✅ done — direct registry call, gas only |
| Agent Vault code (catalog / fund / signup / job / status) | ✅ done — `npm run build` clean; SDK read from its own type definitions |
| Agent Vault account + wallet + API key | ✅ done 2026-11-30 — operator dashboard session, Free plan (no card, no KYC) |
| Fund AV wallet (0.011 USDC, tagged) | ✅ done — tx `0x1ad224580fb157e176d4af3513ebbdbb290f1ca039b19643dff8bb93da051dcc` |
| Vault-minted Dailymotion login + operator approval | ✅ done — request `n579a4mb9xnqrqh2ya89j09fyh8k78p9`; site-form step ⚠️ blocked by an Agent Vault proxy egress outage (see SUBMISSION.md) |
| Paid job (2 × 0.005 USDC x402) + budget-bite demo + brief | ✅ done — txs `0x5fc6b8aa…e646`, `0x09de0844…2c75`; brief in `agents/job-runs/2026-11-30T13-46-39-941Z-av/` |
| Automated tests + CI | ✅ done — 26 offline tests (`npm test`); GitHub Actions runs install + build + test on every push |

No step in this design needs new money: the Free plan covers the track (5 card payments / 30 days, 1 agent card, unlimited logins), the sign-in leg uses mock tokens by design, and the x402 budget comes from the faucet-funded balance we already hold.

## Layout

```
agents/     TypeScript agent + ops scripts (tsx)
  lib.ts               burner keys (outside the repo), clients, tagged-tx helpers
  agentvault.ts        AV env loading + the ⛔ operator-step gate (never prints the key)
  job_core.ts          the paid job's core logic (injected deps; driven by tests)
  av_job.ts            the paid job shell: key gate + run dir + real deps
  identity_core.ts     ERC-8004 ABI / agentURI / calldata / event parsing (test-pinned)
  register_identity.ts ERC-8004 registration (direct, gas-only)
  av_catalog.ts        safe token-catalog summary (handles/labels only, no secrets)
  av_fund.ts           fund the AV wallet with 0.011 USDC (tagged tx, existing balance)
  av_signup.ts         Dailymotion signup via vault-minted login + fresh sign-in proof
  av_status.ts         AV connection + on-chain balances + state
  fund.ts              faucet CELO -> USDC budget (Uniswap v3)
  provision*.ts        DEPRECATED Altana session grant (abandoned — KeyStore fee gate)
  run_job.ts           DEPRECATED Altana edition of the job (never ran)
  revoke.ts            DEPRECATED Altana revoke demo
  quote_probe*.ts      Altana relay cost diagnostics (read-only, historical)
tests/      offline test suite (node:test via tsx) — payment flow, attribution, identity, env gate
agent-card.json        ERC-8004 registration file (the agentURI target)
demo/                  demo video + narration script (video recorded from the real run)
dashboard/             static status page (Altana-era snapshot)
SUBMISSION.md          hackathon submission text + full evidence table + operator steps
RESEARCH.md            research: event rules, Altana findings, Agent Vault pivot findings
contracts/             intentionally empty — see contracts/README.md
.github/workflows/     CI: npm ci + build + test on push and PR
```

## Development

```bash
npm ci            # exact install from the lockfile
npm run build     # typecheck (tsc --noEmit)
npm test          # 26 offline tests: payment flow (stubbed SDK), ERC-8021
                  # attribution, ERC-8004 registration encoding/parsing,
                  # Agent Vault env gate — no network, no keys, no wallet
```

The tests never touch the real keys dir: they point `KEYS_DIR` at temp dirs with fake values, stub `listTokens`/`payRequest`, and keep the filesystem in memory. Conventions for coding agents are in [AGENTS.md](AGENTS.md).

## Addresses

| Thing | Address |
|---|---|
| Admin EOA (faucet-funded burner; funded the AV wallet) | `0xb521772A5F2E3f918174Ff1152c744243b84611d` |
| Session EOA (burner, prep steps) | `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` |
| ERC-8004 registry / agent id | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` / `10186` |
| Agent Vault wallet | `0xdbb240c0e43d7c343593a7052843ce2808f7ea34` (handle `av_wallet_95evf`) |
| Prize payout wallet (operator) | `0x9be63B7D664261A4D8c8aDa8442d76794be5659e` |

## License

MIT — see [LICENSE](LICENSE).
