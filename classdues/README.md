# ClassDues

ClassDues manages class dues, special contributions, expenditures and financial
records in Nigerian naira, using Next.js and **Convex**. The public class progress
dashboard is at `/`, private student statements at `/lookup`, and the
administrator dashboard at `/admin`.

## Local setup

Use Node.js 24.

```bash
cd classdues  # from the repository root
npm ci
cp .env.example .env.local
npx convex dev
```

Sign in to Convex and create or link a ClassDues development project. The CLI
sets `NEXT_PUBLIC_CONVEX_URL` and `CONVEX_DEPLOYMENT` in your local environment.
Keep the Convex dev process running. In a separate terminal:

1. Generate three independent 32-byte random secrets with `openssl rand -hex 32`.
2. Set `CLASSDUES_SERVICE_SECRET` to the same value in `.env.local` **and**
   the linked Convex deployment (run `npx convex env set CLASSDUES_SERVICE_SECRET`
   and enter the value when prompted, or use the dashboard).
3. Set `CLASSDUES_SESSION_SECRET` and `LOOKUP_RATE_LIMIT_SECRET` in
   `.env.local` only. Never expose them in a public env variable or commit them.
4. Configure an administrator as below.
5. Run `npm run dev` and open http://localhost:3000/admin. On a fresh database,
   set the class identity and create the first academic session.

### Administrator credentials

The original email/password sign-in screen is retained. Passwords are now
verified server-side against a bcrypt-hashed allowlist, not against Supabase
Auth. To create the first administrator, use a Bash shell with a hidden prompt:

```bash
read -rs -p "Administrator password (12+ characters): " PASSWORD; echo
printf '%s' "$PASSWORD" | npm run --silent admin:hash -- admin@example.com
unset PASSWORD
```

Copy the resulting `CLASSDUES_ADMINS_B64=...` line into `.env.local`.
This is a base64url-encoded JSON map of email addresses to bcrypt hashes, not
encrypted; treat it as confidential. To add or change an administrator while
preserving existing accounts, set the current `CLASSDUES_ADMINS_B64` in the
shell environment before invoking the command. Remove an email from the map
and redeploy to revoke access. Changing an administrator's hash invalidates
their existing signed session; sessions expire after eight hours. No public
signups or password reset endpoint are exposed.

For existing users, follow the private import instructions below; confirmed
Supabase administrator bcrypt hashes can be retained if available, without
asking for their plaintext passwords.

## Modules

- **Overview** shows student status, session balance, collections, expenditure,
  charts and recent transactions.
- **Students** supports registration, editing, deactivation, CSV/XLSX import,
  exports, payment profiles and resetting access codes. Newly generated codes
  open on a separate administrator-only `/admin/access-code` page, outside the
  collapsible student profile. Codes stay in the current browser tab until Done
  is clicked; a reset replaces the previous code. Bulk-import codes use the same
  page so they can be copied without relying on an expandable panel.
- **Monthly dues** allocates one payment across the earliest unpaid months by
  default. A selected start month overrides where allocation begins. Pending
  payments reserve allocations. Verification posts the matching income.
- **Contributions** records payments by campaign, including targets, expected
  amounts, student participation and collection history.
- **Ledger** records income, opening balances, expenses and reversals. Optional
  PDF, PNG and JPEG expense receipts are stored in Convex File Storage and retrieved through the protected Next.js route. Session balances
  are independent. For a carried balance, record an opening balance in the new session.
- **Reports** includes ledger, monthly financial summary, expense breakdown,
  dues, arrears, advance payments, campaigns and student payment history with
  PDF and Excel export.
- **Settings** supports class identity, historical academic sessions, future
  monthly rates, partial payments and fund-level expenditure controls.
- **Shared class dashboard** is public and refreshes automatically every 15 seconds. It shows the active student roster, verified amount paid, amount outstanding, full-month completion count, payment progress bars and class-wide collection totals. It does not expose matriculation numbers, contact details or student access codes. Pending payments are displayed separately and do not count as collected until verified.
- **Individual statement lookup** remains available at `/lookup`. It uses a matriculation number or student reference plus the personal access code, then shows only the matched student’s statement. Students can print the statement or save it as PDF through their browser.
- **Administrator sign-in** is available at `/admin`. A server-only hashed credential allowlist and signed, HTTP-only session cookie protect administrator access. Every private Convex function also requires the server credential.

## Backend design and security

- `convex/schema.ts`: tables and indexes; existing UUIDs remain external IDs,
  with Convex document IDs used internally.
- `convex/ledger.ts`: typed queries and transactional mutations. Validation,
  role-gated access, idempotency, due allocation, double-reversal prevention,
  balance checks, and audit entries happen in one mutation.
- `convex/domain.ts`: dated rates and assessments, balances, student statements,
  and public dashboard projections.
- `lib/convex.ts`: server-only Convex client, bcrypt/password verification,
  signed HTTP-only sessions and protected receipt access.

