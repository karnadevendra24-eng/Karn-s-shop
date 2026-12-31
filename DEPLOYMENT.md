# KARN BROTHERS eBook Store — Deployment & Operations Guide

## Architecture Summary
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 (responsive black-and-gold editorial design).
- **Backend**: Express (`server.ts`) providing authenticated `/api/*` endpoints, CSRF header verification, rate limiting, `scrypt` password hashing, HttpOnly `SameSite=None; Secure; Partitioned` session cookies, transactional serialized writes (`withTransaction`), private PDF storage (`server/storage/private_pdfs/`), safe cover/QR media serving (`/media/:filename`), and audit logging.
- **Firebase**: Firestore database (`firebase-blueprint.json`, `firestore.rules` audited via `@firebase/eslint-plugin-security-rules` and deployed via `DeployRules`) provisioned and reachable via `src/lib/firebase.ts`. Because Starter-tier Firebase projects do not allow server-side Admin SDK IAM and Email/Password auth requires enabling in the Firebase Console, the Express backend handles live email/password authentication, RBAC, private PDF streaming, and transactional orders/coupons out of the box.

## Environment Variables (`.env.example`)
Set these in your host's Secrets/Environment panel (never commit real values):
- `SESSION_SECRET`: Random secret for server token operations (optional; falls back to CSPRNG in memory if unset).
- `MASTER_ADMIN_EMAIL` / `MASTER_ADMIN_PASSWORD`: Optional env override for provisioning the first Master Admin. If unset, claim the owner account once at `/admin/login`.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`: Optional SMTP configuration for live password reset and email verification dispatch via `server/mailAdapter.ts`.
- `KB_DATA_DIR`, `KB_STORAGE_DIR`: Optional persistent volume paths for `store.json`, `private_pdfs/`, `public_media/`, and `payment_proofs/`.

## Backups & Recovery
1. Back up `server/data/store.json` (or `$KB_DATA_DIR/store.json`) and `server/storage/` (or `$KB_STORAGE_DIR/`) together daily to encrypted object storage.
2. Restore both folders atomically while the server process is stopped so order entitlements and private PDF filenames remain aligned.
3. For Firestore backups, enable scheduled exports in the Google Cloud Console once upgraded beyond the free Spark tier.

## Operational Runbook
- **Provision First Master Admin**: Open `/admin/login` (no link is shown in customer navigation). Complete the one-time Claim First Master Admin form. It locks permanently immediately after submission.
- **Upload an eBook**: Go to `/admin/products` -> Add eBook (or click `PDF` / `Cover` on any row). Replace the 4 clearly marked Class 9 initial seed preview PDFs with your final PDFs.
- **Create a Coupon**: Go to `/admin/coupons`, choose code, discount type (`PERCENT` or `FIXED`), eligibility scope, caps, expiry, and limits.
- **Verify a UPI Payment**: Open `/admin/payments`, inspect the customer's UTR and optional proof screenshot, confirm the actual bank/UPI credit outside the website, then click **Verify & Approve** (creates entitlement and unlocks My Library) or **Reject**.
