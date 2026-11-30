// ⚠️ DEPRECATED (2026-11-30 pivot) — Altana track ABANDONED (hidden
// KeyStore registration fee, see provision.ts banner and README.md).
// Do NOT run. Agent Vault track: agents/av_*.ts. Kept for history only.
//
// provision2.ts — real grant attempt with register:false (account-only session).
// The KeyStore registry entry is skipped (it carries a $0.50/key protocol fee
// payable in CELO, beyond faucet funds); the account-level authorization —
// cap, allowlist, expiry, enforced by the account contract — is unaffected.
// The key can be registered later with registerSessionKey once funded.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { signerFromPrivateKey, serializeSession } from "@altananetwork/sdk";
import {
  makeAltanaClient,
  adminKey,
  sessionKey,
  sessionAddress,
  adminAddress,
  getWallet,
  USDC,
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
    register: false,
    onStatus: (s: string, d?: unknown) =>
      console.log("  grant status:", s, d ? JSON.stringify(d).slice(0, 200) : ""),
  } as never);
  const session = granted as unknown as {
    walletAddress: Address;
    publicKey: string;
    expiry: number;
    keyId?: string;
    keyHash?: string;
    status?: string;
    transactionHash?: string;
    legs?: unknown;
  };
  console.log(
    "GRANT RESULT status:", session.status,
    "| keyId:", session.keyId,
    "| tx:", session.transactionHash ?? "(see legs)",
  );
  console.log("legs:", JSON.stringify(session.legs, (_k, v) => (typeof v === "bigint" ? v.toString() : v))?.slice(0, 1500));

  if (session.status === "granted") {
    const serialized = serializeSession(session as never);
    writeFileSync(join(KEYS_DIR, "session.json"), JSON.stringify(serialized, null, 2), {
      mode: 0o600,
    });
    console.log("serialized session saved to KEYS_DIR/session.json");
    saveState({
      session: {
        publicKey: session.publicKey,
        keyId: session.keyId,
        keyHash: session.keyHash,
        grantTx: session.transactionHash,
        expiry: session.expiry,
        usdcDailyCap: USDC_DAILY_CAP.toString(),
        allowlist: [USDC],
        keystoreRegistered: false,
      },
    });
  }

  const celoBal = await publicClient.getBalance({ address: adminAddress() });
  const usdcBal = await erc20Balance(USDC, adminAddress());
  console.log("wallet balances now:", fmtCelo(celoBal), "|", fmtUsdc(usdcBal));
}

main().catch((e) => {
  console.error("GRANT FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