Money remains integer kobo. Pending payments reserve monthly allocations but
do not post cash. Corrections are append-only reversals. Dated rate changes
preserve existing assessments. Student access codes are generated from secure
random bytes and only their bcrypt hashes are retained. The public dashboard
does not return matriculation numbers, contacts, student access codes, or
private payment/ledger entries. Lookups and admin sign-in use a shared,
transactional per-origin and per-identifier rate limiter; expired entries are
pruned. Non-Vercel hosts use a conservative shared origin bucket unless a
trusted IP source is configured. Receipts accept PDF, PNG and JPEG up to 3 MB.
The server never sends the Convex storage URL to the browser. Unlinked uploads
are cleaned up on handled failures; an interrupted upload may require owner
cleanup.

The public Convex functions expose only aggregate progress and the existing
public roster. All private Convex functions require a strong server-only service
secret. Next.js independently validates the administrator's session before
calling those functions. Never use that credential in the browser or reuse it
as the session signing key.

## Existing Supabase data: migration/cutover

**The code conversion does not automatically transfer existing cloud data.**
Do not delete the original Supabase project or switch production URLs before
reconciling all records. Restore an inactive source project first. Set up a
fresh, empty Convex deployment, take a complete private source backup, and
temporarily stop all writes to the original app during the final export.

1. Export the rows read-only from Supabase as the database owner. The supplied
   `migration/export.sql` collects the settings, sessions, rates, students
   (including their current access-code hashes), assessments, campaigns,
   payments, allocations, ordered ledger, audit history and approved admin
   hashes. Use a protected directory outside this public repository.
   Example with the source connection string already set in
   `SUPABASE_DATABASE_URL`:

   ```bash
   umask 077
   psql "$SUPABASE_DATABASE_URL" -XAt -v ON_ERROR_STOP=1 -f migration/export.sql > /private/classdues-backup.json
   ```

   Use the provider's recommended direct/session-pooler connection and TLS. The
   export includes sensitive personal information and credential hashes.
2. While connected to the **intended fresh Convex deployment**, set
   `NEXT_PUBLIC_CONVEX_URL` and `CLASSDUES_SERVICE_SECRET` in `.env.local`.
   If there are old expense receipts, also set the source
   `SUPABASE_EXPORT_URL` and `SUPABASE_EXPORT_SERVICE_KEY` (server-side storage
   service-role JWT). These are temporary migration credentials only.
3. Prepare the import archive. This downloads any old private receipt files
   directly from the source bucket, uploads them to the destination storage,
   maps their new storage IDs onto ledger entries, validates core relations,
   and exports row counts and the ledger net total.

   ```bash
   npm run prepare:import -- /private/classdues-backup.json /private/classdues-import.zip
   ```

   The script refuses to silently skip a receipt; failed preparation must be
   investigated and retried. The archive and optional `.admins.env` file are
   private. Copy the admin configuration line to the destination Next.js env.
   Accounts missing a bcrypt hash need a new password before cutover. Existing
   administrator sessions must sign in again.
4. With the destination selected, verify it is empty, then import the snapshot
   (production requires `--prod`; omit it to test on development):

   ```bash
   npx convex import /private/classdues-import.zip
   ```

   Do not use `--replace`, `--replace-all`, or `--append`. Use the same
   destination for both the uploaded receipt files and the data import.
5. Reconcile all table counts, ledger net in kobo, per-session balance,
   pending/verified payments, a sample of student statements and receipt
   downloads in the Convex dashboard and the app. Keep the Supabase backup
   and original deployment until the verification has been signed off.
   Activate the new deployment only after reconciliation. If anything differs,
   retain the old setup and investigate before cutover.

Expired rate limits and prior authentication sessions are intentionally not
migrated. Prior financial actor IDs are preserved; new entries identify the
admin by their normalized email. Existing UUIDs, references, kobo amounts,
rates, access-code hashes, dates and history are retained. Convex stores
receipt IDs instead of Supabase storage paths.

## Production

1. Deploy the Convex functions to the intended production deployment with
   `npx convex deploy` (use a production deploy key in CI only).
2. Configure `CLASSDUES_SERVICE_SECRET` on Convex production and all five
   values in `.env.example` on the Next.js production host. Preview and
   development should use separate Convex deployments and independent secrets.
3. Build and deploy the existing Next.js app from the `classdues/` directory.
   Never include private import files, old source credentials or hashes in
   the public repository.

## Verification

```bash
npm ci
npm run typecheck
npm test
npm run build
```

The regression suite uses convex-test with transaction limits enabled. It
covers a 100-student roster, unauthorized calls, private lookups, rate limiting,
pending/verified payments, multi-month allocations, duplicate references,
receipt linkage, expense and fund limits, reversals, historical rates, public
projection and audit history. Before production cutover, run a live Convex
smoke test and reconcile the actual imported records.

The root-level `ClassDues.zip` is the historical Supabase archive. Run the updated source in `classdues/` instead.
