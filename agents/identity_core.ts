// identity_core.ts — the ERC-8004 registration pieces, side-effect free.
//
// register_identity.ts is the shell that sends the transaction; everything
// deterministic about the registration — the registry ABI, the agentURI,
// the calldata encoding and the Registered-event parsing — lives here so
// the test suite can verify it offline against the exact values that were
// submitted on Celo mainnet (agent #10186).
import {
  encodeFunctionData,
  parseEventLogs,
  type Address,
  type Hex,
  type Log,
} from "viem";

export const REGISTRY_ABI = [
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

export const AGENT_URI =
  "https://raw.githubusercontent.com/Rujekk/agentspend-rail/main/agent-card.json";

/** Calldata for register(agentURI), before the ERC-8021 suffix is appended. */
export function buildRegisterCalldata(agentURI: string = AGENT_URI): Hex {
  return encodeFunctionData({
    abi: REGISTRY_ABI,
    functionName: "register",
    args: [agentURI],
  });
}

/** The agentId from a receipt's Registered event, or undefined if absent. */
export function parseRegisteredAgentId(logs: readonly Log[]): bigint | undefined {
  const events = parseEventLogs({
    abi: REGISTRY_ABI,
    eventName: "Registered",
    logs: logs as Log[],
  });
  return events[0]?.args.agentId;
}

export type { Address };
