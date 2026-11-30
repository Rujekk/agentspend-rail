# SUBMISSION — Agents Open for Business (Loops House)

**Project:** AgentSpend Rail
**Track:** Agent Vault: Online & Onchain Checkouts (Self)
**Operator / named user:** elsanani
**Repo:** https://github.com/Rujekk/agentspend-rail
**Demo video:** _(recorded from the real Agent Vault run — see status note; narration script in `demo/narration-script.txt`)_
**Prize payout wallet:** `0x9be63B7D664261A4D8c8aDa8442d76794be5659e`
**Submissions close:** 7 Dec 2026, 09:00 GMT

## Executive summary

AgentSpend Rail is an agent that does a real job for a named user (elsanani) the way agents will actually have to work: it **signs in to a regular website** and it **pays for what it uses** — without ever holding a secret. Through **Agent Vault (Self)**, the vault generates and keeps the website password; the agent fills only mock tokens that the vault's proxy substitutes in the page, completes a signup on Dailymotion, and proves the credential by signing in fresh. For the paid leg, the agent buys two per-request data calls over **x402** on Celo mainnet via Agent Vault's `payRequest`, paid from the **Agent Vault agent wallet** — a wallet the agent cannot sign from and cannot withdraw from. A hard budget is enforced in the agent's own code (max 2 calls × 0.005 USDC; wallet funded with exactly 0.011 USDC), and a third, unaffordable call is attempted on purpose to show the budget biting. The deliverable is a research brief with a complete evidence trail. The agent is registered on **ERC-8004 (agent #10186)** and every transaction we originate carries our **ERC-8021 attribution** codes.

## Business case

Agents are useless if they can't have accounts. Every real workflow — ordering, booking, researching behind a login — needs a credential, and today the industry's answer is to hand the agent the raw password (and often the card). That is a breach waiting for a prompt injection. Agent Vault's pattern is the fix: the vault mints and holds the credential, the agent works with mock tokens inside a proxied browser, the holder approves new logins and new sellers, and every session is recorded on an Activity page the agent cannot edit. AgentSpend Rail wires that pattern to an onchain budget: the same agent that signs in *blind* also pays *bounded* — per-request x402 micropayments from a wallet it doesn't hold the key to, capped in code, funded to the cent. It is a reusable template for any agent service that must act on the real web: research assistants, purchasing agents, monitoring agents — anywhere "give the bot your password and your card" is the current, unacceptable status quo.

## What was built

- **Agent Vault integration** (`agents/av_*.ts`, official `@agentvault/playwright` SDK): token-catalog inspection (secrets never cross to the agent), wallet funding, agent-signup flow, `payRequest` job runner, status.
- **Sign-in leg:** vault-minted login for dailymotion.com (registry-verified recipe: email + password + date-of-birth selects, no email code, no CAPTCHA), signup completed in the vault proxy browser, then a **fresh sign-in** in a clean context as proof.
- **Paid leg:** two x402 calls to the usebuy.ai gateway (X post search, 0.005 USDC each, POST `https://gateway.usebuy.ai/v1/social/x/posts/search`, seller payTo `0x20faAca5F980E29639A0FCC6dcA6988E18ed333B`), paid from the Agent Vault wallet; deterministic idempotency keys make re-runs safe; a third call demonstrates the budget refusing.
- **The deliverable:** `brief.md` + `evidence-payments.json` per run under `agents/job-runs/<ts>-av/`.
- **Identity & attribution:** ERC-8004 agent #10186; ERC-8021 codes `agentspend_rail` + `celo_51ff2ced5a72` on every self-originated tx (including the AV-wallet funding transfer). x402 settlements are facilitator-submitted and cannot carry the suffix — the event FAQ says the same; their tx hashes are recorded instead.
- **Zero new money:** Agent Vault **Free plan** (5 card payments / 30 days, 1 agent card, unlimited logins — no card, no KYC); the x402 budget is our existing faucet-derived USDC.

## Status note (read first)

All code is complete and typechecks; every on-chain step that does not depend on Agent Vault is done (table rows 1–6). The Agent Vault run itself needs **one operator dashboard session (~10 minutes)**: account creation is an email sign-in on Agent Vault's website — a human web step that cannot be scripted — after which the wallet funding, signup, and paid job run end-to-end from the scripts in this repo. The exact checklist is under **Operator steps** below. This entry previously targeted the Altana track; that path was abandoned on 2026-11-30 after a live read showed its KeyStore key-registration fee (≈ 19 CELO per grant) exceeds total hackathon faucet funding (0.50 CELO) ~19×, and the event rule we work under is $0 new money. The Altana scripts remain in the repo, marked DEPRECATED, as the audit trail of that decision.

## Evidence — transaction table (Celo mainnet, chainId 42220)

