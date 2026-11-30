// loops_tag_fix.ts — one-off: send ONE gas-only self-transfer from the admin
// wallet carrying the current ERC-8021 data suffix (all three APP_CODES,
// including the Loops-assigned celo_2033b0b19346), verify the on-chain input
// ends with that suffix, and record the fix in state.json.
import { formatEther, type Hex } from "viem";
import {
  APP_CODES,
  dataSuffix,
  adminAddress,
  adminWalletClient,
  publicClient,
  taggedSend,
  loadState,
  saveState,
} from "./lib.js";

async function main() {
  const me = adminAddress();
  const balBefore = await publicClient.getBalance({ address: me });
  console.log(`admin ${me}: ${formatEther(balBefore)} CELO before`);
  console.log(`suffix: ${dataSuffix}`);
  console.log(`codes: ${APP_CODES.join(", ")}`);

  // 0 CELO to self; taggedSend sets data = dataSuffix when no data is given.
  const hash = await taggedSend(adminWalletClient(), { to: me, value: 0n });
  console.log(`tx: ${hash}`);

  const [tx, receipt] = await Promise.all([
    publicClient.getTransaction({ hash }),
    publicClient.getTransactionReceipt({ hash }),
  ]);
  if (receipt.status !== "success") throw new Error(`tx ${hash} not successful`);

  // Verify the on-chain input ends with our suffix, byte for byte.
  const input = tx.input.toLowerCase();
  const suffix = dataSuffix.toLowerCase();
  const endsOk = input.endsWith(suffix.slice(2));
  console.log(`input ends with suffix: ${endsOk}`);
  if (!endsOk) throw new Error("on-chain input does NOT end with the expected suffix");

  // Verify each code's ASCII appears in the trailing suffix bytes.
  for (const code of APP_CODES) {
    const codeHex = Buffer.from(code, "utf8").toString("hex");
    if (!suffix.includes(codeHex)) throw new Error(`code ${code} missing from suffix`);
  }
  console.log("all three codes present in suffix bytes: true");

  const gasCost = receipt.gasUsed * receipt.effectiveGasPrice;
  const balAfter = await publicClient.getBalance({ address: me });
  console.log(`block: ${receipt.blockNumber}`);
  console.log(`gasUsed: ${receipt.gasUsed}, gas cost: ${formatEther(gasCost)} CELO`);
  console.log(`admin balance after: ${formatEther(balAfter)} CELO`);

  const at = new Date().toISOString();
  saveState({
    loopsTagFix: {
      txHash: hash,
      blockNumber: Number(receipt.blockNumber),
      at,
      from: me,
      to: me,
      valueCelo: "0",
      codes: [...APP_CODES],
      gasCostCelo: formatEther(gasCost),
      purpose:
        "Post-enrollment tx carrying the Loops-assigned attribution tag celo_2033b0b19346 (REVIEW check); earlier txs predate enrollment and carry only agentspend_rail + celo_51ff2ced5a72.",
    },
  });
  console.log("state.json updated:", JSON.stringify(loadState().loopsTagFix, null, 2));
  console.log(
    JSON.stringify({
      txHash: hash as Hex,
      blockNumber: Number(receipt.blockNumber),
      gasCostCelo: formatEther(gasCost),
      balanceAfterCelo: formatEther(balAfter),
    }),
  );
}

main().catch((e) => {
  console.error("FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
