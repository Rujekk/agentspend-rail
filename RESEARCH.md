# AgentSpend Rail — Phase 1 Research

Hackathon: **Agents Open for Business** (Loops House) · Primary track: **Altana Smart Agentic Wallets**
Deadline: 7 Dec 2026, 09:00 GMT · Chain: **Celo mainnet only (42220)** · RPC used: `https://forno.celo.org` (verified live, block 84,141,274 at research time)

## (a) Altana wallet + session key creation — ✅ FULLY PROGRAMMATIC, no gate

- Creation is 100% code via the TypeScript SDK `@altananetwork/sdk` (Node 18+). Private-key path (for agents/CLI, no biometrics):
  `createClient({ chains: [CELO], appCode })` → `signerFromPrivateKey(pk)` → `client.createWallet({ signer })` → `client.grantSession({ wallet, signer, sessionSigner, permissions: { calls, spend }, expiry })` → agent acts via `client.execute({ session, calls })` / `client.fetchWithX402({ session, url })` → `client.revokeSession({ wallet, signer, session })` (one call, cuts access everywhere).
- Docs state verbatim for the private-key path: *"No custody, no Altana API key, no off-chain service involved."* No web signup, no identity verification, no paid plan. (A passkey/browser path exists for consumers; we do not use it.)
- **Celo has a standalone Keystore** — sessions granted on Celo register in Celo's own Keystore, so **no Ethereum-mainnet gas is needed**:
  - KeyStore `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c` · KeyStoreController `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6`
  - Relay: `https://relay.altana.network` — on Celo the relay takes its fee **in CELO or in a stablecoin the wallet holds (USDC, USD₮, USA₮, EURm)**, priced from Celo's FeeCurrencyDirectory (`client.feeCurrencies()`).
