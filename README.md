# Stellar Modular Developer

> **Monetize any HTTP API with on-chain HTTP 402 (x402 v2) micropayments settled on Stellar Soroban — zero payment code required on your origin server.**

[![Stellar Soroban](https://img.shields.io/badge/Stellar-Soroban_v22-08B5E5?logo=stellar&logoColor=white)](https://stellar.org)
[![Testnet Contract](https://img.shields.io/badge/Testnet-Contract_Deployed-00F0FF)](https://stellar.expert/explorer/testnet/contract/CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND)
[![CI](https://github.com/quencymoriel1/Stellar-Modular-Developer/actions/workflows/ci.yml/badge.svg)](https://github.com/quencymoriel1/Stellar-Modular-Developer/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

---

## Overview

**Stellar Modular Developer** is an open-source API monetization suite built for **Stellar & Soroban**. An edge reverse proxy intercepts unauthenticated requests with standardized **HTTP 402 Payment Required** challenges, verifies on-chain **XLM** or **USDC** (SEP-41 SAC) settlements, and streams responses from your upstream origin.

- **Soroban Smart Contract**: Service registry, cryptographic nonce replay protection, protocol fee splitting, and quota-based subscription passes.
- **Edge Reverse Proxy**: Fastify gateway enforcing x402 v2 challenges with SSRF protections, bounded response streaming, rate limiting, and in-memory nonce caching.
- **Developer CLI (`smd`)**: Fund testnet accounts, register endpoints, run the proxy, and execute paid API calls.
- **MCP Server**: Model Context Protocol server (`stdio`) enabling AI agents (Claude Desktop, Cursor, Gemini) to discover and pay for endpoints autonomously.
- **Developer Portal**: React + Vite dashboard with an interactive x402 playground, endpoint registration form, tier manager, and live contract telemetry.

---

## Architecture & x402 Protocol Flow

```mermaid
sequenceDiagram
    autonumber
    actor C as Client / AI Agent
    participant P as Edge Proxy (/p/:serviceId)
    participant S as Soroban Contract
    participant O as Upstream Origin

    C->>P: GET /p/<serviceId>
    P->>C: 402 Payment Required (x402 v2 challenge + nonce)
    C->>S: pay_per_call(caller, serviceId, nonce)
    S-->>C: Confirmed CallReceipt (ledger txHash)
    C->>P: GET /p/<serviceId> + x-stellar-payment
    P->>S: verifyTransaction(txHash) & get_receipt(serviceId, nonce)
    S-->>P: Verified receipt (caller, token, amount)
    P->>O: Forward request (x-stellar-* headers stripped)
    O-->>P: Upstream response
    P-->>C: 200 OK + x-stellar-payment-response
```

| Header | Direction | Purpose |
|---|---|---|
| `WWW-Authenticate` | Proxy -> Client | `Stellar-x402 contract="...", nonce="..."` challenge metadata |
| `x-stellar-challenge` | Proxy -> Client | Base64-encoded JSON `StellarX402Challenge` |
| `x-stellar-nonce` | Proxy -> Client | 32-byte hex cryptographic replay-protection nonce |
| `x-stellar-payment` | Client -> Proxy | Base64-encoded `StellarPaymentPayload` (`direct_call`, `tier_access`, or `quota_pass`) |
| `x-stellar-payment-response` | Proxy -> Client | Base64-encoded `StellarPaymentReceipt` attached on settled `200` responses |
| `x-stellar-payment-error` | Proxy -> Client | Verification failure reason returned on `402` retries |

---

## Monorepo Structure

| Path | Package / Crate | Role |
|---|---|---|
| [`contracts/modular_developer`](contracts/modular_developer) | `stellar_modular_developer` | Soroban smart contract (Rust -> WASM) and unit tests |
| [`packages/shared`](packages/shared) | `@stellar-modular/shared` | x402 v2 types, stroop/crypto utilities, network config, Soroban helpers |
| [`packages/proxy`](packages/proxy) | `@stellar-modular/proxy` | Fastify edge reverse proxy (`/health`, `/p/:serviceId/*`) |
| [`packages/cli`](packages/cli) | `@stellar-modular/cli` | `smd` CLI (`register`, `serve`, `call`, `faucet`) |
| [`packages/mcp`](packages/mcp) | `@stellar-modular/mcp` | JSON-RPC stdio MCP server for autonomous AI agents |
| [`frontend`](frontend) | `stellar-modular-frontend` | React + Vite portal and interactive x402 playground |
| [`scripts`](scripts) | — | Contract build/deploy scripts (`.ps1`) and endpoint seeder (`seed-endpoints.ts`) |

---

## Quick Start

### Prerequisites

- **Node.js** `>= 20` and **npm** `>= 10`
- **Rust** `1.80+` with `wasm32-unknown-unknown` target (for smart contract builds/tests)

### 1. Install & Build

```bash
npm install
npm run build
npm run test:contracts
```

### 2. Fund a Testnet Account & Register an Endpoint

```bash
# Generate and fund a testnet keypair via Friendbot
npx smd faucet

# Export the funded secret key, then register an upstream API
export STELLAR_DEPLOYER_SECRET_KEY="S..."
npx smd register \
  --origin "https://httpbin.org/get" \
  --id "my_api" \
  --name "My Monetized API" \
  --price "0.01" \
  --asset "XLM"
```

### 3. Run the Proxy & Execute a Paid Call

```bash
# Start the edge reverse proxy (default port 4020)
npx smd serve --port 4020

# In another terminal, probe -> settle on Soroban -> fetch response
npx smd call http://localhost:4020/p/my_api --secret "S..."
```

### 4. Start the Frontend Portal

```bash
npm run dev:frontend
```

---

## MCP Server (AI Agent Integration)

Configure your MCP client (Claude Desktop, Cursor, Gemini) after running `npm run build`:

```json
{
  "mcpServers": {
    "stellar-modular": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js"],
      "env": {
        "STELLAR_AGENT_SECRET_KEY": "S...YOUR_TESTNET_SECRET_KEY...",
        "STELLAR_RPC_URL": "https://soroban-testnet.stellar.org"
      }
    }
  }
}
```

**Exposed Tools:**
- `stellar_list_monetized_services` — Queries on-chain services, providers, pricing, and call counts.
- `stellar_pay_and_call_endpoint` — Probes an x402 endpoint, signs `pay_per_call`, and returns the unlocked response + receipt (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`).

---

## Smart Contract & Testnet Deployment

| Parameter | Value |
|---|---|
| **Contract ID** | `CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND` |
| **WASM Hash** | `05631702c50b4542dbbaaf51ed33c843f7393377b772b7a770e6bd24af773418` |
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Deployer** | `GCBZC5TOFMEZ6WXL5TDXAMKP7J5RIVHKYBMPHOYX6WR55UXBCLASC4DY` |
| **Explorer** | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND) |

<details>
<summary>Contract Entrypoints (<code>stellar_modular_developer</code>)</summary>

| Category | Methods |
|---|---|
| **Admin** | `initialize(admin, treasury, protocol_fee_bps)`, `set_protocol_fee(admin, bps)`, `set_treasury(admin, treasury)` |
| **Services** | `register_service(...)`, `update_service(provider, service_id, price_stroops, active, rev_split_bps)` |
| **Settlement** | `pay_per_call(caller, service_id, nonce)` |
| **Subscriptions** | `create_tier(...)`, `subscribe_tier(caller, service_id, tier_id)`, `consume_quota_call(caller, service_id)`, `check_access(caller, service_id)` |
| **Queries** | `get_service`, `get_service_by_index`, `get_service_count`, `get_receipt`, `get_tier`, `get_stats`, `get_admin`, `get_treasury`, `get_protocol_fee` |

</details>

---

## Configuration

Copy [`.env.example`](.env.example) to `.env` and adjust as needed. Never commit real secret keys.

| Variable | Default | Description |
|---|---|---|
| `STELLAR_NETWORK` | `testnet` | `testnet` or `mainnet` (`STELLAR_MODULAR_CONTRACT_ID` required on mainnet) |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint |
| `STELLAR_MODULAR_CONTRACT_ID` | Testnet contract ID | Deployed Soroban contract address |
| `STELLAR_DEPLOYER_SECRET_KEY` | — | Provider/caller secret key for CLI & seeding |
| `STELLAR_AGENT_SECRET_KEY` | — | Autonomous caller secret key for MCP server |
| `PORT` / `HOST` | `4020` / `0.0.0.0` | Edge reverse proxy bind address |
| `ALLOW_PRIVATE_ORIGINS` | `false` | Block loopback/RFC1918/metadata SSRF origins when `false` |
| `ORIGIN_ALLOWLIST` | — | Optional comma-separated allowed upstream hostnames |
| `ALLOW_DEMO_FALLBACK` | `false` | Proxy unregistered service IDs to `httpbin.org` (dev/demo only) |
| `VITE_PROXY_URL` | `http://localhost:4020` | Proxy base URL for the frontend playground (simulation mode if empty) |

---

## Security & Operations

- **On-Chain Receipt Verification**: The proxy validates transaction inclusion and checks the contract `CallReceipt` for matching `caller`, `token`, and `amountPaid`, backed by a bounded TTL `NonceCache`.
- **SSRF & Payload Guards**: Loopback, link-local, metadata, and private IPv4/IPv6 ranges are blocked by default; redirects are disabled (`maxRedirections: 0`); and `x-stellar-*` headers are stripped before forwarding.
- **Contract Auth**: `initialize`, `set_protocol_fee`, `set_treasury`, `update_service`, and `consume_quota_call` enforce `require_auth()`.

---

## Contributing & Documentation

- [Contributing Guide](CONTRIBUTING.md) — workflow, commit conventions, and PR checklist
- [Contract Deployment Details](contracts/modular_developer/DEPLOYMENT.md) — testnet hashes and method ABI
- [Vercel & Edge Deployment](DEPLOYMENT_VERCEL.md) — hosting the frontend and proxy
- [License](LICENSE) — Apache License, Version 2.0
