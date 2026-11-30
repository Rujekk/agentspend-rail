// fund.ts — turn faucet CELO into the agent's working balances, all tagged.
// NOTE: the Altana wallet is an EIP-7702 account — wallet.address == admin EOA.
// So "funding the wallet" = funding the admin address; no self-transfers needed.
//   1. Admin swaps 0.20 CELO -> USDC on Uniswap v3 (fee 3000 pool).
//   2. Session EOA tops the wallet/admin up with 0.20 CELO (relay/Keystore fees).
// Every EOA tx carries our ERC-8021 attribution suffix.
import { encodeFunctionData, parseEther, type Address } from "viem";
import {
  adminWalletClient,
  sessionWalletClient,
  publicClient,
  taggedSend,
  getWallet,
  ERC20_ABI,
  CELO_TOKEN,
  USDC,
  UNISWAP_ROUTER,
  UNISWAP_QUOTER,
  erc20Balance,
  adminAddress,
  sessionAddress,
  fmtCelo,
  fmtUsdc,
  saveState,
} from "./lib.js";

const QUOTER_ABI = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "fee", type: "uint24" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "sqrtPriceX96After", type: "uint160" },
      { name: "initializedTicksCrossed", type: "uint32" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

const ROUTER_ABI = [
  {
    type: "function",
    name: "exactInputSingle",
    stateMutability: "payable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "fee", type: "uint24" },
          { name: "recipient", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "amountOutMinimum", type: "uint256" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;

const SWAP_IN = parseEther("0.20");
const FEE = 3000;

async function main() {
  const wallet = await getWallet();
  const walletAddr = wallet.address as Address;
  const admin = adminAddress();
  const session = sessionAddress();
  console.log("admin (= altana wallet, EIP-7702):", admin, "| wallet.address:", walletAddr);
  console.log("session EOA:", session);

  const adminClient = adminWalletClient();

  // 1. Quote + approve + swap CELO -> USDC
  const quoteRes = (await publicClient.readContract({
    address: UNISWAP_QUOTER,
    abi: QUOTER_ABI,
    functionName: "quoteExactInputSingle",
    args: [
      {
        tokenIn: CELO_TOKEN,
        tokenOut: USDC,
        amountIn: SWAP_IN,
        fee: FEE,
        sqrtPriceLimitX96: 0n,
      },
    ],
  })) as readonly [bigint, bigint, number, bigint];
  const quote = quoteRes[0];
  console.log(`quote: 0.20 CELO -> ${fmtUsdc(quote)}`);
  const minOut = (quote * 95n) / 100n;

  const approveHash = await taggedSend(adminClient, {
    to: CELO_TOKEN,
    data: encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "approve",
      args: [UNISWAP_ROUTER, SWAP_IN],
    }),
  });
  console.log("approve tx:", approveHash);

  const swapHash = await taggedSend(adminClient, {
    to: UNISWAP_ROUTER,
    data: encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: CELO_TOKEN,
          tokenOut: USDC,
          fee: FEE,
          recipient: admin,
          amountIn: SWAP_IN,
          amountOutMinimum: minOut,
          sqrtPriceLimitX96: 0n,
        },
      ],
    }),
  });
  const usdcAdmin = await erc20Balance(USDC, admin);
  console.log("swap tx:", swapHash, "-> wallet USDC:", fmtUsdc(usdcAdmin));

  // 2. Session EOA tops up the wallet/admin with CELO for relay + Keystore fees
  const topupHash = await taggedSend(sessionWalletClient(), {
    to: admin,
    value: parseEther("0.20"),
  });
  console.log("session -> wallet 0.20 CELO tx:", topupHash);

  const walletCelo = await publicClient.getBalance({ address: admin });
  const walletUsdc = await erc20Balance(USDC, admin);
  console.log("wallet balances:", fmtCelo(walletCelo), "|", fmtUsdc(walletUsdc));

  saveState({
    walletAddress: walletAddr,
    adminAddress: admin,
    sessionEoaAddress: session,
    swap: { approveTx: approveHash, swapTx: swapHash, amountInCelo: "0.20", quotedUsdc: quote.toString(), receivedUsdc: usdcAdmin.toString() },
    funding: { sessionTopupTx: topupHash, celoToWallet: "0.20" },
  });
  console.log("state saved.");
}

main().catch((e) => {
  console.error("FUND FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
