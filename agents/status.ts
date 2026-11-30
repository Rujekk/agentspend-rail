// status.ts — one-screen state of the whole deployment (read-only).
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  publicClient,
  adminAddress,
  sessionAddress,
  erc20Balance,
  loadState,
  USDC,
  USDT,
  CELO_TOKEN,
  ERC8004_REGISTRY,
  KEYS_DIR,
  fmtCelo,
  fmtUsdc,
} from "./lib.js";

const REGISTRY_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
const CONTROLLER_ABI = [
  { type: "function", name: "getRegistrationFeeInWei", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

async function main() {
  const admin = adminAddress();
  const session = sessionAddress();
  const [adminCelo, adminUsdc, sessCelo, agents, fee] = await Promise.all([
    publicClient.getBalance({ address: admin }),
    erc20Balance(USDC, admin),
    publicClient.getBalance({ address: session }),
    publicClient.readContract({ address: ERC8004_REGISTRY, abi: REGISTRY_ABI, functionName: "balanceOf", args: [admin] }),
    publicClient.readContract({ address: "0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6", abi: CONTROLLER_ABI, functionName: "getRegistrationFeeInWei" }),
  ]);
  const state = loadState();
  console.log("== AgentSpend Rail status ==");
  console.log("wallet/admin (EIP-7702):", admin);
  console.log("  CELO:", fmtCelo(adminCelo), "| USDC:", fmtUsdc(adminUsdc));
  console.log("session EOA:", session, "| CELO:", fmtCelo(sessCelo));
  console.log("ERC-8004 agents owned:", agents.toString(), "| state:", JSON.stringify(state.erc8004 ?? null));
  console.log("session state:", JSON.stringify(state.session ?? null));
  console.log("session.json persisted:", existsSync(join(KEYS_DIR, "session.json")));
  console.log("KeyStore registration fee now:", fmtCelo(fee), "per key (root + session = 2x, plus margin)");
  console.log("last job run:", JSON.stringify(state.lastJobRun ?? null));
}

main().catch((e) => {
  console.error("STATUS FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
