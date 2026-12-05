// identity.test.ts — ERC-8004 registration encoding/parsing, fully offline.
//
// Pins the exact registration that was submitted on Celo mainnet: the
// registry address (agents/lib.ts), the agentURI (agent-card.json on the
// repo's main branch), the register() calldata, and the parsing of the
// Registered event that yielded agent #10186.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.KEYS_DIR = mkdtempSync(join(tmpdir(), "asr-test-keys-"));

const lib = await import("../agents/lib.ts");
const core = await import("../agents/identity_core.ts");
const { decodeFunctionData, encodeEventTopics, encodeAbiParameters } = await import("viem");

const ADMIN = "0xb521772A5F2E3f918174Ff1152c744243b84611d" as const; // from SUBMISSION.md

/** Fabricate a receipt log for an event (this viem build has no encodeEventLog). */
function fakeLog(
  abi: never,
  eventName: string,
  indexedArgs: Record<string, unknown>,
  dataTypes: readonly { type: string }[],
  dataValues: readonly unknown[],
) {
  return {
    address: lib.ERC8004_REGISTRY,
    topics: encodeEventTopics({ abi, eventName, args: indexedArgs } as never),
    data: encodeAbiParameters(dataTypes as never, dataValues as never),
    blockNumber: 84148000n,
    transactionHash: "0x" + "00".repeat(32),
    logIndex: 0,
  };
}

test("the registry constant is the Celo ERC-8004 Identity Registry", () => {
  assert.equal(lib.ERC8004_REGISTRY, "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");
});

test("AGENT_URI is the submitted agent-card URL", () => {
  assert.equal(
    core.AGENT_URI,
    "https://raw.githubusercontent.com/Rujekk/agentspend-rail/main/agent-card.json",
  );
});

test("buildRegisterCalldata encodes register(agentURI) and round-trips", () => {
  const data = core.buildRegisterCalldata();
  const decoded = decodeFunctionData({ abi: core.REGISTRY_ABI, data });
  assert.equal(decoded.functionName, "register");
  assert.deepEqual(decoded.args, [core.AGENT_URI]);
  // A different URI encodes differently — the default is not decorative.
  const other = core.buildRegisterCalldata("https://example.com/other.json");
  assert.notEqual(other, data);
  assert.deepEqual(decodeFunctionData({ abi: core.REGISTRY_ABI, data: other }).args, [
    "https://example.com/other.json",
  ]);
});

test("parseRegisteredAgentId reads the agentId out of a Registered receipt log", () => {
  const log = fakeLog(
    core.REGISTRY_ABI as never,
    "Registered",
    { agentId: 10186n, owner: ADMIN },
    [{ type: "string" }],
    [core.AGENT_URI],
  );
  const parsed = core.parseRegisteredAgentId([log as never]);
  assert.equal(parsed, 10186n);
});

test("parseRegisteredAgentId returns undefined when the event is absent", () => {
  assert.equal(core.parseRegisteredAgentId([]), undefined);
  // An unrelated event log in the same receipt must not be mistaken for
  // the registration.
  const ERC20_EVENTS = [
    {
      type: "event",
      name: "Transfer",
      inputs: [
        { name: "from", type: "address", indexed: true },
        { name: "to", type: "address", indexed: true },
        { name: "value", type: "uint256", indexed: false },
      ],
    },
  ] as const;
  const other = fakeLog(
    ERC20_EVENTS as never,
    "Transfer",
    { from: ADMIN, to: ADMIN },
    [{ type: "uint256" }],
    [0n],
  );
  assert.equal(core.parseRegisteredAgentId([other as never]), undefined);
});
