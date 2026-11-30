// av_signup.ts — the sign-in leg, via Agent Vault's agent-signup flow.
//
// The agent asks the vault to open a login for dailymotion.com with the
// operator's signup email. The VAULT generates the password; neither the
// operator nor this agent ever sees it — the agent only ever fills the
// mock tokens the SDK hands it, and Agent Vault's proxy substitutes the
// real values in the page. The operator approves the request once (his
// dashboard, or a standing pre-approval). Then the agent completes the
// Dailymotion signup form (registry recipe signup:dailymotion.com,
// verified 2026-09-30: email + password + date-of-birth selects, no email
// code, no CAPTCHA) and finally signs in FRESH with the created login to
// prove the credential works end to end.
//
// Required env (in the keys-dir agentvault.env — never invented here):
//   SIGNUP_EMAIL  the email the new account is created under
//   SIGNUP_DOB    the account holder's date of birth, YYYY-MM-DD (18+)
//
// The browser is Agent Vault's own SDK browser (chromium.launch() from
// @agentvault/playwright): a selector-based page API running inside the
// vault proxy, not a local Playwright page.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  chromium,
  listTokens,
  createLogin,
  awaitSignupApproval,
  getSignupRequest,
  tokensForUrl,
  type SdkPage,
  type TokenCatalogLogin,
} from "@agentvault/playwright";
import { requireAvKey, loadAvEnv, avMain } from "./agentvault.js";
import { saveState } from "./lib.js";

const SITE = "dailymotion.com";
const HOME = "https://www.dailymotion.com/";

function requireSignupEnv(): { email: string; dob: { y: number; m: number; d: number } } {
  loadAvEnv();
  const email = process.env.SIGNUP_EMAIL;
  const dobRaw = process.env.SIGNUP_DOB;
  if (!email || !dobRaw) {
    throw new Error(
      "⛔ STOP — SIGNUP_EMAIL and/or SIGNUP_DOB are not set.\n" +
        "The agent must never invent an identity. The operator adds two lines to the\n" +
        "keys-dir agentvault.env: SIGNUP_EMAIL=<email for the new account> and\n" +
        "SIGNUP_DOB=<YYYY-MM-DD> (the account holder's real date of birth, 18+).",
    );
  }
  const m = dobRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error("SIGNUP_DOB must be YYYY-MM-DD");
  const dob = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const age = (Date.now() - Date.UTC(dob.y, dob.m - 1, dob.d)) / (365.25 * 24 * 3600 * 1000);
  if (!(age >= 18)) throw new Error("SIGNUP_DOB must be an adult date of birth (18+)");
  return { email, dob };
}

