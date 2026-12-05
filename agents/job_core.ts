// job_core.ts — the paid job's core logic, with every side effect injected.
//
// av_job.ts is a thin shell over this module: it checks the Agent Vault key,
// creates the run directory, and passes the real SDK functions, the real
// filesystem and the real state store. The test suite (tests/) passes stubs
// instead, so the whole payment flow — request construction, settlement
// verification, budget-bite handling, brief building — runs fully offline.
//
// The flow (see av_job.ts for the operator-facing description):
//   listTokens -> pick the agent wallet -> per query: payRequest (x402)
//   -> verify outcome "paid" -> extract posts -> one deliberately
//   unaffordable call (budget-bite demo) -> brief.md + evidence file.
import { join } from "node:path";
import type { TokenCatalog, WalletPayment } from "@agentvault/playwright";

export const GATEWAY = "https://gateway.usebuy.ai/v1/social/x/posts/search";
export const QUERIES = ["Celo agent hackathon", "x402 agent payments"];
export const PER_CALL_MAX = "0.005";
/** The wallet is funded with exactly this much (see av_fund.ts). */
export const WALLET_FUNDING_USDC = "0.011";

/** Deterministic per-day stamp, e.g. 20261130. */
export function dayStamp(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * Deterministic idempotency keys: re-running the job on the same day with
 * the same key can never pay twice — the SDK replays the first answer.
 * If a payment's owner-approval expires unpaid, the SDK requires a NEW key
 * to ask again (code approval_expired); re-runs then pass an attempt suffix
 * (AV_ATTEMPT=<n> in av_job.ts). Safe: an expired/unpaid key never paid.
 */
export function idempotencyKey(day: string, n: number, attempt = ""): string {
  return `asr-${day}-q${n}${attempt}`;
}
export function budgetDemoKey(day: string, attempt = ""): string {
  return `asr-${day}-over${attempt}`;
}

/** Pull human-readable post texts out of an unknown JSON shape, defensively. */
export function extractPosts(data: unknown, limit = 6): string[] {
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

/** The evidence record persisted for one payment (nulls for absent fields). */
export function paymentEvidence(p: WalletPayment) {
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

type PayRequestFn = typeof import("@agentvault/playwright").payRequest;

export interface PaidJobDeps {
  listTokens: () => Promise<TokenCatalog>;
  payRequest: PayRequestFn;
  writeFile: (path: string, content: string) => void;
  saveState: (patch: Record<string, unknown>) => void;
  log?: (msg: string) => void;
  now?: () => Date;
}

export interface PaidJobResult {
  evidence: Record<string, unknown>;
  briefPath: string;
}

/**
 * Run the paid job into `dir` (already created by the caller).
 * Throws on any payment that does not settle as "paid".
 */
export async function runPaidJob(
  deps: PaidJobDeps,
  dir: string,
  attempt = "",
): Promise<PaidJobResult> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const now = deps.now ?? (() => new Date());
  const day = dayStamp(now());

  const catalog = await deps.listTokens();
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
  log(`paying from Agent Vault wallet ${wallet.card} (network ${wallet.network})`);

  const evidence: Record<string, unknown> = {
    rail: "Agent Vault pay_request (x402 via Celo facilitator)",
    walletHandle: wallet.card,
    startedAt: now().toISOString(),
    payments: [],
    budgetDemo: null,
  };
  const allPosts: string[] = [];

  for (let i = 0; i < QUERIES.length; i++) {
    const p = await deps.payRequest({
      card: wallet.card,
      url: GATEWAY,
      method: "POST",
      body: { query: QUERIES[i], type: "latest" },
      maxAmount: PER_CALL_MAX,
      token: "USDC",
      idempotencyKey: idempotencyKey(day, i + 1, attempt),
      // Wait out the operator's first-seller approval inside the call.
      wait: { timeoutMs: 16 * 60_000 },
    });
    (evidence.payments as unknown[]).push({ query: QUERIES[i], ...paymentEvidence(p) });
    log(`call ${i + 1} (${QUERIES[i]}): ${JSON.stringify(paymentEvidence(p))}`);
    if (p.outcome === "pending") {
      deps.writeFile(join(dir, "evidence-payments.json"), JSON.stringify(evidence, null, 2));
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
    deps.writeFile(join(dir, `call${i + 1}.json`), body);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      /* keep raw */
    }
    const posts = extractPosts(parsed);
    allPosts.push(...posts.map((t) => `[${QUERIES[i]}] ${t}`));
    log(`  posts extracted: ${posts.length}`);
  }

  // --- Budget-bite demo: a third call the remaining balance cannot cover --
  try {
    const p = await deps.payRequest({
      card: wallet.card,
      url: GATEWAY,
      method: "POST",
      body: { query: "celo", type: "latest" },
      maxAmount: PER_CALL_MAX,
      token: "USDC",
      idempotencyKey: budgetDemoKey(day, attempt),
      wait: { timeoutMs: 60_000 },
    });
    evidence.budgetDemo = {
      expectation: "refused — only ~0.001 USDC remains of the 0.011 budget",
      result: paymentEvidence(p),
    };
    log(`budget demo: ${JSON.stringify(evidence.budgetDemo)}`);
  } catch (e) {
    evidence.budgetDemo = {
      expectation: "refused — only ~0.001 USDC remains of the 0.011 budget",
      result: {
        refused: true,
        code: (e as { code?: string })?.code ?? null,
        error: e instanceof Error ? e.message.slice(0, 300) : String(e),
      },
    };
    log(`budget demo (refused as required): ${JSON.stringify(evidence.budgetDemo)}`);
  }

  const brief = [
    `# Research brief — Celo agent economy, ${now().toISOString().slice(0, 10)}`,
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
  const briefPath = join(dir, "brief.md");
  deps.writeFile(briefPath, brief);
  evidence.finishedAt = now().toISOString();
  evidence.briefPath = briefPath;
  deps.writeFile(join(dir, "evidence-payments.json"), JSON.stringify(evidence, null, 2));
  deps.saveState({ agentVaultJobRun: { dir, at: evidence.finishedAt } });
  log(`JOB DONE. Brief: ${briefPath}`);
  return { evidence, briefPath };
}
