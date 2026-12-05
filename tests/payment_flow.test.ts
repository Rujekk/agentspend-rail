// payment_flow.test.ts — the paid job's flow, fully offline.
//
// runPaidJob (agents/job_core.ts) takes its side effects as injected deps;
// here listTokens / payRequest are scripted stubs, the filesystem is an
// in-memory map, and the clock is fixed. No network, no Agent Vault API,
// no wallet, no real key — the stubs assert the exact requests the job
// constructs (the x402 payment leg) and the job's settlement handling.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.KEYS_DIR = mkdtempSync(join(tmpdir(), "asr-test-keys-"));

const {
  runPaidJob,
  extractPosts,
  paymentEvidence,
  idempotencyKey,
  budgetDemoKey,
  dayStamp,
  GATEWAY,
  QUERIES,
  PER_CALL_MAX,
  WALLET_FUNDING_USDC,
} = await import("../agents/job_core.ts");

const FIXED_NOW = new Date("2026-12-05T10:00:00.000Z");
const DAY = "20261205";

type PayOpts = {
  card: string;
  url: string;
  method?: string;
  body?: unknown;
  maxAmount: string;
  token?: string;
  idempotencyKey?: string;
  wait?: { timeoutMs?: number };
};

function makeCatalog(overrides: Record<string, unknown> = {}) {
  return {
    userId: "testuser",
    identity: [],
    addresses: [],
    cards: [],
    logins: [],
    wallets: [
      { card: "av_wallet_test", name: "Agent wallet", network: "celo", tokens: ["USDC", "USDT"] },
    ],
    ...overrides,
  };
}

function paidPayment(key: string, bodyObj: unknown, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    outcome: "paid",
    idempotencyKey: key,
    paymentId: `pay:test:${key}`,
    txHash: "0x" + "ab".repeat(32),
    amount: "0.005",
    token: "USDC",
    network: "celo",
    httpStatus: 200,
    body: JSON.stringify(bodyObj),
    ...extra,
  };
}

const POSTS_BODY = {
  data: [
    { text: "Shipping a new x402 agent demo on Celo today, check it out", author: "builder1" },
    { text: "too short", author: "nobody" },
    { content: "Agent wallets with hard budgets are the way forward for sure", username: "agentfan" },
  ],
};

/** Build deps with a scripted payRequest; returns deps + recording state. */
function makeDeps(payScript: (opts: PayOpts, callIndex: number) => unknown) {
  const files = new Map<string, string>();
  const calls: PayOpts[] = [];
  const saved: Record<string, unknown>[] = [];
  const deps = {
    listTokens: async () => makeCatalog(),
    payRequest: async (opts: PayOpts) => {
      calls.push(opts);
      return payScript(opts, calls.length - 1);
    },
    writeFile: (path: string, content: string) => {
      files.set(path, content);
    },
    saveState: (patch: Record<string, unknown>) => {
      saved.push(patch);
    },
    log: () => {},
    now: () => FIXED_NOW,
  };
  return { deps, files, calls, saved };
}

