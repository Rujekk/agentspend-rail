// register_identity.ts — register the agent wallet on ERC-8004 directly.
// The Identity Registry's register() is permissionless and gas-only; the
// registrant is the caller — our wallet (admin EOA == Altana 7702 address).
// This is independent of the Altana relay and its KeyStore fee gate.
import { encodeFunctionData, parseEventLogs, type Address } from "viem";
import {
  adminWalletClient,
  publicClient,
  taggedSend,
  adminAddress,
  ERC8004_REGISTRY,
  saveState,
} from "./lib.js";

const REGISTRY_ABI = [
  {
    type: "function",
    name: "register",
    stateMutability: "nonpayable",
    inputs: [{ name: "agentURI", type: "string" }],
    outputs: [{ name: "agentId", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "event",
    name: "Registered",
    inputs: [
      { name: "agentId", type: "uint256", indexed: true },
      { name: "agentURI", type: "string", indexed: false },
      { name: "owner", type: "address", indexed: true },
    ],
  },
] as const;

const AGENT_URI =
  "https://raw.githubusercontent.com/Rujekk/agentspend-rail/main/agent-card.json";

async function main() {
  const admin = adminAddress();
  const before = await publicClient.readContract({
    address: ERC8004_REGISTRY,
    abi: REGISTRY_ABI,
    functionName: "balanceOf",
    args: [admin],
  });
  console.log("existing ERC-8004 agents for wallet:", before.toString());
  if (before > 0n) {
    console.log("already registered — skipping.");
    return;
  }
  const hash = await taggedSend(adminWalletClient(), {
    to: ERC8004_REGISTRY,
    data: encodeFunctionData({
      abi: REGISTRY_ABI,
      functionName: "register",
      args: [AGENT_URI],
    }),
  });
  const receipt = await publicClient.getTransactionReceipt({ hash });
  const events = parseEventLogs({
    abi: REGISTRY_ABI,
    eventName: "Registered",
    logs: receipt.logs,
  });
  const agentId = events[0]?.args.agentId;
  console.log("register tx:", hash);
  console.log("agentId:", agentId?.toString());
  saveState({
    erc8004: {
      status: "registered",
      chainId: 42220,
      registry: ERC8004_REGISTRY,
      agentId: agentId?.toString(),
      transactionHash: hash,
      agentURI: AGENT_URI,
      via: "direct EOA call (gas only)",
    },
  });
  console.log("state saved.");
}

main().catch((e) => {
  console.error("REGISTER FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
