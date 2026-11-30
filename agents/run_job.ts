// ⚠️ DEPRECATED (2026-11-30 pivot) — this is the ALTANA edition of the
// job; it never ran (the session grant it needs was blocked by Altana's
// KeyStore fee). The live edition is agents/av_job.ts (Agent Vault).
// Kept for history only.
//
// run_job.ts — the agent does its job, inside the session's mandate.
// Job (ordered by the operator, elsanani): "What are builders shipping in the
// Celo agent economy right now?" — two paid X-search calls via the usebuy.ai
// gateway over x402, paid from the Altana wallet by the SESSION key only.
// Then three enforcement demos, all expected outcomes logged:
//   A. a within-cap execute transfer (must succeed),
//   B. an over-cap execute transfer (must fail — onchain spend cap),
//   C. an x402 call past the daily cap (must be refused before signing),
//   D. an execute to a non-allowlisted token (must fail — call allowlist).
// Everything is written to agents/job-runs/<timestamp>/ (raw data + brief.md).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, type Address } from "viem";
import {
  signerFromPrivateKey,
  deserializeSession,
  fetchWithX402,
  type Session,
} from "@altananetwork/sdk";
import {
  makeAltanaClient,
  sessionKey,
  adminAddress,
  KEYS_DIR,
  USDC,
  USDT,
  ERC20_ABI,
  saveState,
} from "./lib.js";

const GATEWAY = "https://gateway.usebuy.ai/v1/social/x/posts/search";
const PAYOUT_WALLET: Address = "0x9be63B7D664261A4D8c8aDa8442d76794be5659e";
const QUERIES = ["Celo agent hackathon", "x402 agent payments"];

function loadSession(): Session {
  const stored = JSON.parse(readFileSync(join(KEYS_DIR, "session.json"), "utf8"));
  return deserializeSession(stored, signerFromPrivateKey(sessionKey()));
}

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

const replacer = (_k: string, v: unknown) =>
  typeof v === "bigint" ? v.toString() : v;

async function main() {
  const client = makeAltanaClient();
  const session = loadSession();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = new URL(`./job-runs/${stamp}/`, import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  const log: Record<string, unknown> = { startedAt: new Date().toISOString(), steps: [] };
  const step = (name: string, detail: unknown) => {
    (log.steps as unknown[]).push({ name, detail });
    console.log("STEP", name, JSON.stringify(detail, replacer)?.slice(0, 300));
  };

  // --- The paid job: two x402 calls, session key only ---------------------
  const allPosts: string[] = [];
  for (let i = 0; i < QUERIES.length; i++) {
    const res = await client.fetchWithX402({
      session,
      url: GATEWAY,
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-8004-Agent-Id": "10186",
        },
        body: JSON.stringify({ query: QUERIES[i], type: "Latest" }),
      },
      chainId: 42220,
    } as never);
    const body = await res.text();
    writeFileSync(join(dir, `call${i + 1}.json`), body);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      /* keep raw */
    }
    const posts = extractPosts(parsed);
    allPosts.push(...posts.map((p) => `[${QUERIES[i]}] ${p}`));
    step(`x402 call ${i + 1} (${QUERIES[i]})`, { status: res.status, postsFound: posts.length });
    if (!res.ok) throw new Error(`gateway call ${i + 1} failed: HTTP ${res.status}`);
  }

  // --- Demo C: one more x402 call would cross the 0.011 daily cap --------
  try {
    const res = await fetchWithX402(session, GATEWAY, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "celo", type: "Latest" }),
    }, { chainId: 42220 });
    step("x402 over-cap attempt", { outcome: `NOT refused (HTTP ${res.status}) — investigate` });
  } catch (e) {
    step("x402 over-cap attempt", {
      outcome: "REFUSED before signing (spend cap)",
      error: e instanceof Error ? e.message.slice(0, 300) : String(e),
    });
  }

  // --- Demo A: within-cap execute (0.0005 USDC to the operator) -----------
  try {
    const r = await client.execute({
      session,
      calls: [
        {
          to: USDC,
          data: encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "transfer",
            args: [PAYOUT_WALLET, 500n],
          }),
        },
      ],
    } as never);
    step("execute within cap (0.0005 USDC -> operator)", JSON.parse(JSON.stringify(r, replacer)));
  } catch (e) {
    step("execute within cap", { outcome: "FAILED", error: e instanceof Error ? e.message.slice(0, 300) : String(e) });
  }

  // --- Demo B: over-cap execute (0.0115 USDC > 0.011/day cap) -------------
  try {
    const r = await client.execute({
      session,
      calls: [
        {
          to: USDC,
          data: encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "transfer",
            args: [PAYOUT_WALLET, 11500n],
          }),
        },
      ],
    } as never);
    step("execute over cap (0.0115 USDC)", { outcome: "NOT refused — investigate", result: JSON.parse(JSON.stringify(r, replacer)) });
  } catch (e) {
    step("execute over cap (0.0115 USDC)", {
      outcome: "FAILED as required (onchain spend cap)",
      error: e instanceof Error ? e.message.slice(0, 300) : String(e),
    });
  }

  // --- Demo D: non-allowlisted target (USD₮ transfer) ----------------------
  try {
    const r = await client.execute({
      session,
      calls: [
        {
          to: USDT,
          data: encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "transfer",
            args: [PAYOUT_WALLET, 100n],
          }),
        },
      ],
    } as never);
    step("execute non-allowlisted (USDT)", { outcome: "NOT refused — investigate", result: JSON.parse(JSON.stringify(r, replacer)) });
  } catch (e) {
    step("execute non-allowlisted (USDT)", {
      outcome: "FAILED as required (call allowlist)",
      error: e instanceof Error ? e.message.slice(0, 300) : String(e),
    });
  }

  // --- Deliverable: the research brief ------------------------------------
  const brief = [
    `# Research brief — Celo agent economy, ${new Date().toISOString().slice(0, 10)}`,
    ``,
    `Prepared for: elsanani (operator)`,
    `Prepared by: AgentSpend Rail (ERC-8004 agent #10186), session key on Altana wallet ${adminAddress()}`,
    `Data: ${QUERIES.length} paid x402 calls to the usebuy.ai gateway (X post search), 0.005 USDC each, inside a 0.011 USDC/day session cap.`,
    ``,
    `## What builders are posting`,
    ...(allPosts.length ? allPosts.map((p) => `- ${p.replace(/\s+/g, " ").slice(0, 280)}`) : ["- (gateway returned no post texts in the expected fields; raw responses are saved alongside this brief)"]),
    ``,
    `Raw responses: call1.json, call2.json in this folder. Full step log: run-log.json.`,
  ].join("\n");
  writeFileSync(join(dir, "brief.md"), brief);
  log.finishedAt = new Date().toISOString();
  log.briefPath = join(dir, "brief.md");
  writeFileSync(join(dir, "run-log.json"), JSON.stringify(log, replacer, 2));
  saveState({ lastJobRun: { dir, at: log.finishedAt } });
  console.log("JOB DONE. Brief:", join(dir, "brief.md"));
}

main().catch((e) => {
  console.error("JOB FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