- Session permissions shape: `calls: [{ to, … }]` allowlist + `spend: [{ token, limit (bigint, token base units), period: "day" }]` + `expiry` (unix seconds). The SDK measures every payment against the cap **before signing** and refuses over-cap payments; the onchain validator enforces allowlist/cap/expiry independently.
- Session persistence: never `JSON.stringify` a Session (embeds the key + bigints). Supported pattern: generate the session key ourselves (`signerFromPrivateKey(sessionKey)`), store the key in the secrets dir, and re-derive/re-grant as needed; `serializeSession`/`deserializeSession` also exist.
- Session-key Keystore registration is on by default in `grantSession` (one-time registration write per Keystore chain; `register: false` skips it but then Keystore readers can't verify the key — we keep it ON for provability).
- ERC-8004 is built into the SDK: `client.registerAgentIdentity({ wallet, signer })` / `registerErc8004Agent(...)`.
- Attribution is built in too: `createClient({ chains: [CELO], appCode: ["agentspend_rail", "celo_…"] })` makes every `execute` tx carry the ERC-8021 suffix `altana,agentspend_rail,celo_…` (≈700 extra gas). `parseAttribution(tx.input)` reads codes back.
- Sources: docs.altana.network — /getting-started/private-key, /use-cases/1-agent-wallet-policy, /sdk/grant-session, /sdk/x402, /use-cases/6-agent-pays-api-x402, /sdk/attribution, /sdk/erc8004, /concepts/networks, /concepts/sessions, /concepts/off-chain-signatures; forum.celo.org Altana launch post (live on Celo mainnet).

## (b) ERC-8004 on Celo mainnet — ✅

- Identity Registry: **`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`** (same canonical address on all mainnets). Reputation Registry: `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`.
- Register call: `register(string tokenURI)` (also `register()` / `register(string, MetadataEntry[])`) on the Identity Registry → returns `agentId` (ERC-721). `register()` sets the agent wallet to the tx sender; no protocol fee, gas only. The tokenURI points to a hosted registration/agent-card JSON (any HTTPS URL, IPFS, or data: URI).
- We will register **the Altana smart wallet** as the agent (via the SDK's registerAgentIdentity through `execute`, so the wallet is the registrant/owner and the tx is relay-paid + tagged).
- Explorers: 8004scan.io (agent page), Keystore Explorer explorer.altana.network.
- Sources: docs.celo.org/build/agents/8004; docs.altana.network/sdk/erc8004; docs.altana.network/concepts/networks.

## (c) ERC-8021 attribution tag — ⚠️ mechanics solved; the *credited* code is program-assigned

- Wire format (ERC-8021 Schema 0): calldata suffix built by `@celo/attribution-tags` — `toDataSuffix(code | [codes])`; codes are `[a-z0-9_]{1,32}`; multiple codes can ride one tx; the EVM ignores trailing bytes so semantics never change. `verifyTx({ client, hash })` decodes codes from a landed tx (including inside ERC-4337 handleOps bundles). Tagging is open to everyone; **which codes get credited is resolved at the program/registry layer**.
- Self-derivation exists (`codeFromHostname`, `codeFromRepo` = `"celo_" + sha256(slug)[0:12]`), **but I verified empirically that live Loops House entries' codes are NOT repo-derived**: e.g. Proofdesk's code is `celo_2473a9ea4724` while sha256("akuraposo/proofdesk")→`celo_a90900c08f06`; CeloGuard's is `celo_958b87119970` while sha256("devbox-zero-ops/celo-corridor-agent")→`celo_120895458325`. Conclusion: **the credited code is assigned at hackathon/project registration** (consistent with BUILDERS.md: "Hackathons … assign your code when you register").
- **Our plan:** from the very first transaction, every tx carries BOTH (i) our own app code `agentspend_rail` and (ii) `celo_51ff2ced5a72` (= codeFromRepo("rujekk/agentspend-rail"), the standard repo-derived form). If Loops House registration assigns a different `celo_…` code, we add it to the code list for all subsequent txs (multi-code suffixes are supported by both the Celo SDK and Altana's `appCode`). ⚠️ Txs already landed cannot be re-tagged — so **if the operator can obtain the assigned code from registration before our mainnet activity, that is strictly better**; otherwise the earliest txs carry our two codes and later txs carry all three.
- For EOA-signed txs (faucet-funded admin ops, e.g. a DEX swap), append `toDataSuffix([...])` to calldata manually (plain CELO transfers can carry the suffix as tx data).
- Sources: github.com/celo-org/attribution-tags (README, BUILDERS.md, SDK README); docs.altana.network/sdk/attribution; loops.house project pages of prior entries (Attessa, Proofdesk, CeloGuard, NovaCorridor).

## (d) Faucets — ✅ CELO claimed via plain API (no CAPTCHA); ⛔ USD₮ faucet is DRAINED

FaucetDrops (app.faucetdrops.io) is a Next.js SPA backed by `https://faucetdrops-backend.onrender.com`. Claim flow is a plain JSON POST — **no CAPTCHA token in the payload**:
`POST /claim { userAddress, faucetAddress, secretCode, chainId }`; metadata via `GET /api/faucet/slug/{slug}`.

- **CELO faucet** (`celo-agentic-hackathons-celo-3585`, code `PM2M4C`): faucet contract `0xe0a88d9408460c097bfc4552b1a4a4055ed23585`, claim 0.25 CELO, on-chain balance ~62.6 CELO.
  → **CLAIMED OK** to admin EOA: tx `0x22fdd6ddc22e659808fa2b328ba9c9522fa097d52211eaf4cfa09bf5a3b0e807`, admin balance verified 0.25 CELO on-chain.
- **USD₮ faucet** (`celo-agentic-hackathons-usdt-c654`, code `QXO4ND`): faucet contract `0x38e18a785b818ecf8e0e80aa3b4df1f546c2c654`, claim 0.10 USD₮ — **but its on-chain USD₮ balance is only 5200 base units = 0.0052 USD₮** (verified via `balanceOf`), and the claim reverts with custom error `0xf4d678b8`. **The USD₮ faucet is effectively empty** (first-come-first-served; may be refilled by organizers — worth retrying periodically).
  → **Workaround within faucet-only funds:** swap a slice of the faucet CELO into USDC on a Celo DEX (Uniswap v3) from the admin EOA. USDC (`0xcebA9300f2b948710d2653dD7B07f33A8B32118C`, 6dp) is the Celo x402 facilitator's default asset and buy's default token, so USDC serves the payment leg exactly like USD₮. All funds still originate solely from the official faucets. If the USD₮ faucet refills, claim it too and prefer USD₮.

## x402 on Celo — buyer side needs NO API key

- Facilitator: `https://api.x402.celo.org` (dashboard x402.celo.org). **Buyers need no facilitator API key and no native gas**: USD₮/USDC/USA₮ settle from an EIP-3009 `transferWithAuthorization` signature (smart-account payers sign via ERC-1271 — exactly Altana's `fetchWithX402`/`signOrder` path); Permit2 assets settle via sponsored EIP-2612 permits. The **seller's** middleware holds the API key and spends the seller's free settlement credits (100 for new accounts) — so paying public endpoints costs us nothing but the payment itself.
- USD₮ on Celo: `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`, EIP-712 domain name `Tether USD`, version `1`, 6 decimals. USDC: `0xcebA9300f2b948710d2653dD7B07f33A8B32118C`, name `USDC`, version `2`, 6 decimals.
- **usebuy.ai (buy)** is the real-service marketplace: gateway endpoints at `https://gateway.usebuy.ai/v1/…` are plain x402 — *"No key, no session, no prior relationship with the server."* A request → 402 with offers (USDC/USD₮/USA₮ on Celo mainnet) → sign → retry → 200. The `buy` CLI uses its own keychain EOA wallet, so **we will NOT use the CLI**; our agent pays the same gateway endpoints from the Altana session wallet via `fetchWithX402` (the pattern Proofdesk used: usebuy services at $0.005–0.020/call from a session-bounded Altana wallet, incl. an `X-8004-Agent-Id` header). Some services require a Self proof-of-personhood — we will pick services that don't.
- Altana `fetchWithX402` rails: `permit2-exact` and `EIP-3009`; it auto-picks the best payable option from the 402, preferring our chain. Session spend cap is checked client-side before signing AND enforced onchain.
- Sources: x402.celo.org/skill.md (facilitator integration skill, incl. buyer flow + token table); usebuy.ai/docs; docs.altana.network/use-cases/6-agent-pays-api-x402, /concepts/off-chain-signatures.

## Track fit (Altana) — what we must show

- Agent acts from a non-custodial Altana smart wallet under a person-granted session key: **spend cap + contract allowlist + expiry, enforced onchain, revocable in one tx**; agent pays its own way over x402 inside the cap. ✔ our design.
- Judging (25% each): execution quality · clear value proposition · traction = **tagged onchain activity** · **a named user with a real job done** → our named user is the operator **elsanani**; the job: a paid research/data-gathering brief executed end-to-end by the agent (paid data calls → synthesized deliverable artifact committed to the repo).
- Every entry also needs: ERC-8004 registration ✔, public GitHub repo at registration ✔ (Phase 5), attribution tag on every counted tx ✔ (plan above), prizes paid in CELO to the registered payout wallet: `0x9be63B7D664261A4D8c8aDa8442d76794be5659e`.
- ⚠️ Event rule "Follow @Celo and @CeloDevs on X" — **flagged, NOT actioned** (operator's X account is off-limits for this agent).

## Key custody (Phase 2, done)

- Fresh burners only, generated with `cast wallet new`, stored ONLY in `~/workspace/agents-open-for-business-keys/` (dir 700, files 600), never printed in this repo or reports:
  - **Admin EOA** (wallet owner; grants/revokes; holds faucet funds): `0xb521772A5F2E3f918174Ff1152c744243b84611d` — funded: **0.25 CELO** (faucet tx above).
  - **Session EOA** (the agent's session key, generated by us and passed to `grantSession` as `sessionSigner`): `0x3b5E7fD558f85c6A0388c6BfaCE1d102e9835098` — needs no funds (relay pays from wallet; session signs only).
- Note: a first keypair generated during setup leaked via tool stderr and was **discarded unused**; the pairs above were generated with output redirected straight to file.


---

## Phase 2 addendum (2026-11-30, live execution) — ⚠️ THE KEYSTORE FEE GATE

The Phase-1 note "session-key Keystore registration is on by default… we keep it ON" is superseded by a hard economic fact found only at execution time:

- **KeyStore registration costs $0.50 per key, paid in CELO.** `KeyStoreController.getRegistrationFeeInWei()` read live on Celo mainnet = **8.5616 CELO** (the controller converts a USD fee through the Chainlink CELO/USD feed; SDK source comment: "converts a USD fee (currently $0.50)"). The relay adds a margin (`registrationValueFor`), so a fresh wallet must hold **≈ 9.42 CELO** for the root registration alone.
- **The root registration is not optional in the relay flow.** A fresh wallet's first intent bundles `initialRegisterKey`; `grantSession` fails with `Not enough CELO for the registration` **even with `register: false`** (verified by a real grant attempt — nothing landed on-chain, no funds moved). A full grant (root + session registration) quotes **≈ 18.96 CELO ≈ $1.00**.
- **Budget math:** CELO ≈ $0.058 (all Uniswap v3 Celo pools agree). Total faucet funding obtained = **0.50 CELO ≈ $0.029** (2 × 0.25 claims, two participant addresses). The grant is ~19× beyond faucet funds. The USD₮ faucet was drained before we claimed (contract balance 0.0052 USD₮; claims revert `0xf4d678b8`). Aggregating more CELO claims via sybil addresses would be faucet abuse and was not done.
- **Consequence:** Altana session provisioning is ⛔ blocked until the wallet is topped up with ~20 CELO (~$1.16). All other phases completed within faucet funds.
- **Wallet shape:** the Altana wallet is an **EIP-7702** account — `createWallet` returns `wallet.address == admin EOA address`; the delegation is only installed by the first (fee-gated) relay intent, so the EOA currently has no code (`eth_getCode` = `0x`).
- **ERC-8004 was completed anyway:** the registry's `register(string)` is permissionless and gas-only, callable directly by the wallet EOA — **agent #10186**, tx `0x938521cbb4d9f07d96af1e41154350a9375739e7a567ba17db6dbf26c2fee1ff` (tagged). The SDK's `registerAgentIdentity` cannot be used pre-grant (it routes through the same fee-gated first intent).
- Operational lessons: (1) a Uniswap `STF` revert here was plain insufficient balance after gas (0.2394 < 0.24 swap amount), not a suffix/protocol issue — tagged swaps work; (2) forno.celo.org can serve stale `balanceOf` reads for a few seconds after a receipt — cross-check with a second read before concluding a transfer failed.

---

## PIVOT (2026-11-30) — Agent Vault track (Self) replaces Altana

Operator decision: abandon the Altana track (KeyStore fee gate, Phase-2 addendum
above) and enter **Agent Vault: Online & Onchain Checkouts (Self)** — 1st $700 /
2nd $300, paid in CELO. Judging: integration quality 30% · innovation/value 30% ·
named user + real job done 25% · real use 15%. Judge: Self. Everything from the
Altana run that the rules require in *every* track carries over unchanged:
ERC-8004 agent #10186 ✔, attribution codes on our own txs ✔, public repo ✔,
payout wallet `0x9be63B7D664261A4D8c8aDa8442d76794be5659e` ✔.

### What Agent Vault is (docs.agentvault.io, docs.celo.org/build/agents/agent-vault)

- A vault by **Self Labs**: the account holder stores cards, logins and
  addresses in a dashboard (app.agentvault.io). Agents receive **mock tokens**
  (`av_card_1_number_…`, `av_login_…_password_…`) and drive a browser that runs
  **inside Agent Vault's proxy**; at each fill the proxy checks the holder's
  rules and types the *real* value. The agent never holds a card number, a
  password, or a wallet key. Logins are URL-locked to their registered site.
- Integrations: hosted MCP (OAuth), self-run MCP (`@agentvault/mcp`, API key),
  **Playwright SDK `@agentvault/playwright`** (API key; tarball at
  app.agentvault.io/sdk/agentvault-playwright.tgz — not on npm), HTTP API
  (API key; everything except browser driving). Env:
  `SELF_AGENT_PAY_API_KEY` (`av_…`, shown once), `SELF_AGENT_PAY_PROXY_URL`
  (`wss://proxy.agentvault.io/v1`), `SELF_AGENT_PAY_API_URL`
  (`https://api.agentvault.io`).
- **Pricing — ✅ a Free plan exists and suffices; no paid plan, no KYC.**
  Free: $0, **5 card payments / rolling 30 days** (a "payment" = a card fill),
  1 agent card, **unlimited credentials (logins)**. Plus ($19/mo) only raises
  quotas and adds daily limits/webhooks — not needed. The Plus *trial* asks for
  a card at checkout — **we do not take it**. Account creation is an email
  sign-in at app.agentvault.io ("Your account is created on first sign-in") —
  a **human web step**, no identity verification.
- **The agent wallet (our x402 leg):** Agent Vault creates a **Celo-mainnet**
  wallet and holds its key. The holder funds it with **USDC / USD₮ / USA₮ on
  Celo** (send from any wallet; **no CELO needed** — the facilitator submits,
  the wallet only signs). The agent pays **Buy (usebuy.ai) services only** via
  MCP `pay_request` / SDK `payRequest` / HTTP `POST /v1/wallet/pay` (on the
  proxy origin), with `card` = the wallet handle `av_wallet_<userId>` from the
  token catalog's `wallets`. The answer carries `txHash`, `amount`, `token`,
  `outcome`. First payment to a new seller asks the holder to **approve the
  seller** (dashboard / Marketplace tab / prompt); `payRequest`'s `wait`
  option polls through that approval in-call. Agent-card limits govern wallet
  payments when a card is linked; an ungoverned wallet still asks before
  paying an unapproved seller. Only the holder can withdraw.
  → Our funding plan: transfer **0.011 USDC** of our existing faucet-derived
  USDC (admin EOA holds exactly 0.011625 USDC) to the AV wallet address
  (dashboard → Wallet → Receive), tagged with both ERC-8021 codes like every
  tx we originate. Two gateway calls at 0.005 USDC = 0.010, leaving ~0.001.
- **API key settings that make one key do everything** (dashboard → Vault →
  API keys → New key): Cards **All cards** (⇒ can pay from the agent wallet;
  with "Only selected" the holder must also tick *Also let this key pay from
  the agent wallet*), Logins **All logins**, Signing up **ON** ("Let this key
  create and change its own logins" — needed for `createLogin`), Verification
  **test card OFF** (a test-card key can *never* pay from the wallet and sees
  no `wallets` in its catalog). Key is shown **once** — it must reach the
  agent out-of-band and is stored only in the keys dir, never in the repo.
- **Sign-in leg — agent signup + sign-in (no card anywhere):** with the signup
  grant, the agent files `createLogin({ website, email })`; the vault mints a
  password **neither holder nor agent ever sees**; the holder approves the
  request on the dashboard Logins page (or the site+email is on their
  *Pre-approved signups* list and it returns approved instantly). The agent
  then fills the site's signup form in the proxy browser with the login's
  tokens and can sign in with them in later sessions (`tokensForUrl` →
  `logins[].tokens.email / .password`). Challenges (CAPTCHA / OTP / 3-DS) are
  handed to the holder by design — we pick a site whose recorded flow has
  none.
- **Target site: dailymotion.com** — the open recipe registry
  (`GET /v1/recipes?full=1`, no auth) carries a **verified** signup recipe
  (`signup:dailymotion.com`, last verified 2026-09-30, **ownerSteps: none**):
  stepped flow — "Continue with email" → email box `#username` (takes an
  email) → password `input[type="password"]` → date-of-birth as three native
  selects (month/day/year) → signed-in home; **no code, link or CAPTCHA**;
  a fresh sign-in with the same credentials was verified to reach the signed-in
  home. Gotchas recorded: a "verify your email" notice may show (the link,
  if it ever arrives, is the owner's and is *not* needed for the demo);
  from a European egress a Sourcepoint consent iframe can intercept clicks
  (dismiss "Continue without accepting"); the sign-in reuses the same
  email-first flow. The DOB step needs a date of birth from the operator
  (env `SIGNUP_DOB`) — the code refuses to invent one. Fallbacks if the live
  flow diverges: humblebundle.com (verified recipe; email-link confirmation
  is the owner's step), deezer.com (verified but country-restricted signups).
- **Evidence a submission can show:** Agent Vault **Activity** page (per-session
  event stream incl. refusals — a record agents cannot edit), session outcomes
  (`browser.outcome()` / `get_session_outcome`: token kinds filled, denials),
  signup request ids, wallet **Payments** list (seller, amount, status,
  **Transaction** hash) and the Celo tx hashes themselves on celoscan.io.
- **What stays the same vs the Altana design:** the *job* is unchanged — two
  paid X-search calls on the usebuy.ai gateway (0.005 USDC each, POST
  `https://gateway.usebuy.ai/v1/social/x/posts/search`, payTo
  `0x20faAca5F980E29639A0FCC6dcA6988E18ed333B`) → research brief for elsanani.
  What changes is *who pays and how the mandate is enforced*: the Agent Vault
  wallet pays (we never hold its key), bounded by our own code-level budget
  (max 2 calls, max 0.005 each, 0.011 total) plus Agent Vault's agent-card
  limits and seller approvals — instead of an Altana session key.
- ⚠️ One honest limitation: x402 settlements made by Agent Vault are submitted
  by the facilitator, so they cannot carry our ERC-8021 calldata suffix
  (the event's own FAQ says x402 payments do not carry tags; sellers register
  a PayTo address instead). Our *own* originated txs (the wallet funding
  transfer) still carry both codes.
- ⚠️ Event rule "Follow @Celo and @CeloDevs on X" — flagged again, **not
  actioned** (operator's X account is off-limits for this agent).

### ⛔ Operator steps (human web steps — full checklist in SUBMISSION.md)

Account creation + wallet setup + API key are dashboard-only actions at
**https://app.agentvault.io**: (1) email sign-in (creates the account, stay on
**Free** — decline any Plus trial, it asks for a card); (2) Vault → Wallet →
Set up wallet (accept terms) and copy the wallet **Receive** address;
(3) Vault → API keys → New key with the settings above, copy the `av_…` key
**once** into the keys dir as `agentvault.env`; (4) be reachable to approve
the Dailymotion signup request and the first Buy seller payment when the job
runs (dashboard prompts / notifications, each ~1 click, 15-min window);
(5) supply the signup email + a date of birth for the Dailymotion account.
No card is added anywhere, no plan is bought, no KYC exists in this product.

Sources: docs.agentvault.io (index/quickstart/concepts, dashboard/billing,
dashboard/wallet, dashboard/api-keys, dashboard/logins, guides/sign-in,
guides/agent-signup, reference/http-api, reference/token-catalog);
docs.celo.org/build/agents/agent-vault; api.agentvault.io/v1/recipes?full=1
(registry bundle, fetched 2026-11-30); @agentvault/playwright SDK tarball
(dist/index.d.ts read directly).
