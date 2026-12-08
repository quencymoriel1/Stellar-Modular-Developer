# Stellar Modular Developer

> **Turn any HTTP API into an on-chain pay-per-request endpoint settled on Stellar Soroban with zero developer payment code.**

[![Stellar](https://img.shields.io/badge/Stellar-Soroban_v22-08B5E5?logo=stellar&logoColor=white)](https://stellar.org)
[![Testnet: Deployed](https://img.shields.io/badge/Testnet-Contract_Deployed-00F0FF?logo=target)](https://stellar.expert/explorer/testnet/contract/CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND)
[![CI](https://github.com/quencymoriel1/Stellar-Modular-Developer/actions/workflows/ci.yml/badge.svg)](https://github.com/quencymoriel1/Stellar-Modular-Developer/actions/workflows/ci.yml)
[![Vercel: Ready](https://img.shields.io/badge/Vercel-Deployment_Ready-000000?logo=vercel&logoColor=white)](https://vercel.com)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

---

## 📖 Executive Overview

**Stellar Modular Developer** is a decentralized API monetization suite and edge reverse proxy built natively for **Stellar & Soroban**. Protect and monetize any HTTP API using the **HTTP 402 Payment Required (x402 v2)** standard, settling payments in native **Stellar XLM** or **Circle USDC** in ~3–5 seconds with sub-cent fees.

### ✨ Key Capabilities

- **Native Soroban Smart Contract**: Endpoint registries, quota passes, fee-splitting, and call receipts cryptographically anchored on-chain.
- **RFC HTTP 402 Payment Required**: Standardized challenges with replay-proof nonces, token contracts, and price specifications.
- **Modular Quota Passes**: Pay-Per-Call, Daily Passes, Pro Weekly Passes, and Streaming Quota channels — no per-request signing.
- **Model Context Protocol (MCP) Server**: AI agents (Claude, Cursor, Gemini, AutoGPT) can autonomously query, pay for, and stream monetized APIs.
- **Production-Ready Frontend**: React + Vite cyber-Stellar portal with live 402 tester, wallet management, and on-chain analytics.

---

## 🏗️ Architecture

```mermaid
sequenceDiagram
    autonumber
    actor C as Client / AI Agent
    participant P as Stellar Edge Reverse Proxy
    participant S as Soroban Smart Contract (Testnet)
    participant O as Upstream Origin API

    C->>P: GET /p/<service> (No payment)
    P->>C: 402 Payment Required (Challenge + Nonce + Contract)

    rect rgb(16, 32, 54)
    Note over C,S: On-Chain Micropayment Settlement
    C->>S: invoke pay_per_call(caller, serviceId, nonce)
    S->>S: Verify Active, Nonce Replay Check, Split Fees
    S->>C: Transaction Confirmed (Ledger)
    end

    C->>P: GET /p/<service> + X-Stellar-Payment: {txHash, nonce}
    P->>S: Verify On-Chain Receipt & Nonce
    S->>P: Receipt Confirmed
    P->>O: Forward request to upstream origin
    O->>P: 200 OK (Streaming response)
    P->>C: 200 OK + X-Stellar-Payment-Response
```

---

## 📡 Live Testnet Smart Contract

| Parameter | Value |
|---|---|
| **Contract ID** | `CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND` |
| **WASM Hash** | `05631702c50b4542dbbaaf51ed33c843f7393377b772b7a770e6bd24af773418` |
| **Network** | Stellar Testnet (Protocol 29/30) |
| **Deployer** | `GCBZC5TOFMEZ6WXL5TDXAMKP7J5RIVHKYBMPHOYX6WR55UXBCLASC4DY` |
| **Explorer** | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAQNUJ7CNCRDSVTE6QY2WRHP6W3ZVAYE4WRYVFTYE6BGXPPJ2WG4RRND) |

**Testnet Endpoints**: `weather_api` (priced at 1,000 stroops / 0.01 XLM)

---

## 🚀 Quick Start

### 1. Build & Test

```bash
npm install          # Install monorepo dependencies
npm run build        # Build all 5 workspaces
npm test             # Run shared + proxy tests (13 pass)
npm audit --omit=dev # 0 vulnerabilities
```

### 2. Register an API via CLI

```bash
npx smd register \
  --origin "https://httpbin.org/get" \
  --id "my_ai_api" \
  --name "My AI API" \
  --price "0.02" \
  --asset "XLM"
```

### 3. Start the Edge Reverse Proxy

```bash
npx smd serve --port 4020
```

### 4. Call & Pay

```bash
npx smd call http://localhost:4020/p/weather_api
```

---

## 🤖 MCP — AI Agent Integration

Enable Claude Desktop, Cursor, or Gemini to autonomously consume pay-per-request APIs:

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

**MCP Tools Available:**
- `stellar_list_monetized_services` — discover registered APIs, stats, and costs
- `stellar_pay_and_call_endpoint` — probe → 402 challenge → Soroban signing → stream reception

> ⚠️ **Security**: Never commit real keys. Use environment variables. Previously exposed testnet keys are revoked.

---

## 📦 Monorepo Structure

```text
├── contracts/            # Soroban smart contract (Rust)
├── packages/             # 5 TypeScript workspaces:
│   ├── shared            # Types, crypto, constants, Soroban client
│   ├── proxy             # Fastify edge proxy (402 enforcement)
│   ├── cli               # CLI: register, call, serve, faucet
│   ├── mcp               # Model Context Protocol server
│   └── ... 
└── frontend/             # React + Vite cyber-Stellar portal
```

---

## 🛠️ Security Hardening (v2.0.0)

- **SSRF Guard**: Blocks loopback/link-local/private origins by default; hostname allowlist
- **On-Chain Payment Verification**: Checks receipts for caller token match and amount match (not just tx submission success)
- **Contract Admin Auth**: `admin.require_auth()` on initialize prevents front-run seize; admin-only `set_protocol_fee` and `set_treasury`
- **Nonce Replay Cache**: Bounded in-memory cache with TTL to guard against duplicate settlements across restarts
- **Dependency Upgrades**: @stellar/stellar-sdk 12→17, fastify 4→5, @fastify/cors 9→11, @fastify/rate-limit 9→11, @vitejs/plugin-react 4→6
- **0 vulnerabilities** on production deps

---

## 📜 License

Licensed under the **Apache License, Version 2.0**.

--- 

*Generated with Codebuff 🤖 — v2.0.0 release*