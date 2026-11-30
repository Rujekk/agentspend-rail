// av_fund.ts — fund the Agent Vault agent wallet with USDC from our admin
// EOA, out of the EXISTING faucet-derived balance (0.011625 USDC — no new
// money). The transfer is a transaction WE originate, so it carries both
// ERC-8021 attribution codes, like every tx we send.
//
// The AV wallet's 0x address is NOT in the token catalog (only its handle
// is). The operator copies it from the dashboard (Vault -> Wallet ->
// Receive) and passes it as AGENTVAULT_WALLET_ADDRESS.
//
//   AGENTVAULT_WALLET_ADDRESS=0x…  AV_FUND_USDC=0.011 (default)  npm run av:fund
import { parseUnits, isAddress, encodeFunctionData, type Address } from "viem";
import {
  adminAddress,
  adminWalletClient,
  taggedSend,
  erc20Balance,
  fmtUsdc,
  USDC,
  ERC20_ABI,
  saveState,
  loadState,
} from "./lib.js";

async function main() {
  const to = process.env.AGENTVAULT_WALLET_ADDRESS as Address | undefined;
  if (!to || !isAddress(to)) {
    throw new Error(
      "⛔ STOP — AGENTVAULT_WALLET_ADDRESS is not set to a valid address.\n" +
        "The operator copies it from https://app.agentvault.io -> Vault -> Wallet -> Receive\n" +
        "and passes it to this script. It is the Agent Vault agent wallet on Celo mainnet.",
    );
  }
  const amountStr = process.env.AV_FUND_USDC ?? "0.011";
  const amount = parseUnits(amountStr, 6);
  const me = adminAddress();
  const before = await erc20Balance(USDC, me);
  console.log(`admin ${me} holds ${fmtUsdc(before)}`);
  if (before < amount) {
    throw new Error(
      `⛔ STOP — insufficient USDC: need ${amountStr}, hold ${fmtUsdc(before)}. No new money may be added.`,
    );
  }
  const state = loadState() as { agentVault?: { fundingTx?: string } };
  if (state.agentVault?.fundingTx) {
    throw new Error(`already funded: ${state.agentVault.fundingTx} (refusing to fund twice)`);
  }
  const data = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [to, amount],
  });
  const hash = await taggedSend(adminWalletClient(), { to: USDC, data });
  const after = await erc20Balance(USDC, me);
  const destAfter = await erc20Balance(USDC, to);
  console.log(`funded Agent Vault wallet ${to} with ${amountStr} USDC`);
  console.log(`tx: ${hash}`);
  console.log(`admin USDC now ${fmtUsdc(after)}; AV wallet USDC now ${fmtUsdc(destAfter)}`);
  saveState({
    agentVault: {
      ...(state.agentVault ?? {}),
      walletAddress: to,
      fundingTx: hash,
      fundingAmountUsdc: amountStr,
      fundedAt: new Date().toISOString(),
    },
  });
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
