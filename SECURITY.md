# Security Policy

## Local-First Security Architecture

Monolith is designed as a **single-owner, self-hosted personal finance server**:

- **At-Rest Encryption (`AES-256-GCM`)**: Sensitive fields in SQLite (`accounts.name/institution/iban`, `transactions.merchant/description/notes/tags`, `bank_connections.session_id`, `documents.*`, `document_analyses.*`, and `financial_actions.*`) are encrypted with a 256-bit Data Encryption Key (DEK).
- **Password Key Derivation (`scrypt`)**: The DEK is never persisted in plaintext. On unlock, your dashboard password derives a Key Encryption Key (`scrypt`, `N=32768, r=8, p=1`) to unwrap the DEK purely in server process memory.
- **Session & Network Protection**:
  - Signed `HttpOnly`, `SameSite=Lax` JWT session cookies (`jose` HS256) with `session_version` revocation on password change.
  - Login/setup brute-force rate limiting (with opt-in `TRUST_PROXY=1` for reverse proxies).
  - Strict CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
- **Zero-Retention Document Ingestion**: Uploaded PDFs and images are written to OS temp files with owner-only read/write permissions (`chmod 600`) strictly during extraction and deleted immediately inside `finally` blocks.

## Deployment Guidelines

- If you expose Monolith beyond `localhost` (e.g. on your LAN or Tailscale), run behind TLS (`npm run start:https` / `npm run start:lan:https` or a TLS reverse proxy like Caddy/Nginx).
- Never commit `.env`, `data/`, `*.pem`, or `certificates/` to version control.
- Use a strong unique password (minimum 8 characters; 16+ recommended if accessible on a shared network).

## Reporting a Vulnerability

Please **do not open public GitHub issues** for security vulnerabilities.  
Instead, report security concerns privately via **GitHub Security Advisories** on this repository (or contact the maintainer directly) with reproduction steps and impact assessment.
