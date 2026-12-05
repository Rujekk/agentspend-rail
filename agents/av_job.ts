// av_job.ts — the paid job, Agent Vault edition (thin shell over job_core.ts).
//
// Job (ordered by the operator, elsanani): "What are builders shipping in
// the Celo agent economy right now?" — two paid X-search calls on the
// usebuy.ai gateway, paid over x402 **from the Agent Vault agent wallet**
// (Self holds the key; the agent never signs a payment). Then one further
// call that our budget cannot cover, as a live enforcement demo: the wallet
// holds only what is left after the two paid calls, so it must refuse.
//
// Budget, enforced in job_core.ts before any call is made:
//   - at most 2 paid calls, maxAmount "0.005" USDC each,
//   - wallet funded with exactly 0.011 USDC (see av_fund.ts),
//   - token pinned to USDC.
// Idempotency keys are deterministic per day+query, so re-running this
// script after an interruption can never pay twice — it replays the answer.
import { writeFileSync, mkdirSync } from "node:fs";
import { listTokens, payRequest } from "@agentvault/playwright";
import { requireAvKey, avMain } from "./agentvault.js";
import { saveState } from "./lib.js";
import { runPaidJob } from "./job_core.js";

// If a payment's owner-approval expires unpaid, the SDK requires a NEW
// idempotency key to ask again (code approval_expired). Re-runs after such
// an expiry pass AV_ATTEMPT=<n> to suffix fresh keys; the default run keeps
// the plain deterministic keys. Safe: an expired/unpaid key never paid.
const ATTEMPT = process.env.AV_ATTEMPT ? `-r${process.env.AV_ATTEMPT}` : "";

async function main() {
  requireAvKey();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = new URL(`./job-runs/${stamp}-av/`, import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  await runPaidJob(
    {
      listTokens,
      payRequest,
      writeFile: (path, content) => writeFileSync(path, content),
      saveState: (patch) => {
        saveState(patch);
      },
    },
    dir,
    ATTEMPT,
  );
}

avMain(main);
