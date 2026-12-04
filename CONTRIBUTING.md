# Contributing to Monolith

Thank you for helping improve Monolith!

## Local Development Setup

1. Fork the repository and create a feature branch from `main`.
2. Ensure Node.js `>= 20` is installed.
3. Setup environment and SQLite database:
   ```bash
   cp .env.example .env
   npm install
   npx drizzle-kit push
   npm run dev
   ```

## Before Submitting a Pull Request

Please verify all checks pass locally:

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

## Guidelines

- Keep all user data strictly local — never introduce cloud analytics, telemetry, or third-party tracking.
- Preserve PII-redaction and vault-encryption invariants (`[REDACTED]` checks, Safe Vault SHA-256 verification, encrypted schema columns).
- Use semantic design tokens (`bg-background`, `text-foreground`, `bg-primary`, etc.) and shared UI components (`NativeSelect`, `ConfirmDialog`, `useToast`) so both light and dark themes stay consistent.
- Add unit tests alongside financial math, currency, redaction, or crypto changes.
