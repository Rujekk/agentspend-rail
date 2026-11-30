# AgentSpend Rail

**An autonomous agent that does real paid work from an Altana smart agentic wallet — under a session key with an onchain spend cap, a contract allowlist, and an expiry. It pays its own way over x402, inside the cap, and its owner can kill it in one transaction.**

Built for the Loops House hackathon **Agents Open for Business** (Celo mainnet), track **Altana Smart Agentic Wallets**. Operator / named user: **elsanani**.

---

## The job

The operator gives the agent a research job: *"What are builders shipping in the Celo agent economy right now?"*

The agent — running **only** on its session key, never the owner's admin key —

1. pays **0.005 USDC per call** over **x402** to real data services on the usebuy.ai gateway (X post search),
2. synthesizes the paid results into a research brief and delivers it (`agents/job-runs/<ts>/brief.md`),
3. can also move money directly through the wallet (`execute`) — but only to allowlisted contracts and only up to its daily cap.

The owner keeps root control: the admin key can **revoke the session in one tx**, at any time, with immediate effect.

## Agent flow

```mermaid
sequenceDiagram
    participant O as Operator (elsanani, admin key)
    participant W as Altana wallet (EIP-7702, Celo)
    participant K as KeyStore (Celo)
    participant A as Agent (session key)
    participant G as usebuy.ai gateway (x402)
    participant F as x402 facilitator (api.x402.celo.org)
    O->>K: register root key (one-time, $0.50 protocol fee in CELO)
    O->>W: grantSession: USDC-only allowlist, 0.011 USDC/day cap, 4-day expiry, x402 approvals bundled
    A->>G: POST /v1/social/x/posts/search (job query 1)
    G-->>A: 402 Payment Required (0.005 USDC, Celo mainnet)
    A->>A: SDK checks payment against session cap BEFORE signing
    A->>F: signed EIP-3009 authorization (ERC-1271 via wallet)
    F->>W: transferWithAuthorization settles 0.005 USDC to gateway payTo
    G-->>A: paid data (posts)
    A->>G: query 2 — same paid flow
    A-->>O: brief.md delivered
    A->>G: query 3 would cross the daily cap
    A->>A: REFUSED pre-signing (spend_limit_exceeded) — nothing signed
    O->>W: revokeSession (one tx) → session key is powerless immediately
```

## Security architecture

| Control | Mechanism | Enforced where |
|---|---|---|
| Spend cap | `SpendPermission { token: USDC, limit: 11000 (0.011 USDC), period: "day" }` (fixed UTC day) | Account contract for `execute`; SDK pre-sign check for x402 (the account never sees an x402 amount, so the signer-side check is the cap's enforcement point there — see `x402SpendCap` in the Altana SDK) |
| Allowlist | `calls: [{ to: USDC }]` — the session may only call the USDC contract via `execute` | Account contract, at validation |
| Expiry | Session expires ~4 days after grant | Account contract |
| Signature scope | x402 signature-checker approvals limited to the USDC token + Permit2, for this key only | Account contract |
| Revocation | `revokeSession` — one admin tx, immediate | Account + KeyStore |
| Key custody | Admin key and session key are separate burner keys, stored outside this repo (mode 600); the session key alone cannot exceed its mandate | Operational |

The agent's wallet is an **EIP-7702** Altana account: the wallet address *is* the admin EOA's address, upgraded by delegation. Registration of keys in Celo's standalone **KeyStore** (`0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c`) makes the session publicly verifiable by any third party.

## Identity & attribution

- **ERC-8004** Identity Registry (Celo): `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` — this agent is **agent #10186** ([agent-card.json](agent-card.json)).
- **ERC-8021 attribution**: every transaction we send carries the suffix for codes `agentspend_rail` + `celo_51ff2ced5a72` (repo-derived via `@celo/attribution-tags`); Altana `execute` transactions carry the same codes via the SDK's `appCode`.

## Status (honest, on-chain verifiable)

| Step | State |
|---|---|
| Faucet funding (2 × 0.25 CELO, official hackathon faucets) | ✅ done |
| CELO → USDC swap for the job budget (Uniswap v3, Celo) | ✅ done — wallet holds 0.011625 USDC + 0.1613 CELO |
| ERC-8004 registration (agent #10186) | ✅ done — direct registry call, gas only |
| Altana session grant | ⛔ **blocked by a protocol fee, not by code** — see below |
| Paid job, cap/allowlist/revoke demos | code complete (`agents/run_job.ts`, `agents/revoke.ts`), runs the moment the grant lands |

**The blocker.** Altana's relay requires a fresh wallet's first intent to register its root key in the KeyStore. The KeyStoreController (`0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6`) charges a **$0.50 registration fee per key, payable in CELO** at the Chainlink CELO/USD price — `getRegistrationFeeInWei()` read live: **8.5616 CELO**. Root + session registration with the relay's margin quotes at **≈ 18.96 CELO (≈ $1.00)**. The hackathon's CELO faucet pays 0.25 CELO per address; our total faucet funding is **0.50 CELO (≈ $0.029)** — roughly **19× short**. The USD₮ faucet was already drained when we claimed (on-chain balance 0.0052 USD₮; claims revert). Everything else in this repo was built and verified within faucet funds; the grant is the single step that cannot be. Topping the wallet up with ~20 CELO (≈ $1.16) unblocks the full flow, and every remaining step is scripted end-to-end (see Reproduction).

## Layout

```
agents/     TypeScript agent + ops scripts (tsx)
  lib.ts               keys (loaded from outside the repo), clients, tagged-tx helpers
  fund.ts              faucet CELO -> USDC job budget (Uniswap v3), wallet top-up
  register_identity.ts ERC-8004 registration (direct, gas-only)
  provision.ts         ERC-8004 via SDK + full session grant (KeyStore-registered)
  provision2.ts        session grant with register:false (account-only session)
  run_job.ts           the paid research job + cap/allowlist enforcement demos
  revoke.ts            one-tx revoke proof + re-grant
  status.ts            read-only state dump
  quote_probe*.ts      relay cost diagnostics (read-only)
agent-card.json        ERC-8004 registration file (the agentURI target)
dashboard/             static status page
SUBMISSION.md          hackathon submission text + full tx evidence table
RESEARCH.md            phase-1 research: Altana SDK, ERC-8004, attribution, x402, faucets
contracts/             intentionally empty — see contracts/README.md
```

## Reproduction (one command per phase)

Prereqs: Node 22+, two burner keys in `cast wallet new` format at `$KEYS_DIR/admin.txt` and `$KEYS_DIR/session.txt` (default `~/workspace/agents-open-for-business-keys/`, **outside** the repo), wallet funded (faucets for the prep steps; ~20 CELO for the grant).

```bash
npm install
npm run fund       # swap CELO->USDC, top up the wallet (tagged txs)
npm run register   # ERC-8004 registration (gas only)
npm run provision  # session grant (needs the KeyStore fees covered, above)
npm run run-job    # the paid job + enforcement demos -> agents/job-runs/<ts>/brief.md
npm run revoke     # revoke proof + re-grant
npm run status     # balances, identity, session state
```

## Addresses

| Thing | Address |
|---|---|
| Agent wallet / admin (EIP-7702) | `0xb521772A5F2E3f918174Ff1152c744243b84611d` |
| Session key (agent) | `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` |
| ERC-8004 agent id | `10186` |
| Prize payout wallet (operator) | `0x9be63B7D664261A4D8c8aDa8442d76794be5659e` |