test("happy path: two settled x402 payments, budget-bite refusal, brief + evidence written", async () => {
  const { deps, files, calls, saved } = makeDeps((opts, i) => {
    if (i < 2) return paidPayment(opts.idempotencyKey!, POSTS_BODY);
    // Third call: the wallet cannot cover it — the SDK throws, as in the
    // real 2026-11-30 run (code insufficient_balance, nothing was paid).
    const err = new Error(
      "payRequest: The wallet holds less than the price in USDC. Ask the owner to fund it; nothing was paid.",
    ) as Error & { code?: string };
    err.code = "insufficient_balance";
    throw err;
  });

  const { evidence, briefPath } = await runPaidJob(deps as never, "/runs/test", "");

  // --- request construction: the exact x402 payment requests built -------
  assert.equal(calls.length, 3);
  for (let i = 0; i < 2; i++) {
    assert.equal(calls[i].card, "av_wallet_test");
    assert.equal(calls[i].url, GATEWAY);
    assert.equal(calls[i].method, "POST");
    assert.deepEqual(calls[i].body, { query: QUERIES[i], type: "latest" });
    assert.equal(calls[i].maxAmount, PER_CALL_MAX);
    assert.equal(calls[i].token, "USDC");
    assert.equal(calls[i].idempotencyKey, `asr-${DAY}-q${i + 1}`);
    assert.equal(calls[i].wait?.timeoutMs, 16 * 60_000);
  }
  assert.equal(calls[2].idempotencyKey, `asr-${DAY}-over`);
  assert.deepEqual(calls[2].body, { query: "celo", type: "latest" });

  // --- settlement verification: evidence records both settlements --------
  const payments = evidence.payments as Record<string, unknown>[];
  assert.equal(payments.length, 2);
  assert.equal(payments[0].outcome, "paid");
  assert.equal(payments[0].txHash, "0x" + "ab".repeat(32));
  assert.equal(payments[0].amount, "0.005");
  assert.equal(payments[1].query, QUERIES[1]);

  // --- budget-bite: refusal recorded, job still completes ----------------
  const demo = evidence.budgetDemo as { result: { refused: boolean; code: string } };
  assert.equal(demo.result.refused, true);
  assert.equal(demo.result.code, "insufficient_balance");

  // --- deliverables -------------------------------------------------------
  const brief = files.get(briefPath)!;
  assert.ok(brief.includes("@builder1: Shipping a new x402 agent demo"));
  assert.ok(brief.includes("av_wallet_test"));
  assert.ok(brief.includes("ERC-8004 agent #10186"));
  const savedEvidence = JSON.parse(files.get(join("/runs/test", "evidence-payments.json"))!);
  assert.equal(savedEvidence.payments.length, 2);
  assert.equal(files.get(join("/runs/test", "call1.json")), JSON.stringify(POSTS_BODY));
  assert.equal(saved.length, 1);
  assert.ok("agentVaultJobRun" in saved[0]);
});

test("duplicate guard: idempotency keys are deterministic per day+query; replays are accepted, never re-paid", async () => {
  assert.equal(idempotencyKey(DAY, 1), idempotencyKey(DAY, 1));
  assert.equal(idempotencyKey(DAY, 1), `asr-${DAY}-q1`);
  assert.equal(idempotencyKey(DAY, 2), `asr-${DAY}-q2`);
  assert.notEqual(idempotencyKey(DAY, 1), idempotencyKey(DAY, 2));
  assert.equal(budgetDemoKey(DAY), `asr-${DAY}-over`);
  // After an approval expiry the attempt suffix produces fresh keys.
  assert.equal(idempotencyKey(DAY, 1, "-r2"), `asr-${DAY}-q1-r2`);
  assert.equal(dayStamp(FIXED_NOW), DAY);

  // A re-run whose payments come back as replays still completes and the
  // evidence marks them as replays (the SDK answered from the first call).
  const { deps } = makeDeps((opts, i) => {
    if (i < 2) return paidPayment(opts.idempotencyKey!, POSTS_BODY, { replay: true, body: undefined });
    throw Object.assign(new Error("already refused"), { code: "insufficient_balance" });
  });
  const { evidence } = await runPaidJob(deps as never, "/runs/replay", "");
  const payments = evidence.payments as Record<string, unknown>[];
  assert.equal(payments[0].replay, true);
  assert.equal(payments[1].replay, true);
});

test("pending payment stops the job with the operator-approval error, evidence written first", async () => {
  const { deps, files } = makeDeps((opts) => ({
    ok: true,
    outcome: "pending",
    idempotencyKey: opts.idempotencyKey!,
    approvalId: "appr_123",
  }));
  await assert.rejects(
    () => runPaidJob(deps as never, "/runs/pending", ""),
    /still pending after the wait window \(approvalId appr_123\)/,
  );
  const written = files.get(join("/runs/pending", "evidence-payments.json"));
  assert.ok(written, "evidence file must be written before the stop");
  assert.equal((JSON.parse(written!) as { payments: unknown[] }).payments.length, 1);
});

