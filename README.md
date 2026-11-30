# AgentSpend Rail

**A credential-blind agent: it signs in to a regular website through Agent Vault (Self) — the vault invents and holds the password, the agent only ever fills mock tokens — and it pays per-request over x402 on Celo mainnet from an Agent Vault wallet whose key it never holds, bounded by a hard budget enforced in its own code.**

Built for the Loops House hackathon **Agents Open for Business** (Celo mainnet), track **Agent Vault: Online & Onchain Checkouts (Self)**. Operator / named user: **elsanani**.

> **Pivot note (2026-11-30).** This entry began on the Altana track. That path is abandoned: Altana's relay bundles a KeyStore key-registration fee (≈ 8.56 CELO per key, ≈ 19 CELO per grant — read live from the KeyStoreController) that the hackathon faucets (0.50 CELO total) cannot cover, and the operator's rule for this event is *$0 new money*. The Altana scripts remain in `agents/` marked **DEPRECATED** for history; the live design is below. Research for both paths: [RESEARCH.md](RESEARCH.md).

---

## The job

The operator gives the agent a research job: *"What are builders shipping in the Celo agent economy right now?"* To do it, the agent must act like a real user of the web **and** a real payer onchain:

1. **Sign in like a user, without secrets.** Through Agent Vault's agent-signup flow, the agent gets a login for a regular website (Dailymotion) — the vault generates the password, the operator approves the request once, and the login is saved in the vault; the agent only ever handles mock tokens (`av_login_…`) that the proxy substitutes with the real values. At no point does the agent (or the operator) see the password. The final step — submitting the site's own form inside the vault proxy browser and the fresh sign-in proof — is scripted in `av_signup.ts`; during the 2026-11-30 run it was blocked by an Agent Vault proxy egress outage (verified destination-independent; see SUBMISSION.md status note) and completes as soon as that egress recovers.
2. **Pay like an agent, without a wallet key.** The agent pays **0.005 USDC per call** over **x402** to real data services on the usebuy.ai gateway (X post search) using Agent Vault's `payRequest` — the payment is made from the **Agent Vault agent wallet** (a Celo-mainnet wallet Self creates and holds the key for; only the account holder can withdraw). The agent holds no payment key and signs nothing.
3. **Deliver.** The paid results are synthesized into a research brief (`agents/job-runs/<ts>-av/brief.md`) with a full payment-evidence file.

**Budget, enforced in code** (`agents/av_job.ts`): at most **2 paid calls**, `maxAmount` **0.005 USDC** each, token pinned to USDC — and the wallet is funded with exactly **0.011 USDC** (transferred from our existing faucet-derived balance, in a tagged transaction we originate). A third call is attempted on purpose: with ~0.001 USDC left, it cannot be paid — the budget bites in public, in the evidence file.

## Agent flow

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
| Agent-card limits | The wallet is spent through an agent card with holder-set per-transaction / daily / monthly limits and a merchant block list | Agent Vault |
| Hard budget in code | Max 2 paid calls, `maxAmount` 0.005 USDC each, USDC only; deterministic per-day idempotency keys — a re-run can never pay twice | `agents/av_job.ts` |
| Bounded funding | The AV wallet is funded with exactly 0.011 USDC — even a total agent failure cannot spend more than that | `agents/av_fund.ts` (tagged tx) |
| Kill switches | Holder can pause the agent card, revoke the API key, or deny a seller at any time; every session is recorded on the vault's Activity page, a record the agent cannot edit | Agent Vault dashboard |
| Our own keys | The two EOAs we control are burners (faucet-funded), stored outside this repo (mode 600); they only ever held the faucet CELO/USDC used to fund the AV wallet | Operational |

## Identity & attribution

- **ERC-8004** Identity Registry (Celo): `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` — this agent is **agent #10186** ([agent-card.json](agent-card.json)).
- **ERC-8021 attribution**: every transaction *we* originate carries the suffix for codes `agentspend_rail` + `celo_51ff2ced5a72` (repo-derived via `@celo/attribution-tags`) — including the AV-wallet funding transfer.
- Honest limitation: x402 settlements are submitted by the facilitator, so they cannot carry our calldata suffix (the event FAQ says the same; sellers register a PayTo address instead). The payment tx hashes are still recorded in the job evidence.

## Status (honest, verifiable)

