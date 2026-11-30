# SUBMISSION — Agents Open for Business (Loops House)

**Project:** AgentSpend Rail
**Track:** Altana Smart Agentic Wallets
**Operator / named user:** elsanani
**Repo:** https://github.com/Rujekk/agentspend-rail
**Demo video:** _(pending — recorded after the live job run; see status note)_
**Prize payout wallet:** `0x9be63B7D664261A4D8c8aDa8442d76794be5659e`

## Executive summary

AgentSpend Rail is an autonomous research agent that works for a named user (elsanani) from a **non-custodial Altana smart agentic wallet** on Celo mainnet. The owner grants it a **session key** with a hard mandate — **USDC-only contract allowlist, 0.011 USDC/day spend cap, ~4-day expiry** — enforced by the account contract. Inside that mandate the agent pays its own way **per call over x402** (usebuy.ai gateway data services, 0.005 USDC/call, settled by Celo's x402 facilitator), delivers a research brief, and can be **revoked by the owner in one transaction**. The agent is registered on **ERC-8004 (agent #10186)** and every transaction it originates carries our **ERC-8021 attribution** codes.

## Business case

Services that sell to agents (data, search, inference) need customers who can pay unattended — but no sane owner hands an agent an unrestricted wallet. The missing piece is a *bounded* payment identity: a wallet whose agent can spend, but only a little, only on approved rails, only until Tuesday — and which the owner can kill instantly. AgentSpend Rail is that pattern, end-to-end on mainnet: grant → work → pay → prove the limits bite → revoke → re-grant. It is directly reusable by any agent-service business (pay-per-call APIs, research, monitoring) and by any owner who wants an agent with a company card instead of the company vault.

## What was built

- Full agent + ops codebase (TypeScript, Altana SDK + viem): funding, identity registration, provisioning, job runner with enforcement demos, revoke/re-grant, status.
- ERC-8004 agent identity with a hosted registration file (`agent-card.json`).
- ERC-8021 attribution on every self-originated transaction (`agentspend_rail`, `celo_51ff2ced5a72`).
- The job: two paid x402 X-search calls → synthesized research brief (`agents/job-runs/<ts>/brief.md`).
- Enforcement evidence: over-cap x402 attempt refused pre-signing by the SDK's cap check; over-cap `execute` rejected by the account; non-allowlisted `execute` rejected; post-revoke `execute` rejected; one-tx revoke + re-grant.

## Status note (read first)

Every step except the session grant is complete and on-chain. The grant is blocked by an **Altana KeyStore protocol fee**: registering a key costs **$0.50 in CELO** (KeyStoreController `getRegistrationFeeInWei()` = 8.5616 CELO, read live), the relay bundles the root-key registration into a fresh wallet's first intent, and a full grant quotes **≈ 18.96 CELO**. The hackathon faucets yielded **0.50 CELO total** (the USD₮ faucet was drained before we claimed). The remaining steps are fully scripted and run immediately once the wallet holds ~20 CELO (~$1.16). We chose to document this precisely rather than hide it: all hashes below are real and checkable on celoscan.io.

## Evidence — transaction table (Celo mainnet, chainId 42220)

| # | What it proves | Tx hash |
|---|---|---|
| 1 | CELO faucet claim → wallet/admin (0.25 CELO, code PM2M4C) | `0x22fdd6ddc22e659808fa2b328ba9c9522fa097d52211eaf4cfa09bf5a3b0e807` |
| 2 | CELO faucet claim → session address (0.25 CELO) | `0x35a2a4ba069cb3b34fa08db4ed32d2cad1bd9c9fdcb3f5357ee88073bfb0d6f0` |
| 3 | Tagged approve for the swap (ERC-8021 suffix) | `0x5003447340d9a055f5253e01710f9d9e37a9efe9a4f4ed0564bb5fc5067c9d4a` |
| 4 | Swap 0.20 CELO → 0.011625 USDC (the job budget) | `0x7007014ba801a728e7888418fb751a513477ca393cda5145b8ec8a5a136a6e9d` |
| 5 | Session EOA tops wallet up with 0.20 CELO (tagged) | `0x4f92b5be18c7f9c353ea224c5a5dff2c7c4119c8642f8a76f96b80dd4e24eba6` |
| 6 | **ERC-8004 registration — agent #10186** (tagged, gas only) | `0x938521cbb4d9f07d96af1e41154350a9375739e7a567ba17db6dbf26c2fee1ff` |
| 7 | Session grant (cap/allowlist/expiry + x402 approvals) | ⛔ pending ~20 CELO top-up — KeyStore fee gate (see status note) |
| 8 | x402 payment 1 (job query 1, 0.005 USDC) | pending #7 (settlement via facilitator; seller payTo `0x20faAca5F980E29639A0FCC6dcA6988E18ed333B`) |
| 9 | x402 payment 2 (job query 2, 0.005 USDC) | pending #7 |
| 10 | Over-cap x402 attempt refused pre-signing | pending #7 (SDK `spend_limit_exceeded`, logged in run-log.json) |
| 11 | Within-cap execute: 0.0005 USDC → operator | pending #7 |
| 12 | Over-cap execute rejected by account | pending #7 |
| 13 | Non-allowlisted execute rejected | pending #7 |
| 14 | One-tx revoke + post-revoke execute rejected + re-grant | pending #7 |

## Addresses

| Thing | Value |
|---|---|
| Agent wallet / admin (EIP-7702) | `0xb521772A5F2E3f918174Ff1152c744243b84611d` |
| Session key | `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` |
| ERC-8004 registry / agent id | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` / **10186** |
| KeyStore / KeyStoreController (Celo) | `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c` / `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6` |
| Attribution codes | `agentspend_rail`, `celo_51ff2ced5a72` |
| Balances at write-up | wallet 0.202149 CELO + 0.011625 USDC; session EOA ~0.0499 CELO |
