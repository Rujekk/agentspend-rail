// ⚠️ DEPRECATED (2026-11-30 pivot) — Altana session revoke demo; no live
// Altana session was ever granted (KeyStore fee gate), so there is
// nothing to revoke. Agent Vault track: agents/av_*.ts. History only.
//
// revoke.ts — prove the owner's kill switch, then leave the agent live.
//   1. Admin revokes the session in ONE transaction.
//   2. A session execute afterwards must fail (key no longer authorized).
//   3. Admin re-grants a fresh session (same mandate) so the agent ends LIVE.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData } from "viem";
import {
  signerFromPrivateKey,
  deserializeSession,
  serializeSession,
  type Session,
} from "@altananetwork/sdk";
import {
  makeAltanaClient,
  adminKey,
  sessionKey,
  getWallet,
  USDC,
  KEYS_DIR,
  ERC20_ABI,
  saveState,
} from "./lib.js";

const USDC_DAILY_CAP = 11000n;
const PAYOUT_WALLET = "0x9be63B7D664261A4D8c8aDa8442d76794be5659e" as const;

function loadSession(): Session {
  const stored = JSON.parse(readFileSync(join(KEYS_DIR, "session.json"), "utf8"));
  return deserializeSession(stored, signerFromPrivateKey(sessionKey()));
}

async function main() {
  const client = makeAltanaClient();
  const wallet = await getWallet();
  const adminSigner = signerFromPrivateKey(adminKey());
  const session = loadSession();
  const out: Record<string, unknown> = {};

  // 1. One-tx revoke
  const revoked = await client.revokeSession({
    wallet,
    signer: adminSigner,
    session,
    onStatus: (s: string) => console.log("  revoke status:", s),
  } as never);
  console.log("REVOKE RESULT:", JSON.stringify(revoked, (_k, v) => (typeof v === "bigint" ? v.toString() : v))?.slice(0, 800));
  out.revoke = JSON.parse(JSON.stringify(revoked, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

  // 2. The revoked key must now be powerless
  try {
    await client.execute({
      session,
      calls: [
        {
          to: USDC,
          data: encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "transfer",
            args: [PAYOUT_WALLET, 100n],
          }),
        },
      ],
    } as never);
    out.postRevokeExecute = "NOT refused — investigate";
    console.log("post-revoke execute: NOT refused — investigate");
  } catch (e) {
    out.postRevokeExecute = "FAILED as required (session revoked)";
    out.postRevokeError = e instanceof Error ? e.message.slice(0, 300) : String(e);
    console.log("post-revoke execute: FAILED as required (session revoked)");
  }

  // 3. Re-grant so the agent ends live
  const expiry = Math.floor(Date.now() / 1000) + 4 * 24 * 3600;
  const granted = await client.grantSession({
    wallet,
    signer: adminSigner,
    sessionSigner: signerFromPrivateKey(sessionKey()),
    permissions: {
      calls: [{ to: USDC }],
      spend: [{ token: USDC, limit: USDC_DAILY_CAP, period: "day" }],
    },
    expiry,
    x402Tokens: [USDC],
    register: false,
    onStatus: (s: string) => console.log("  re-grant status:", s),
  } as never);
  const s = granted as unknown as { status?: string; transactionHash?: string; keyId?: string; publicKey: string };
  console.log("RE-GRANT status:", s.status, "| tx:", s.transactionHash);
  if (s.status === "granted") {
    writeFileSync(join(KEYS_DIR, "session.json"), JSON.stringify(serializeSession(granted as never), null, 2), { mode: 0o600 });
    out.regrant = { tx: s.transactionHash, keyId: s.keyId, expiry };
  }
  saveState({ revokeDemo: out });
  console.log("state saved.");
}

main().catch((e) => {
  console.error("REVOKE FLOW FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
