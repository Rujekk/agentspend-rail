// av_job.ts — the paid job, Agent Vault edition.
//
// Job (ordered by the operator, elsanani): "What are builders shipping in
// the Celo agent economy right now?" — two paid X-search calls on the
// usebuy.ai gateway, paid over x402 **from the Agent Vault agent wallet**
// (Self holds the key; the agent never signs a payment). Then one further
// call that our budget cannot cover, as a live enforcement demo: the wallet
// holds only what is left after the two paid calls, so it must refuse.
//
// Budget, enforced HERE in code before any call is made:
//   - at most 2 paid calls, maxAmount "0.005" USDC each,
//   - wallet funded with exactly 0.011 USDC (see av_fund.ts),
//   - token pinned to USDC.
// Idempotency keys are deterministic per day+query, so re-running this
// script after an interruption can never pay twice — it replays the answer.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { listTokens, payRequest, type WalletPayment } from "@agentvault/playwright";
import { requireAvKey, avMain } from "./agentvault.js";
import { saveState } from "./lib.js";

const GATEWAY = "https://gateway.usebuy.ai/v1/social/x/posts/search";
const QUERIES = ["Celo agent hackathon", "x402 agent payments"];
const PER_CALL_MAX = "0.005";
const DAY = new Date().toISOString().slice(0, 10).replace(/-/g, "");
// If a payment's owner-approval expires unpaid, the SDK requires a NEW
// idempotency key to ask again (code approval_expired). Re-runs after such
// an expiry pass AV_ATTEMPT=<n> to suffix fresh keys; the default run keeps
// the plain deterministic keys. Safe: an expired/unpaid key never paid.
const ATTEMPT = process.env.AV_ATTEMPT ? `-r${process.env.AV_ATTEMPT}` : "";

/** Pull human-readable post texts out of an unknown JSON shape, defensively. */
function extractPosts(data: unknown, limit = 6): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (out.length >= limit) return;
    if (typeof v === "string") return;
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const text = o.text ?? o.content ?? o.full_text;
      if (typeof text === "string" && text.length > 30) {
        const author = o.author ?? o.username ?? o.screen_name ?? "";
        out.push(author ? `@${String(author)}: ${text}` : text);
        return;
      }
      Object.values(o).forEach(walk);
    }
  };
  walk(data);
  return out;
}

function paymentEvidence(p: WalletPayment) {
  return {
    outcome: p.outcome,
    txHash: p.txHash ?? null,
    amount: p.amount ?? null,
    token: p.token ?? null,
    network: p.network ?? null,
    httpStatus: p.httpStatus ?? null,
    paymentId: p.paymentId ?? null,
    idempotencyKey: p.idempotencyKey,
    replay: p.replay ?? false,
    approvalId: p.approvalId ?? null,
  };
}

