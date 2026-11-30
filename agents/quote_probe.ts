// quote_probe.ts — DIAGNOSTIC ONLY. Ask the relay what things cost; sends nothing.
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { encodeFunctionData } from "viem";
import {
  makeAltanaClient,
  adminKey,
  sessionKey,
  getWallet,
  USDC,
  ERC20_ABI,
  sessionAddress,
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

  const grantQuote = await client.quoteGrantSession({
    wallet,
    signer: adminSigner,
    sessionSigner: sessSigner,
    permissions,
    expiry,
    x402Tokens: [USDC],
  } as never);
  console.log("GRANT QUOTE:", JSON.stringify(grantQuote, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));

  const execQuote = await client.quoteExecute({
    wallet,
    signer: adminSigner,
    calls: [
      {
        to: USDC,
        data: encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "transfer",
          args: [sessionAddress(), 1n],
        }),
      },
    ],
  } as never);
  console.log("EXECUTE QUOTE (1-unit USDC transfer):", JSON.stringify(execQuote, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

main().catch((e) => {
  console.error("QUOTE FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