| # | What it proves | Reference |
|---|---|---|
| 1 | CELO faucet claim → admin EOA (0.25 CELO, code PM2M4C) | `0x22fdd6ddc22e659808fa2b328ba9c9522fa097d52211eaf4cfa09bf5a3b0e807` |
| 2 | CELO faucet claim → session EOA (0.25 CELO) | `0x35a2a4ba069cb3b34fa08db4ed32d2cad1bd9c9fdcb3f5357ee88073bfb0d6f0` |
| 3 | Tagged approve for the swap (ERC-8021 suffix) | `0x5003447340d9a055f5253e01710f9d9e37a9efe9a4f4ed0564bb5fc5067c9d4a` |
| 4 | Swap 0.20 CELO → 0.011625 USDC (the job budget) | `0x7007014ba801a728e7888418fb751a513477ca393cda5145b8ec8a5a136a6e9d` |
| 5 | Session EOA tops admin up with 0.20 CELO (tagged) | `0x4f92b5be18c7f9c353ea224c5a5dff2c7c4119c8642f8a76f96b80dd4e24eba6` |
| 6 | **ERC-8004 registration — agent #10186** (tagged, gas only) | `0x938521cbb4d9f07d96af1e41154350a9375739e7a567ba17db6dbf26c2fee1ff` |
| 7 | Fund Agent Vault wallet with 0.011 USDC (tagged) | ⛔ pending operator step A (wallet must exist first) — `npm run av:fund` |
| 8 | Agent Vault signup: request id + approval + session outcome | ⛔ pending operator step A — `npm run av:signup`; evidence in `agents/job-runs/<ts>-av/evidence-signup.json` + the vault Activity page |
| 9 | Fresh sign-in verified with the vault-minted login | ⛔ pending — same run as #8 (screenshot `fresh-signin.png`) |
| 10 | x402 payment 1 (job query 1, 0.005 USDC, from AV wallet) | ⛔ pending — `npm run av:job`; tx hash recorded in `evidence-payments.json` |
| 11 | x402 payment 2 (job query 2, 0.005 USDC) | ⛔ pending — same run as #10 |
| 12 | Budget-bite demo: third call refused (~0.001 USDC left) | ⛔ pending — same run; refusal recorded in `evidence-payments.json` |
| 13 | Job deliverable: research brief for elsanani | ⛔ pending — `agents/job-runs/<ts>-av/brief.md` |

## Operator steps

### A. Agent Vault dashboard (~10 minutes, one time) — https://app.agentvault.io

1. **Sign in with email.** The account is created on first sign-in. **Stay on the Free plan** — if a Plus trial is offered, decline it (it asks for a card; nothing in this project needs Plus, and no card is ever added).
2. **Vault → Wallet → Set up wallet** and accept the terms. Then **Vault → Wallet → Receive**: copy the wallet's **0x address** (Celo mainnet) — the agent needs it to send the 0.011 USDC funding transfer.
3. **Vault → API keys → New key**, with exactly: Cards = **All cards**; Logins = **All logins**; **Signing up = ON** ("Let this key create and change its own logins"); **Verification = test card OFF** (a test-card key can never pay from the wallet). The key (`av_…`) is shown **once**: save it into the keys dir as `agentvault.env` (one line, `SELF_AGENT_PAY_API_KEY=av_…`) — never into the repo, never into chat.
4. Add two more lines to the same `agentvault.env`: `SIGNUP_EMAIL=<email for the new Dailymotion account>` and `SIGNUP_DOB=<YYYY-MM-DD>` (your real date of birth — the signup form requires an adult DOB; the agent is forbidden to invent one).
5. **Be reachable while the job runs** for two one-click approvals (each has a ~15-minute window): the **Dailymotion signup request** (Vault → Logins) and the **first payment to the Buy seller** (dashboard prompt / Approvals). Optionally pre-approve `dailymotion.com` under Logins to skip the first.
6. Hand back to the agent: the wallet **Receive address** from step 2 (the key file stays on disk; it is never sent anywhere).

Then the agent runs: `av:fund` → `av:signup` → `av:job`, records the demo video from the real run, and fills rows 7–13 above.

### B. Loops House project registration (operator, on loops.house)

Account sign-in on the event site is the operator's step. Values to enter:

| Field | Value |
|---|---|
| Project name | AgentSpend Rail |
| Track | **Agent Vault: Online & Onchain Checkouts (Self)** |
| Repo URL | https://github.com/Rujekk/agentspend-rail |
| Demo video | _(link added after the real run is recorded)_ |
| Payout wallet | `0x9be63B7D664261A4D8c8aDa8442d76794be5659e` |
| ERC-8004 agent ID | `10186` (registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, Celo mainnet) |
| Attribution codes | `agentspend_rail`, `celo_51ff2ced5a72` |
| Named user | elsanani |

### C. Flagged rule — operator's own step (not actioned by the agent)

The event rules include **"Follow @Celo and @CeloDevs on X."** The agent does not touch the operator's X account under any circumstances; if this rule is enforced, it is the operator's own one-minute step.

## Addresses

| Thing | Value |
|---|---|
| Admin EOA (faucet-funded burner) | `0xb521772A5F2E3f918174Ff1152c744243b84611d` |
| Session EOA (burner) | `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` |
| ERC-8004 registry / agent id | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` / **10186** |
| Attribution codes | `agentspend_rail`, `celo_51ff2ced5a72` |
| Balances at write-up (verified on-chain 2026-11-30) | admin 0.161326 CELO + 0.011625 USDC; session 0.045340 CELO |
| Agent Vault wallet | created in operator step A; address recorded in `agents/state.json` at funding time |
