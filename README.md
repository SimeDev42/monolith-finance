# Monolith

**Local-first personal finance dashboard & encrypted document vault.**  
Built for multi-currency lives across Europe and beyond — SQLite at rest with AES-256-GCM field encryption, optional local Ollama AI, European PSD2 Open Banking via Enable Banking, and a 4-stage PII-scrubbed Document Vault.

> **Zero cloud dependency.** Your financial ledger, IBANs, merchant history, and documents stay on your hardware.

---

## Features

- **Multi-Currency Net Worth & Cash Flow (`EUR`, `USD`, `GBP`, `DKK`, `SEK`, `NOK`, `CHF`, `PLN`)**
  - Configure your primary display currency and header quick-toggle currency in **Settings**, backed by live ECB rates via Frankfurter.
  - Supports mixed-currency accounts, budgets, goals, recurring bills, and holdings in minor units (`cents` / `øre` / `pence`).
- **Interactive Money Flow Sankey**
  - Compare **Planned Split** targets against **Actual Flow** (Operating vs. Cushion Fund vs. Investments vs. Excluded accounts), click any node to drill into transactions, and tune rules per month.
- **Encrypted SQLite Vault (`AES-256-GCM` + `scrypt`)**
  - Password-derived KDF (`scrypt`) wraps the master Data Encryption Key (DEK) in memory. Sensitive fields (`merchant`, `description`, `notes`, `tags`, `iban`, bank `session_id`, extracted/approved documents, and AI analyses) are encrypted before touching disk.
- **4-Step Privacy-First Document Vault**
  - **Extract → Deterministic Censor → Local AI Parse & English Translation → SHA-256 Locked Safe Vault**.
  - Original uploaded PDF/image files are parsed in temp storage with `0600` permissions and immediately deleted — never persisted to disk.
- **Streaming Local AI Advisor & Supervised Categorizer**
  - Connects to any local or LAN **Ollama** instance (`http://127.0.0.1:11434` or a dedicated LAN GPU server) for streaming financial Q&A, merchant cleanup review queues, and interactive transaction interviews.
- **European Open Banking (29 Countries) + CSV Import**
  - Connect banks across 29 European countries via [Enable Banking](https://enablebanking.com), or import CSV statements and track manual accounts offline.
  - **Automatic Background Bank Sync:** Configurable sync frequency (`15 min` – `24h` or custom minutes) in **Settings → General & Banks**, running safely in the background while your vault is unlocked.
- **Always-Safe PII-Free Export**
  - Generate sanitized JSON or Markdown bundles (`/export`) containing only scrubbed ledger summaries and SHA-256 verified approved vault documents — never IBANs, raw uncensored text, passwords, keys, or bank tokens.

---

## Quick Start (Local Node.js)

### Prerequisites
- **Node.js >= 20** (Node 22 LTS recommended)
- Optional: `poppler-utils` (`pdftotext`) for local PDF text extraction (macOS: `brew install poppler`, Debian/Ubuntu: `sudo apt install poppler-utils`)
- Optional: [Ollama](https://ollama.com) running locally or on your LAN

### 1. Clone & Configure
```bash
git clone https://github.com/SimeDev42/monolith-finance.git
cd monolith-finance
cp .env.example .env
```

### 2. Install, Push Schema & Start
```bash
npm install
npx drizzle-kit push
npm run dev
```
Open [http://localhost:3000](http://localhost:3000):
1. Set your dashboard password on the first-run setup screen (or preconfigure `DASHBOARD_PASSWORD` in `.env`).
2. Click **Load Sample Data** on the Overview screen to populate a synthetic multi-currency workspace, or connect your bank / import a CSV right away.

---

## Quick Start (Docker Compose)

The Docker image bundles Node 22, compiled `better-sqlite3`, and `poppler-utils` (`pdftotext`) with persistent `./data` storage:

```bash
cp .env.example .env
docker compose up -d --build
```
Then open [http://localhost:3000](http://localhost:3000). Data persists in `./data/finance.db`.  
If Ollama runs on the host machine, `docker-compose.yml` defaults `OLLAMA_URL` to `http://host.docker.internal:11434`.

---

## Connecting European Banks (Enable Banking + HTTPS)

Enable Banking requires an **`https://`** redirect URL for OAuth callbacks. Monolith includes a zero-dependency local/LAN HTTPS reverse proxy ([`scripts/https-server.mjs`](scripts/https-server.mjs)) using `mkcert` (if installed) or self-signed OpenSSL certificates:

1. Register an application at [enablebanking.com](https://enablebanking.com), download your RSA private key (`enable-banking-private.pem`), and fill in `.env`:
   ```env
   ENABLE_BANKING_APP_ID=your-app-id
   ENABLE_BANKING_PRIVATE_KEY_PATH=./enable-banking-private.pem
   ENABLE_BANKING_REDIRECT_URL=https://localhost:3000/api/enable-banking/callback
   ```
2. Build and start over HTTPS:
   ```bash
   npm run build
   npm run start:https        # localhost only
   # or:
   npm run start:lan:https    # expose on your local network
   ```
3. *(Optional for trusted browser green padlock with no warning)*:
   ```bash
   brew install mkcert && mkcert -install && rm -rf data/.certs
   ```
4. Go to **Accounts → Connect Bank**, pick any of the 29 European countries, and authorize your bank.

---

## Optional Python OCR (Scanned PDFs & Images)

Text-based PDFs and pasted text work with `poppler-utils` (`pdftotext`) alone.  
If you want layout-aware extraction for **scanned PDFs or PNG/JPG/WEBP photos** in the Document Vault:

```bash
python3 -m venv .venv-pdf
.venv-pdf/bin/pip install -r requirements-ocr.txt
```
Monolith automatically detects `.venv-pdf/bin/python` (or `PDF_PYTHON_BIN` in `.env`) and deletes temporary files immediately after extraction.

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
| `npx drizzle-kit push` | Apply SQLite schema to `DATABASE_PATH` |

---

## Security & Privacy

See [SECURITY.md](SECURITY.md) for details on Monolith's encryption model, cookie signing, rate limiting, and responsible disclosure guidelines.

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

## License

Released under the [MIT License](LICENSE).
