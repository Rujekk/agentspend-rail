# contracts/ — intentionally empty

AgentSpend Rail deploys no custom contract, deliberately:

- The wallet, session keys, spend caps, allowlists, and revocation are provided
  by the **Altana account contract** (EIP-7702) and Celo's **KeyStore** — the
  exact primitives the Altana track is about. Re-implementing them would be a
  worse, unaudited copy.
- Settlement is **x402** (EIP-3009 / Permit2 authorizations settled by Celo's
  facilitator). No escrow or ledger contract is needed for the payment to be
  real, capped, and attributable.
- Identity is the canonical **ERC-8004** registry.

The interesting logic lives in `agents/` (the job runner and the enforcement
demos), not in a token or ledger contract.
