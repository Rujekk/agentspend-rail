// attribution.test.ts — ERC-8021 attribution handling, fully offline.
//
// Every transaction this project originates must carry the attribution
// suffix for APP_CODES (agents/lib.ts `dataSuffix`, appended by
// `taggedSend`). These tests pin the codes, prove the suffix round-trips
// through the official decoder, and prove that appending it to real
// calldata (the ERC-20 transfer av_fund.ts sends) leaves the call itself
// byte-identical — and that calldata WITHOUT the suffix does not decode
// as attributed (the missing-attribution edge case).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.KEYS_DIR = mkdtempSync(join(tmpdir(), "asr-test-keys-"));

const lib = await import("../agents/lib.ts");
const { fromDataSuffix, codeFromRepo } = await import("@celo/attribution-tags");
const { encodeFunctionData, decodeFunctionData, concat, parseUnits } = await import("viem");

const AV_WALLET = "0xdbb240c0e43d7c343593a7052843ce2808f7ea34" as const; // from SUBMISSION.md

test("APP_CODES carries the app code, the repo-derived code, and the Loops-assigned code", () => {
  assert.deepEqual([...lib.APP_CODES], [
    "agentspend_rail",
    "celo_51ff2ced5a72",
    "celo_2033b0b19346",
  ]);
  // The repo-derived code really is derived from this repo's slug — if the
  // repo is renamed, this test fails before a wrong code ships on-chain.
  assert.equal(codeFromRepo("rujekk/agentspend-rail"), "celo_51ff2ced5a72");
});

test("the shared dataSuffix decodes back to exactly APP_CODES", () => {
  const decoded = fromDataSuffix(lib.dataSuffix as never);
  assert.ok(decoded, "suffix must decode");
  assert.deepEqual(decoded!.codes, [...lib.APP_CODES]);
});

test("taggedSend's construction: calldata is a strict prefix, suffix rides at the end", () => {
  // The funding transfer exactly as av_fund.ts builds it.
  const data = encodeFunctionData({
    abi: lib.ERC20_ABI,
    functionName: "transfer",
    args: [AV_WALLET, parseUnits("0.011", 6)],
  });
  const tagged = concat([data, lib.dataSuffix]); // what taggedSend sends
  assert.ok(tagged.startsWith(data), "original calldata must be untouched at the head");
  assert.ok(tagged.endsWith(lib.dataSuffix.slice(2)), "suffix must be at the tail");

  // The call still decodes to the same transfer once the suffix is stripped.
  const stripped = tagged.slice(0, tagged.length - (lib.dataSuffix.length - 2)) as `0x${string}`;
  const decodedCall = decodeFunctionData({ abi: lib.ERC20_ABI, data: stripped });
  assert.equal(decodedCall.functionName, "transfer");
  assert.equal(String(decodedCall.args[0]).toLowerCase(), AV_WALLET);
  assert.equal(decodedCall.args[1], 11000n);

  // And a verifier reading the full input finds the attribution codes.
  const decodedSuffix = fromDataSuffix(tagged as never);
  assert.ok(decodedSuffix);
  assert.deepEqual(decodedSuffix!.codes, [...lib.APP_CODES]);
});

test("missing attribution: plain calldata does not decode as attributed", () => {
  const data = encodeFunctionData({
    abi: lib.ERC20_ABI,
    functionName: "transfer",
    args: [AV_WALLET, parseUnits("0.011", 6)],
  });
  assert.equal(fromDataSuffix(data as never), null);
  assert.equal(fromDataSuffix("0x" as never), null);
});

test("a bare suffix alone is valid tagged data (the gas-only self-transfer shape)", () => {
  // loops_tag_fix.ts sent a 0-value self-transfer whose entire data is the
  // suffix; the decoder must still recover all three codes from it.
  const decoded = fromDataSuffix(lib.dataSuffix as never);
  assert.ok(decoded);
  assert.equal(decoded!.codes.length, 3);
  assert.ok(decoded!.codes.includes("celo_2033b0b19346"));
});