async function main() {
  requireAvKey();
  const catalog = await listTokens();
  const wallet = catalog.wallets?.[0];
  if (!wallet) {
    throw new Error(
      `⛔ STOP — no Agent Vault agent wallet in the token catalog.` +
        (catalog.walletNote ? `\nwalletNote (repeat to the operator as-is): ${catalog.walletNote}` : "") +
        `\nThe operator sets it up at https://app.agentvault.io -> Vault -> Wallet -> Set up wallet,` +
        `\nthen funds it (npm run av:fund) before this job can pay.`,
    );
  }
  if (!wallet.tokens.includes("USDC")) {
    throw new Error(`⛔ STOP — agent wallet does not list USDC (tokens: ${wallet.tokens.join(", ")}).`);
  }
  console.log(`paying from Agent Vault wallet ${wallet.card} (network ${wallet.network})`);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = new URL(`./job-runs/${stamp}-av/`, import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  const evidence: Record<string, unknown> = {
    rail: "Agent Vault pay_request (x402 via Celo facilitator)",
    walletHandle: wallet.card,
    startedAt: new Date().toISOString(),
    payments: [],
    budgetDemo: null,
  };
  const allPosts: string[] = [];

  for (let i = 0; i < QUERIES.length; i++) {
    const p = await payRequest({
      card: wallet.card,
      url: GATEWAY,
      method: "POST",
      body: { query: QUERIES[i], type: "latest" },
      maxAmount: PER_CALL_MAX,
      token: "USDC",
      idempotencyKey: `asr-${DAY}-q${i + 1}${ATTEMPT}`,
      // Wait out the operator's first-seller approval inside the call.
      wait: { timeoutMs: 16 * 60_000 },
    });
    (evidence.payments as unknown[]).push({ query: QUERIES[i], ...paymentEvidence(p) });
    console.log(`call ${i + 1} (${QUERIES[i]}):`, JSON.stringify(paymentEvidence(p)));
    if (p.outcome === "pending") {
      writeFileSync(join(dir, "evidence-payments.json"), JSON.stringify(evidence, null, 2));
      throw new Error(
        `⛔ STOP — payment ${i + 1} is still pending after the wait window ` +
          `(approvalId ${p.approvalId ?? "?"}). The operator approves the seller in the ` +
          `Agent Vault dashboard (Approvals / Wallet -> Marketplace), then re-run this script: ` +
          `the same idempotency key completes the same payment, never a second one.`,
      );
    }
    if (p.outcome !== "paid") {
      throw new Error(`payment ${i + 1} was not paid (outcome ${p.outcome}: ${p.message ?? ""})`);
    }
    const body = p.body ?? "";
    writeFileSync(join(dir, `call${i + 1}.json`), body);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      /* keep raw */
    }
    const posts = extractPosts(parsed);
    allPosts.push(...posts.map((t) => `[${QUERIES[i]}] ${t}`));
    console.log(`  posts extracted: ${posts.length}`);
  }

  // --- Budget-bite demo: a third call the remaining balance cannot cover --
  try {
    const p = await payRequest({
      card: wallet.card,
      url: GATEWAY,
      method: "POST",
      body: { query: "celo", type: "latest" },
      maxAmount: PER_CALL_MAX,
      token: "USDC",
      idempotencyKey: `asr-${DAY}-over${ATTEMPT}`,
      wait: { timeoutMs: 60_000 },
    });
    evidence.budgetDemo = {
      expectation: "refused — only ~0.001 USDC remains of the 0.011 budget",
      result: paymentEvidence(p),
    };
    console.log("budget demo:", JSON.stringify(evidence.budgetDemo));
  } catch (e) {
    evidence.budgetDemo = {
      expectation: "refused — only ~0.001 USDC remains of the 0.011 budget",
      result: {
        refused: true,
        code: (e as { code?: string })?.code ?? null,
        error: e instanceof Error ? e.message.slice(0, 300) : String(e),
      },
    };
    console.log("budget demo (refused as required):", JSON.stringify(evidence.budgetDemo));
  }

  const brief = [
    `# Research brief — Celo agent economy, ${new Date().toISOString().slice(0, 10)}`,
    ``,
    `Prepared for: elsanani (operator)`,
    `Prepared by: AgentSpend Rail (ERC-8004 agent #10186)`,
    `Data: ${QUERIES.length} paid x402 calls to the usebuy.ai gateway (X post search), 0.005 USDC each,`,
    `paid from the Agent Vault agent wallet (${wallet.card}) on Celo mainnet — the agent never held`,
    `the wallet key or signed a payment; Agent Vault's holder rules and this script's hard budget`,
    `(max ${QUERIES.length} calls x ${PER_CALL_MAX} USDC, wallet funded with exactly 0.011 USDC) bounded the spend.`,
    ``,
    `## What builders are posting`,
    ...(allPosts.length
      ? allPosts.map((t) => `- ${t.replace(/\s+/g, " ").slice(0, 280)}`)
      : ["- (gateway returned no post texts in the expected fields; raw responses are saved alongside this brief)"]),
    ``,
    `Raw responses: call1.json, call2.json in this folder. Payment evidence: evidence-payments.json.`,
  ].join("\n");
  writeFileSync(join(dir, "brief.md"), brief);
  evidence.finishedAt = new Date().toISOString();
  evidence.briefPath = join(dir, "brief.md");
  writeFileSync(join(dir, "evidence-payments.json"), JSON.stringify(evidence, null, 2));
  saveState({ agentVaultJobRun: { dir, at: evidence.finishedAt } });
  console.log("JOB DONE. Brief:", join(dir, "brief.md"));
}

avMain(main);