async function visible(page: SdkPage, selector: string, timeout = 2000): Promise<boolean> {
  try {
    await page.locator(selector).first().waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
}

/** Click the first candidate selector that exists; return which one fired. */
async function clickFirst(page: SdkPage, candidates: string[]): Promise<string | null> {
  for (const sel of candidates) {
    try {
      if ((await page.locator(sel).count()) > 0) {
        await page.locator(sel).first().click({ timeout: 10_000 });
        return sel;
      }
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

async function dismissConsent(page: SdkPage) {
  // European egress can raise a Sourcepoint consent wall; the recorded
  // recipe dismisses it with "Continue without accepting". Best effort:
  // main frame first, then the usual consent iframes.
  const label = 'button:has-text("Continue without accepting")';
  if (await clickFirst(page, [label, 'text="Continue without accepting"'])) return;
  for (const frameSel of [
    'iframe[src*="sp_message"]',
    'iframe[title*="consent" i]',
    'iframe[id*="sp_message"]',
  ]) {
    try {
      await page.frameLocator(frameSel).locator(label).click({ timeout: 3000 });
      return;
    } catch {
      /* no consent wall in this frame */
    }
  }
}

async function fillDob(page: SdkPage, dob: { y: number; m: number; d: number }) {
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const values: Record<"month" | "day" | "year", string[]> = {
    month: [String(dob.m), String(dob.m).padStart(2, "0"), monthNames[dob.m - 1]],
    day: [String(dob.d), String(dob.d).padStart(2, "0")],
    year: [String(dob.y)],
  };
  const count = await page.locator("select").count();
  if (count < 3) throw new Error(`expected 3 date-of-birth selects, found ${count}`);
  const used = new Set<number>();
  for (const key of ["month", "day", "year"] as const) {
    let done = false;
    for (let i = 0; i < count && !done; i++) {
      if (used.has(i)) continue;
      for (const v of values[key]) {
        try {
          await page.locator("select").nth(i).selectOption(v);
          used.add(i);
          done = true;
          break;
        } catch {
          /* try the next value / select */
        }
      }
    }
    if (!done) throw new Error(`could not set the ${key} select on the signup form`);
  }
}

async function signedIn(page: SdkPage): Promise<boolean> {
  if (await visible(page, 'a[href*="/user/"], button[aria-label*="account" i]', 1500)) return true;
  const hasLogin = await visible(page, 'button:has-text("Log in"), a:has-text("Log in")', 1000);
  return !hasLogin && (await visible(page, 'img[alt*="avatar" i], [data-testid*="avatar" i]', 1000));
}

async function saveShot(page: SdkPage, path: string) {
  try {
    const shot = await page.screenshot({});
    writeFileSync(path, Buffer.from(shot));
  } catch {
    /* evidence is best effort */
  }
}

async function saveObservation(page: SdkPage, path: string) {
  try {
    writeFileSync(path, JSON.stringify(await page.observe(), null, 2));
  } catch {
    /* evidence is best effort */
  }
}

async function emailPasswordFlow(
  page: SdkPage,
  login: TokenCatalogLogin,
  dir: string,
  phase: string,
) {
  await page.goto(HOME);
  await dismissConsent(page);
  if (await signedIn(page)) return;
  const entry = await clickFirst(page, [
    'button:has-text("Sign up")',
    'a:has-text("Sign up")',
    'button:has-text("Log in")',
    'a:has-text("Log in")',
  ]);
  if (!entry) {
    await saveObservation(page, join(dir, `${phase}-observe.json`));
    throw new Error(`no sign-up/log-in entry point found on ${HOME} (see ${phase}-observe.json)`);
  }
  await clickFirst(page, [
    'button:has-text("Continue with email")',
    'text="Continue with email"',
  ]);
  await page.locator("#username").first().waitFor({ state: "visible", timeout: 15_000 });
  await page.fill("#username", login.tokens.email!);
  await page.fill('input[type="password"]', login.tokens.password!);
  const submit = await clickFirst(page, [
    'button:has-text("Sign up")',
    'button:has-text("Create")',
    'button:has-text("Log in")',
    'button:has-text("Sign in")',
    'button:has-text("Continue")',
    'button[type="submit"]',
  ]);
  if (!submit) {
    await saveObservation(page, join(dir, `${phase}-observe.json`));
    throw new Error(`no submit button found in the ${phase} form (see ${phase}-observe.json)`);
  }
}

async function main() {
  requireAvKey();
  const { email, dob } = requireSignupEnv();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = new URL(`./job-runs/${stamp}-av/`, import.meta.url).pathname;
  mkdirSync(dir, { recursive: true });
  const evidence: Record<string, unknown> = { site: SITE, startedAt: new Date().toISOString() };

  // 1. Open (or reuse) the vault login for the site.
  const catalog = await listTokens();
  let login: TokenCatalogLogin | undefined = (catalog.logins ?? []).find(
    (l) => l.website === SITE || l.label === "dailymotion",
  );
  if (!login) {
    const req = await createLogin({ website: SITE, email });
    evidence.signupRequestId = req.requestId;
    console.log(`signup requested (id ${req.requestId}) — waiting for the operator's approval…`);
    try {
      const approved = await awaitSignupApproval({ requestId: req.requestId });
      login = approved.login;
      evidence.signupApproved = true;
    } catch (e) {
      const state = await getSignupRequest({ requestId: req.requestId }).catch(() => null);
      if (state && state.status !== "approved") {
        writeFileSync(join(dir, "evidence-signup.json"), JSON.stringify(evidence, null, 2));
        throw new Error(
          `⛔ STOP — signup request ${req.requestId} is "${state.status}", not approved.\n` +
            `The operator approves it at https://app.agentvault.io -> Vault -> Logins ` +
            `(or pre-approves ${SITE}), then re-run this script — the approved login is reused.`,
        );
      }
      throw e;
    }
  }
  evidence.loginLabel = login.label;
  console.log(`vault login ready: ${login.label} (agent sees mock tokens only)`);

  const browser = await chromium.launch();
  try {
    // 2. Signup: email + vault password, then the date-of-birth selects.
    const page = await browser.newPage();
    await emailPasswordFlow(page, login, dir, "signup");
    if (!(await signedIn(page))) {
      // DOB step (three native selects), per the verified recipe. A
      // "verify your email" notice may also appear; the recipe records it
      // is not required to be signed in, and we never touch the inbox.
      await page.locator("select").first().waitFor({ state: "visible", timeout: 15_000 });
      await fillDob(page, dob);
      const confirm = await clickFirst(page, [
        'button:has-text("Sign up")',
        'button:has-text("Create")',
        'button:has-text("Confirm")',
        'button:has-text("Continue")',
        'button[type="submit"]',
      ]);
      if (!confirm) {
        await saveObservation(page, join(dir, "dob-observe.json"));
        throw new Error("no confirm button found on the date-of-birth step (see dob-observe.json)");
      }
      await page.waitForLoadState("domcontentloaded").catch(() => {});
    }
    evidence.signedInAfterSignup = await signedIn(page);
    await saveShot(page, join(dir, "signup-result.png"));
    console.log("signed in after signup:", evidence.signedInAfterSignup);

    // 3. Fresh sign-in with the created login, in a clean context.
    const tokens = await tokensForUrl(HOME);
    const fresh = tokens.logins.find((l) => l.label === login!.label) ?? tokens.logins[0];
    if (!fresh) throw new Error("tokensForUrl returned no login for dailymotion.com");
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await emailPasswordFlow(page2, fresh, dir, "signin");
    await page2.waitForLoadState("domcontentloaded").catch(() => {});
    evidence.freshSignInVerified = await signedIn(page2);
    await saveShot(page2, join(dir, "fresh-signin.png"));
    console.log("fresh sign-in verified:", evidence.freshSignInVerified);

    const outcome = await browser.outcome().catch(() => null);
    evidence.sessionOutcome = outcome
      ? {
          confirmationDetected: outcome.confirmationDetected,
          deniedCount: outcome.deniedCount,
          filledFieldKinds: outcome.filledFieldKinds,
          credentialWrites: outcome.credentialWrites,
        }
      : null;
  } finally {
    await browser.close().catch(() => {});
  }

  evidence.finishedAt = new Date().toISOString();
  writeFileSync(join(dir, "evidence-signup.json"), JSON.stringify(evidence, null, 2));
  saveState({ agentVaultSignup: { dir, loginLabel: evidence.loginLabel, at: evidence.finishedAt } });
  if (!evidence.freshSignInVerified) {
    throw new Error(
      "signup flow finished but the fresh sign-in could not be verified — see screenshots in " + dir,
    );
  }
  console.log("SIGN-IN LEG DONE. Evidence:", join(dir, "evidence-signup.json"));
}

avMain(main);