test("unpaid outcome is a settlement failure, not a success", async () => {
  const { deps } = makeDeps((opts) => ({
    ok: true,
    outcome: "unpaid",
    idempotencyKey: opts.idempotencyKey!,
    message: "route asked no payment",
  }));
  await assert.rejects(
    () => runPaidJob(deps as never, "/runs/unpaid", ""),
    /payment 1 was not paid \(outcome unpaid: route asked no payment\)/,
  );
});

test("a thrown payment error on a paid call propagates (failed settlement handling)", async () => {
  const boom = Object.assign(new Error("payment_rejected by facilitator"), {
    code: "payment_rejected",
  });
  const { deps } = makeDeps(() => {
    throw boom;
  });
  await assert.rejects(() => runPaidJob(deps as never, "/runs/boom", ""), /payment_rejected/);
});

test("no agent wallet in the catalog stops before any payment, repeating walletNote verbatim", async () => {
  const { deps, calls } = makeDeps(() => {
    throw new Error("payRequest must not be called");
  });
  deps.listTokens = async () =>
    makeCatalog({ wallets: undefined, walletNote: "Set up a wallet under Vault -> Wallet first." }) as never;
  await assert.rejects(
    () => runPaidJob(deps as never, "/runs/nowallet", ""),
    /no Agent Vault agent wallet[\s\S]*walletNote \(repeat to the operator as-is\): Set up a wallet under Vault -> Wallet first\./,
  );
  assert.equal(calls.length, 0);
});

test("a wallet without USDC stops before any payment", async () => {
  const { deps, calls } = makeDeps(() => {
    throw new Error("payRequest must not be called");
  });
  deps.listTokens = async () =>
    makeCatalog({
      wallets: [{ card: "av_wallet_test", name: "w", network: "celo", tokens: ["USDT"] }],
    }) as never;
  await assert.rejects(
    () => runPaidJob(deps as never, "/runs/nousdc", ""),
    /does not list USDC \(tokens: USDT\)/,
  );
  assert.equal(calls.length, 0);
});

test("budget arithmetic: two capped calls fit the funding, a third cannot", () => {
  const perCall = Number(PER_CALL_MAX);
  const funding = Number(WALLET_FUNDING_USDC);
  assert.ok(QUERIES.length * perCall <= funding, "the paid calls fit the funded budget");
  assert.ok((QUERIES.length + 1) * perCall > funding, "one more call exceeds it — the bite is by construction");
  // Amount sanity: the cap is a positive decimal with at most 6 places,
  // the shape the SDK requires for maxAmount.
  assert.match(PER_CALL_MAX, /^\d+\.\d{1,6}$/);
  assert.ok(perCall > 0);
});

test("extractPosts: shapes, author prefixes, length filter, limit", () => {
  assert.deepEqual(extractPosts(POSTS_BODY), [
    "@builder1: Shipping a new x402 agent demo on Celo today, check it out",
    "@agentfan: Agent wallets with hard budgets are the way forward for sure",
  ]);
  assert.deepEqual(extractPosts(null), []);
  assert.deepEqual(extractPosts("a plain string is not a post"), []);
  assert.deepEqual(extractPosts({ text: "no author but long enough to count as a post" }), [
    "no author but long enough to count as a post",
  ]);
  // full_text fallback + screen_name fallback
  assert.deepEqual(
    extractPosts([{ full_text: "fallback field with plenty of characters in it", screen_name: "scr" }]),
    ["@scr: fallback field with plenty of characters in it"],
  );
  const many = Array.from({ length: 10 }, (_, i) => ({
    text: `post number ${i} with enough characters to pass the filter`,
  }));
  assert.equal(extractPosts(many).length, 6);
  assert.equal(extractPosts(many, 3).length, 3);
  // Non-JSON gateway body (parsed as null by the caller) yields no posts.
  assert.deepEqual(extractPosts(JSON.parse("null")), []);
});

test("paymentEvidence: optional fields become null, replay defaults to false", () => {
  const minimal = paymentEvidence({ ok: true, outcome: "unpaid", idempotencyKey: "k" } as never);
  assert.deepEqual(minimal, {
    outcome: "unpaid",
    txHash: null,
    amount: null,
    token: null,
    network: null,
    httpStatus: null,
    paymentId: null,
    idempotencyKey: "k",
    replay: false,
    approvalId: null,
  });
});
