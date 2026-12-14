<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/banner-light.svg" />
  <img alt="Monolith — Local-first personal finance dashboard and encrypted document vault" src="docs/banner-dark.svg" width="100%" />
</picture>

<br />
<br />

[![CI](https://github.com/SimeDev42/monolith-finance/actions/workflows/ci.yml/badge.svg)](https://github.com/SimeDev42/monolith-finance/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D%2020-339933?logo=node.js&logoColor=white)](package.json)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](package.json)
[![Encryption](https://img.shields.io/badge/At%20Rest-AES--256--GCM-blue)](SECURITY.md)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](Dockerfile)

[Features](#features) · [Architecture](#architecture) · [Views & Modules](#views--modules) · [Quick Start](#quick-start) · [Open Banking](#connecting-european-banks-enable-banking--https) · [Environment Variables](#environment-variables) · [Security](#security--privacy)

</div>

---

> **Zero cloud dependency.** Your accounts, balances, IBANs, transaction notes, budgets, and sensitive PDFs live strictly on your own hardware inside an encrypted SQLite database — with optional LAN/local Ollama AI and European PSD2 bank sync.

---

## Features

- **Multi-Currency Net Worth & Live ECB FX (`EUR`, `USD`, `GBP`, `DKK`, `SEK`, `NOK`, `CHF`, `PLN`)**
  - Configure both your primary display currency and header quick-toggle currency in **Settings**, backed by live ECB rates via Frankfurter.
  - All balances, budgets, goals, recurring bills, and holdings are stored in exact integer minor units (`cents` / `øre` / `pence`).
- **Interactive Money Flow Sankey**
  - Compare **Planned Split** targets against **Actual Flow** across account roles (**Operating**, **Cushion Fund**, **Investments**, **Excluded**).
  - Click any Sankey node or link to drill directly into the underlying transactions.
- **Smart Transactions Ledger**
  - **Unified transfer exclusion:** Assigning **Internal Transfer** or toggling the Transfer flag stays in sync across bank sync, rules, CSV imports, and metrics so account reorganizations never inflate spending.
  - **5-day cross-account & FX pairing** plus Revolut spare-change roundup detection.
  - Segmented type tabs, clearable search, month stepper, sorting, active filter chips, live `In` / `Out` filtered totals, inline editing, rules engine, and full numbered pagination.
- **European Open Banking (31 Countries) & Automatic Background Sync**
  - Connect live bank accounts across 31 EEA countries + the UK via [Enable Banking](https://enablebanking.com), or import CSV statements and manage offline accounts manually.
  - **Automatic Background Bank & Saxo Sync:** Enable unattended syncing in **Settings → General & Banks** with customizable intervals (`15 min` – `24h` or custom minutes), running only while your vault is unlocked.
- **Saxo Bank Investment Portfolio (Read-Only)**
  - Connect your personal Saxo Bank account (`live` or `sim`) via OAuth2 on `/wealth` to read total valuation, cash balance, and open positions into **Wealth & Debt** and **Net Worth**.
  - Strictly read-only `GET /port/v1/*` endpoints, AES-256-GCM encrypted OAuth tokens at rest, and automatic sliding token keep-alive when Background Sync is enabled.
- **4-Stage Privacy-First Document Vault**
  - **Extract → Deterministic Censor → Local AI Translation & Structuring → SHA-256 Locked Safe Vault**.
  - Uploaded PDFs and images are processed in temp storage with owner-only read/write permissions (`chmod 600`) and immediately shredded inside `finally` blocks.
- **Streaming Local AI Advisor & Supervised Cleanup**
  - Connects to any local or LAN [Ollama](https://ollama.com) server for streaming financial Q&A, merchant cleanup review queues, and interactive transaction interviews — never sending raw data to third-party LLM APIs.
- **Always-Safe PII-Free Export**
  - Generate sanitized JSON or Markdown bundles (`/export`) containing only scrubbed summaries and SHA-256 verified Safe Vault records — never IBANs, raw uncensored text, passwords, keys, or bank session tokens.

---

## Architecture

```mermaid
flowchart LR
  User["Browser UI (Next.js App Router)"] -->|"HttpOnly Session Cookie"| Proxy["Auth & Vault Lock Proxy"]
  Proxy -->|"In-Memory scrypt DEK"| Vault["AES-256-GCM Encrypted SQLite"]
  Proxy -->|"On-Demand & Scheduled Sync"| EB["Enable Banking PSD2 (Optional)"]
  Proxy -->|"Read-Only Portfolio Sync"| Saxo["Saxo Bank OpenAPI (Optional)"]
  Proxy -->|"ECB Reference Rates"| FX["Frankfurter FX API"]
  Proxy -->|"PII-Redacted Prompts Only"| Ollama["Local / LAN Ollama (Optional)"]
  Proxy -->|"Owner-Only Temp File (Deleted Immediately)"| OCR["pdftotext / Python OCR (Optional)"]
```

---

## Views & Modules

| Route | Purpose |
| --- | --- |
| `/` | Overview KPIs, Income Allocation bar, category breakdowns, 6-month trend, budgets, and **Load Sample Data** onboarding |
| `/accounts` | Linked PSD2 banks, manual accounts, flow role assignment (`Operating`, `Cushion`, `Investment`, `Excluded`), CSV balances |
| `/transactions` | Multi-filter & sorted ledger, inline categorization, rules, AI cleanup queue, 5-day transfer pairing, CSV import |
| `/flow` | Interactive Planned vs. Actual Money Flow Sankey and rule-tuning controls |
| `/budgets` | Category budgets with rollover tracking |
| `/recurring` | Subscriptions and recurring income/bills detection |
| `/wealth` | Assets, liabilities, investment holdings, and debt Avalanche/Snowball payoff simulator |
| `/goals` | Savings & milestone targets linked to accounts |
| `/documents` | 4-stage encrypted Document Vault (Extract → Censor → Local AI Structure → SHA-256 Safe Vault) |
| `/assistant` | Streaming local Ollama financial advisor grounded in your anonymized ledger summary |
| `/export` | PII-free JSON & Markdown bundle generator |
| `/settings` | Currencies, ECB FX refresh, Enable Banking auto-sync scheduler, Ollama LAN URL/model, custom doc templates, security & backups |

---

## Quick Start

### Option A: Docker Compose (Recommended for Self-Hosting)

The Docker image bundles **Node 22**, compiled `better-sqlite3`, and `poppler-utils` (`pdftotext`) with persistent `./data` storage:

```bash
git clone https://github.com/SimeDev42/monolith-finance.git
cd monolith-finance
cp .env.example .env
docker compose up -d --build
```

Open [http://localhost:3000](http://localhost:3000):
1. Create your vault password on `/login` (or preconfigure `DASHBOARD_PASSWORD` in `.env`).
2. Click **Load Sample Data** on Overview to explore a synthetic multi-currency workspace, or connect a bank / import a CSV right away.

> If Ollama runs on your Docker host machine, [`docker-compose.yml`](docker-compose.yml) defaults `OLLAMA_URL` to `http://host.docker.internal:11434`.

### Option B: Local Node.js

**Prerequisites:**
- **Node.js >= 20** (Node 22 LTS recommended)
- Optional: `poppler-utils` (`pdftotext`) for local PDF text extraction (`brew install poppler` on macOS, `sudo apt install poppler-utils` on Debian/Ubuntu)
- Optional: [Ollama](https://ollama.com) running locally or on your LAN

```bash
git clone https://github.com/SimeDev42/monolith-finance.git
cd monolith-finance
cp .env.example .env
npm install
npx drizzle-kit push
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to create your vault password and unlock your workspace.

---

## Connecting European Banks (Enable Banking + HTTPS)

Enable Banking requires an **`https://`** redirect URL for OAuth callbacks. Monolith ships a zero-dependency local/LAN HTTPS reverse proxy ([`scripts/https-server.mjs`](scripts/https-server.mjs)) using `mkcert` (if installed) or self-signed OpenSSL certificates:

1. Register an application at [enablebanking.com](https://enablebanking.com), download your RSA private key (`enable-banking-private.pem`), and configure `.env`:
   ```env
   ENABLE_BANKING_APP_ID=your-app-id
   ENABLE_BANKING_PRIVATE_KEY_PATH=./enable-banking-private.pem
   ENABLE_BANKING_REDIRECT_URL=https://localhost:3000/api/enable-banking/callback
   ```
   *(If running with **Docker**, place the `.pem` file inside `./data/` — it is detected automatically — or pass the key inline via `ENABLE_BANKING_PRIVATE_KEY` in `.env`.)*
2. Build and start over HTTPS:
   ```bash
   npm run build
   npm run start:https        # localhost only
   # or:
   npm run start:lan:https    # expose on your local network
   ```
3. *(Optional for a trusted browser certificate with no warning)*:
   ```bash
   brew install mkcert && mkcert -install && rm -rf data/.certs
   ```
4. Go to **Accounts → Connect Bank**, pick any supported European country, and authorize your bank. Once connected, configure **Automatic Bank Sync** in **Settings → General & Banks** if you want periodic background syncing while unlocked.

---

## Optional Python OCR (Scanned PDFs & Images)

Text-based PDFs and pasted text work out of the box with `poppler-utils` (`pdftotext`).  
For layout-aware OCR on **scanned PDFs or PNG/JPG/WEBP photos** in the Document Vault:

```bash
python3 -m venv .venv-pdf
.venv-pdf/bin/pip install -r requirements-ocr.txt
```

Monolith automatically detects `.venv-pdf/bin/python` (or `PDF_PYTHON_BIN` in `.env`) and removes temporary files immediately after extraction.

---

## Environment Variables

See [`.env.example`](.env.example) for a commented template.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Server listen port used by local dev/start, HTTPS proxy, and Docker Compose |
| `DASHBOARD_PASSWORD` | *(empty)* | Optional static password override; leave empty to set up and rotate password in UI |
| `AUTH_SECRET` | *(auto)* | Optional HMAC secret for session cookies (auto-generated & persisted if omitted) |
| `TRUST_PROXY` | `0` | Set to `1` (or `true`) behind a reverse proxy (Caddy/Nginx/Traefik) to honor `X-Forwarded-Proto`, `X-Forwarded-Host`, and `X-Forwarded-For` for HTTPS cookies, login redirects, OAuth callbacks, and rate limiting |
| `DATABASE_PATH` | `./data/finance.db` | Path to the encrypted SQLite database file |
| `ENABLE_BANKING_APP_ID` | *(empty)* | Enable Banking application UUID (optional) |
| `ENABLE_BANKING_PRIVATE_KEY` | *(empty)* | Inline RSA PEM private key with `\n` escapes (alternative to key file path) |
| `ENABLE_BANKING_PRIVATE_KEY_PATH` | `./enable-banking-private.pem` | Path to Enable Banking RSA private key (in Docker, `./data/<filename>` is also checked automatically) |
| `ENABLE_BANKING_BASE_URL` | `https://api.enablebanking.com` | Enable Banking API base URL |
| `ENABLE_BANKING_REDIRECT_URL` | *(auto)* | OAuth callback URL override (must match Enable Banking app settings) |
| `SAXO_ENV` | `live` | Saxo Bank OpenAPI environment (`live` or `sim`) |
| `SAXO_APP_KEY` | *(empty)* | Saxo Bank OpenAPI Application Key / Client ID (read-only portfolio sync) |
| `SAXO_APP_SECRET` | *(empty)* | Saxo Bank OpenAPI Application Secret |
| `SAXO_REDIRECT_URI` | *(auto)* | Optional OAuth callback override (`/api/saxo/callback`) |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Local or LAN Ollama server URL |
| `OLLAMA_MODEL` | `smallthinker:3b` | Default Ollama model tag (also switchable in Settings) |
| `PDF_PYTHON_BIN` | *(auto)* | Custom Python executable for scanned PDF/image OCR (falls back to `.venv-pdf` then `pdftotext`) |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework & Routing | Next.js 16 (App Router + Turbopack), React 19, TypeScript |
| Styling & Components | Tailwind CSS v4, Base UI + shadcn primitives, Lucide Icons |
| Database & Encryption | SQLite (`better-sqlite3`), Drizzle ORM, Node `crypto` (`AES-256-GCM` + `scrypt`), `jose` JWT |
| Charts & Editor | Recharts, PlateJS Markdown Editor (`@platejs/*`) |
| Validation & Testing | Zod v4, Vitest, ESLint |

---

## Scripts & Verification

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run dev:https` | Start Next.js dev server with experimental HTTPS |
| `npm run build` | Build production bundle |
| `npm run start` | Start HTTP production server |
| `npm run start:https` | Start HTTPS reverse proxy (`localhost`) for Enable Banking callbacks |
| `npm run start:lan:https` | Start HTTPS reverse proxy bound to `0.0.0.0` (LAN) |
| `npm run lint` | Run ESLint across the repository |
| `npm test` | Run Vitest unit test suite |
| `npx tsc --noEmit` | Run strict TypeScript typechecking |
| `npm run db:push` | Apply SQLite schema to `DATABASE_PATH` |

---

## Security & Privacy

See [SECURITY.md](SECURITY.md) for Monolith's encryption architecture, key lifecycle, cookie signing, brute-force rate limiting, deployment guidelines, and private vulnerability disclosure instructions.

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

Released under the [MIT License](LICENSE).