| Step | State |
|---|---|
| Faucet funding (2 × 0.25 CELO, official hackathon faucets) | ✅ done |
| CELO → USDC swap for the budget (Uniswap v3, Celo) — admin holds 0.011625 USDC | ✅ done |
| ERC-8004 registration (agent #10186) | ✅ done — direct registry call, gas only |
| Agent Vault code (catalog / fund / signup / job / status) | ✅ done — `npm run typecheck` clean; SDK read from its own type definitions |
| Agent Vault account + wallet + API key | ✅ done 2026-11-30 — operator dashboard session, Free plan (no card, no KYC) |
| Fund AV wallet (0.011 USDC, tagged) | ✅ done — tx `0x1ad224580fb157e176d4af3513ebbdbb290f1ca039b19643dff8bb93da051dcc` |
| Vault-minted Dailymotion login + operator approval | ✅ done — request `n579a4mb9xnqrqh2ya89j09fyh8k78p9`; site-form step ⚠️ blocked by an Agent Vault proxy egress outage (see SUBMISSION.md) |
| Paid job (2 × 0.005 USDC x402) + budget-bite demo + brief | ✅ done — txs `0x5fc6b8aa…e646`, `0x09de0844…2c75`; brief in `agents/job-runs/2026-11-30T13-46-39-941Z-av/` |

No step in this design needs new money: the Free plan covers the track (5 card payments / 30 days, 1 agent card, unlimited logins), the sign-in leg uses mock tokens by design, and the x402 budget comes from the faucet-funded balance we already hold.

## Layout

```
agents/     TypeScript agent + ops scripts (tsx)
  lib.ts               burner keys (outside the repo), clients, tagged-tx helpers
  agentvault.ts        AV env loading + the ⛔ operator-step gate (never prints the key)
  av_catalog.ts        safe token-catalog summary (handles/labels only, no secrets)
  av_fund.ts           fund the AV wallet with 0.011 USDC (tagged tx, existing balance)
  av_signup.ts         Dailymotion signup via vault-minted login + fresh sign-in proof
  av_job.ts            the paid job: 2 x402 calls via payRequest + budget-bite demo -> brief
  av_status.ts         AV connection + on-chain balances + state
  register_identity.ts ERC-8004 registration (direct, gas-only)
  fund.ts              faucet CELO -> USDC budget (Uniswap v3)
  provision*.ts        DEPRECATED Altana session grant (abandoned — KeyStore fee gate)
  run_job.ts           DEPRECATED Altana edition of the job (never ran)
  revoke.ts            DEPRECATED Altana revoke demo
  quote_probe*.ts      Altana relay cost diagnostics (read-only, historical)
agent-card.json        ERC-8004 registration file (the agentURI target)
demo/                  demo video + narration script (video recorded from the real run)
dashboard/             static status page (Altana-era snapshot)
SUBMISSION.md          hackathon submission text + full evidence table + operator steps
RESEARCH.md            research: event rules, Altana findings, Agent Vault pivot findings
contracts/             intentionally empty — see contracts/README.md
```

## Reproduction

Prereqs: Node 22+; two burner keys in `cast wallet new` format at `$KEYS_DIR/admin.txt` and `$KEYS_DIR/session.txt` (default `~/workspace/agents-open-for-business-keys/`, **outside** the repo); the operator's one-time Agent Vault dashboard setup (checklist in SUBMISSION.md) which produces `$KEYS_DIR/agentvault.env`.

```bash
npm install
npm run register    # ERC-8004 registration (gas only) — already done: agent #10186
npm run av:status   # AV connection, catalog summary, balances
npm run av:fund     # 0.011 USDC -> AV wallet (needs AGENTVAULT_WALLET_ADDRESS from the dashboard)
npm run av:signup   # Dailymotion signup through the vault + fresh sign-in proof
npm run av:job      # 2 paid x402 calls -> brief.md + evidence-payments.json
```

## Addresses

| Thing | Address |
|---|---|
| Admin EOA (faucet-funded burner; funded the AV wallet) | `0xb521772A5F2E3f918174Ff1152c744243b84611d` |
| Session EOA (burner, prep steps) | `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` |
| ERC-8004 agent id | `10186` |
| Agent Vault wallet | _(created in the operator's dashboard step; address recorded in `agents/state.json` when funded)_ |
| Prize payout wallet (operator) | `0x9be63B7D664261A4D8c8aDa8442d76794be5659e` |
