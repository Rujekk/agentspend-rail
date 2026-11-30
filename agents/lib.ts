// Shared helpers for AgentSpend Rail scripts.
// Keys are loaded from FILES in KEYS_DIR (cast wallet format). Nothing here
// ever prints a private key; scripts print addresses and tx hashes only.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  formatEther,
  encodeFunctionData,
  concat,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { createClient, CELO, signerFromPrivateKey, type Wallet } from "@altananetwork/sdk";
import { toDataSuffix } from "@celo/attribution-tags";

export const RPC = process.env.CELO_RPC_URL ?? "https://forno.celo.org";
export const KEYS_DIR =
  process.env.KEYS_DIR ?? "/home/hatch/workspace/agents-open-for-business-keys";
export const STATE_PATH = new URL("./state.json", import.meta.url).pathname;

export const CELO_TOKEN: Address = "0x471EcE3750Da237f93B8E339c536989b8978a438";
export const USDC: Address = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C";
export const USDT: Address = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";
export const ERC8004_REGISTRY: Address = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
export const UNISWAP_ROUTER: Address = "0x5615CDAb10dc425a742d643d949a7F474C01abc4";
export const UNISWAP_QUOTER: Address = "0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8";

// Our ERC-8021 codes: our own app code + the repo-derived celo_ code
// (codeFromRepo("rujekk/agentspend-rail")). If Loops House registration
// assigns a different celo_ code, add it to this list — suffixes are multi-code.
export const APP_CODES = ["agentspend_rail", "celo_51ff2ced5a72", "celo_2033b0b19346"] as const;
export const dataSuffix: Hex = toDataSuffix([...APP_CODES]);

export const ERC20_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

function keyFromFile(name: string): Hex {
  const text = readFileSync(join(KEYS_DIR, name), "utf8");
  const m = text.match(/Private key:\s*(0x[0-9a-fA-F]{64})/);
  if (!m) throw new Error(`no private key found in ${name}`);
  return m[1] as Hex;
}

export function adminKey(): Hex {
  return keyFromFile("admin.txt");
}
export function sessionKey(): Hex {
  return keyFromFile("session.txt");
}
export function adminAddress(): Address {
  return privateKeyToAccount(adminKey()).address;
}
export function sessionAddress(): Address {
  return privateKeyToAccount(sessionKey()).address;
}

export const publicClient = createPublicClient({ chain: celo, transport: http(RPC) });

export function adminWalletClient() {
  return createWalletClient({
    account: privateKeyToAccount(adminKey()),
    chain: celo,
    transport: http(RPC),
  });
}
export function sessionWalletClient() {
  return createWalletClient({
    account: privateKeyToAccount(sessionKey()),
    chain: celo,
    transport: http(RPC),
  });
}

/** Send an EOA transaction with our ERC-8021 attribution suffix appended. */
export async function taggedSend(
  client: ReturnType<typeof createWalletClient>,
  tx: { to: Address; value?: bigint; data?: Hex },
): Promise<Hex> {
  const data = tx.data ? concat([tx.data, dataSuffix]) : dataSuffix;
  const hash = await client.sendTransaction({
    to: tx.to,
    value: tx.value ?? 0n,
    data,
    chain: celo,
    account: client.account!,
  } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`tx ${hash} reverted`);
  return hash;
}

export function makeAltanaClient() {
  return createClient({
    chains: [CELO],
    appCode: [...APP_CODES],
    agentIdentity: false, // we register explicitly with our own record
  });
}

export async function getWallet(): Promise<Wallet> {
  const client = makeAltanaClient();
  const signer = signerFromPrivateKey(adminKey());
  return client.createWallet({ signer });
}

export type State = Record<string, unknown>;
export function loadState(): State {
  if (!existsSync(STATE_PATH)) return {};
  return JSON.parse(readFileSync(STATE_PATH, "utf8")) as State;
}
export function saveState(patch: State): State {
  const next = { ...loadState(), ...patch };
  writeFileSync(STATE_PATH, JSON.stringify(next, null, 2));
  return next;
}

export async function erc20Balance(token: Address, who: Address): Promise<bigint> {
  return publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [who],
  });
}

export function fmtCelo(wei: bigint): string {
  return `${formatEther(wei)} CELO`;
}
export function fmtUsdc(units: bigint): string {
  return `${(Number(units) / 1e6).toFixed(6)} USDC`;
}
export { parseEther };
