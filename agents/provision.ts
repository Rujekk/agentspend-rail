// ⚠️ DEPRECATED (2026-11-30 pivot) — Altana track ABANDONED: a real
// grantSession attempt failed because Altana's relay bundles a KeyStore
// root-key registration fee (~8.56 CELO/key, ~19 CELO per grant) that
// faucet funding cannot cover. Do NOT top up, do NOT retry. The entry
// moved to the Agent Vault track — see agents/av_*.ts and README.md.
// Kept for history only.
//
// provision.ts — bring the agent to life on Celo mainnet:
//   1. Register the Altana wallet as an ERC-8004 agent (identity registry).
//   2. Grant a session to the agent's session key: USDC-only call allowlist,
//      0.011 USDC/day spend cap, ~4 day expiry, x402 approvals bundled.
// The serialized session (no secret) + the session key file live in KEYS_DIR.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  signerFromPrivateKey,
  serializeSession,
} from "@altananetwork/sdk";
import {
  makeAltanaClient,
  adminKey,
  sessionKey,
  sessionAddress,
  adminAddress,
  getWallet,
  USDC,
  CELO_TOKEN,
  KEYS_DIR,
  saveState,
  erc20Balance,
  publicClient,
  fmtCelo,
  fmtUsdc,
} from "./lib.js";
import type { Address } from "viem";

const USDC_DAILY_CAP = 11000n; // 0.011 USDC per UTC day
const EXPIRY_SECONDS = Math.floor(Date.now() / 1000) + 4 * 24 * 3600;

async function main() {
  const client = makeAltanaClient();
  const wallet = await getWallet();
  const adminSigner = signerFromPrivateKey(adminKey());
  const sessSigner = signerFromPrivateKey(sessionKey());
  console.log("wallet:", wallet.address);
  console.log("session key address:", sessionAddress());

  // 1. ERC-8004 identity
  const identity = await client.registerAgentIdentity({
    wallet,
    signer: adminSigner,
    identity: {
      name: "AgentSpend Rail",
      description:
        "Session-key-bounded research agent. Pays per call over x402 inside an onchain spend cap; owner can revoke in one tx.",
      endpoint: "https://github.com/Rujekk/agentspend-rail",
    },
  });
  console.log("ERC-8004 registration:", JSON.stringify(identity));

  // 2. Session grant
  const granted = await client.grantSession({
    wallet,
    signer: adminSigner,
    sessionSigner: sessSigner,
    permissions: {
      calls: [{ to: USDC }],
      spend: [{ token: USDC, limit: USDC_DAILY_CAP, period: "day" }],
    },
    expiry: EXPIRY_SECONDS,
    x402Tokens: [USDC],
    feeToken: CELO_TOKEN,
    onStatus: (s: string) => console.log("  grant status:", s),
  } as never);
  // GrantSessionResult IS the Session, plus keyId/keyHash/status/tx info.
  const session = granted as unknown as {
    walletAddress: Address;
    publicKey: string;
    expiry: number;
    permissions: unknown;
    keyId?: string;
    keyHash?: string;
    status?: string;
    transactionHash?: string;
  };
  console.log(
    "session granted. status:", session.status,
    "| keyId:", session.keyId,
    "| grant tx:", session.transactionHash ?? "(see relay steps)",
  );

  const serialized = serializeSession(session as never);
  writeFileSync(join(KEYS_DIR, "session.json"), JSON.stringify(serialized, null, 2), {
    mode: 0o600,
  });
  console.log("serialized session saved to KEYS_DIR/session.json");

  // x402 approvals are verified by fetchWithX402 itself before the first
  // payment (checkApprovals defaults to true — it refuses rather than
  // settling into a revert), so the job run is the proof.
  const celoBal = await publicClient.getBalance({ address: adminAddress() });
  const usdcBal = await erc20Balance(USDC, adminAddress());
  console.log("wallet balances now:", fmtCelo(celoBal), "|", fmtUsdc(usdcBal));

  saveState({
    erc8004: identity,
    session: {
      publicKey: session.publicKey,
      keyId: session.keyId,
      keyHash: session.keyHash,
      grantTx: session.transactionHash,
      expiry: session.expiry,
      usdcDailyCap: USDC_DAILY_CAP.toString(),
      allowlist: [USDC],
    },
  });
  console.log("state saved.");
}

main().catch((e) => {
  console.error("PROVISION FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
