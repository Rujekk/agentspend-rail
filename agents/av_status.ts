// av_status.ts — one-shot status: Agent Vault connection + catalog summary,
// on-chain balances of our two burner EOAs, and the recorded state.
import { formatEther, type Address } from "viem";
import { listTokens } from "@agentvault/playwright";
import { avConnected, OPERATOR_STEP_HINT } from "./agentvault.js";
import {
  publicClient,
  adminAddress,
  sessionAddress,
  erc20Balance,
  fmtUsdc,
  USDC,
  loadState,
} from "./lib.js";

async function main() {
  const state = loadState() as Record<string, unknown>;
  console.log("ERC-8004:", JSON.stringify(state.erc8004 ?? null));

  const me = adminAddress();
  const sess = sessionAddress();
  const [celoMe, celoSess, usdcMe] = await Promise.all([
    publicClient.getBalance({ address: me }),
    publicClient.getBalance({ address: sess }),
    erc20Balance(USDC, me),
  ]);
  console.log(`admin  ${me}: ${formatEther(celoMe)} CELO, ${fmtUsdc(usdcMe)}`);
  console.log(`session ${sess}: ${formatEther(celoSess)} CELO`);

  const avAddr = (state.agentVault as { walletAddress?: string } | undefined)?.walletAddress;
  if (avAddr) {
    const bal = await erc20Balance(USDC, avAddr as Address);
    console.log(`Agent Vault wallet ${avAddr}: ${fmtUsdc(bal)}`);
  }

  if (!avConnected()) {
    console.log("\nAgent Vault: NOT CONNECTED (no API key in the keys dir).");
    console.log(OPERATOR_STEP_HINT);
    return;
  }
  const catalog = await listTokens();
  console.log("\nAgent Vault: CONNECTED");
  console.log("userId:", catalog.userId);
  console.log(
    "wallets:",
    (catalog.wallets ?? []).map((w) => `${w.card} [${w.tokens.join("/")}]`).join(", ") || "none",
  );
  if (!catalog.wallets?.length && catalog.walletNote) {
    console.log("walletNote (repeat to the operator as-is):", catalog.walletNote);
  }
  console.log(
    "logins:",
    (catalog.logins ?? []).map((l) => `${l.label} (${l.website ?? "?"})`).join(", ") || "none",
  );
}

main().catch((e) => {
  console.error("FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
