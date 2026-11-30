// av_catalog.ts — print a SAFE summary of the Agent Vault token catalog:
// user id, agent-wallet handle + tokens, login labels + websites, card
// brands + last4. Never prints a token value, a password, or the API key.
// Also records the wallet handle into state.json for the other scripts.
import { listTokens } from "@agentvault/playwright";
import { requireAvKey, avMain } from "./agentvault.js";
import { saveState } from "./lib.js";

async function main() {
  requireAvKey();
  const catalog = await listTokens();
  const summary = {
    userId: catalog.userId,
    connection: catalog.connection ?? null,
    wallets: (catalog.wallets ?? []).map((w) => ({
      handle: w.card,
      name: w.name,
      network: w.network,
      tokens: w.tokens,
      ungoverned: w.ungoverned ?? false,
    })),
    walletNote: catalog.walletNote ?? null,
    capabilities: catalog.capabilities ?? null,
    logins: (catalog.logins ?? []).map((l) => ({
      label: l.label,
      website: l.website ?? null,
      hasTotp: l.hasTotp ?? false,
      hasEmail: l.hasEmail ?? false,
    })),
    cards: (catalog.cards ?? []).map((c) => ({
      brand: c.brand,
      last4: c.last4,
      testCard: c.testCard ?? false,
    })),
    identityCount: (catalog.identity ?? []).length,
    addressCount: (catalog.addresses ?? []).length,
  };
  console.log(JSON.stringify(summary, null, 2));
  const wallet = summary.wallets[0];
  saveState({
    agentVault: {
      userId: summary.userId,
      walletHandle: wallet?.handle ?? null,
      walletTokens: wallet?.tokens ?? [],
      catalogCheckedAt: new Date().toISOString(),
    },
  });
  if (!wallet) {
    console.error(
      "\nNOTE: no agent wallet in the catalog." +
        (summary.walletNote ? `\nwalletNote (repeat to the operator as-is): ${summary.walletNote}` : "") +
        "\nThe operator sets it up at app.agentvault.io -> Vault -> Wallet -> Set up wallet.",
    );
  }
}

avMain(main);
