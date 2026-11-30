// quote_probe2.ts — DIAGNOSTIC ONLY. Quote a grant with register:false.
import { signerFromPrivateKey } from "@altananetwork/sdk";
import {
  makeAltanaClient,
  adminKey,
  sessionKey,
  getWallet,
  USDC,
} from "./lib.js";

async function main() {
  const client = makeAltanaClient();
  const wallet = await getWallet();
  const adminSigner = signerFromPrivateKey(adminKey());
  const sessSigner = signerFromPrivateKey(sessionKey());
  const expiry = Math.floor(Date.now() / 1000) + 4 * 24 * 3600;
  const permissions = {
    calls: [{ to: USDC }],
    spend: [{ token: USDC, limit: 11000n, period: "day" as const }],
  };

  const q = await client.quoteGrantSession({
    wallet,
    signer: adminSigner,
    sessionSigner: sessSigner,
    permissions,
    expiry,
    x402Tokens: [USDC],
    register: false,
  } as never);
  console.log("GRANT QUOTE (register:false):", JSON.stringify(q, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

main().catch((e) => {
  console.error("QUOTE FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
