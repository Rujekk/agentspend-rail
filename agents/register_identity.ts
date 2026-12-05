// register_identity.ts — register the agent wallet on ERC-8004 directly.
// The Identity Registry's register() is permissionless and gas-only; the
// registrant is the caller — our wallet (admin EOA == Altana 7702 address).
// This is independent of the Altana relay and its KeyStore fee gate.
// ABI / agentURI / calldata / event parsing live in identity_core.ts.
import {
  adminWalletClient,
  publicClient,
  taggedSend,
  adminAddress,
  ERC8004_REGISTRY,
  saveState,
} from "./lib.js";
import { REGISTRY_ABI, AGENT_URI, buildRegisterCalldata, parseRegisteredAgentId } from "./identity_core.js";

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
    data: buildRegisterCalldata(),
  });
  const receipt = await publicClient.getTransactionReceipt({ hash });
  const agentId = parseRegisteredAgentId(receipt.logs);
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
