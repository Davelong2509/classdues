# ClassDues

ClassDues manages class dues, special contributions, expenditures and financial
records in Nigerian naira. The public landing page is a shared, live class payment
dashboard. It shows the active academic session, each active student's verified
dues progress, completed months and outstanding balance. Individual statements
remain available at `/lookup`. Administrators sign in at `/admin`.

## Run locally

Use Node.js 24 and a Supabase project. A local Supabase CLI project is also supported
on a machine with Docker.

1. Run `npm ci`.
2. Apply every SQL migration in `supabase/migrations` in filename order. For a
   hosted project, link it with the Supabase CLI and run `supabase db push`. For
   local Supabase, run `supabase start` followed by `supabase db reset` on the
   new local project.
3. Copy `.env.example` to `.env.local`. Set the project URL and publishable key
   using Supabase project settings. Set `SUPABASE_SECRET_KEY` to the server-side
   Supabase secret key, or to the local service-role key for CLI development.
   Generate `LOOKUP_RATE_LIMIT_SECRET` with `openssl rand -hex 32`. Keep both
   secrets out of Git, client code and public environment variables.
4. Create the initial administrator as described below.
5. Run `npm run dev` and open `http://localhost:3000`. Sign in at `/admin`,
   set the class identity and create the first academic session. A new session
   defaults to ₦500 per month.

## Initial administrator

Disable public sign-ups in Supabase Auth settings. Create a confirmed administrator
account with a password through **Authentication → Users**. Copy that user's UUID and
run this in the Supabase SQL Editor, substituting the actual UUID.

```sql
insert into public.administrators (user_id)
values ('REPLACE_WITH_AUTH_USER_UUID');
```

Supabase Auth manages the password. Add other approved administrators through the
same process. To revoke access, remove that UUID from `public.administrators`.
Past transactions retain the author UUID for the audit trail.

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
  PDF, PNG and JPEG expense receipts are stored in a private bucket. Session balances
  are independent. For a carried balance, record an opening balance in the new session.
- **Reports** includes ledger, monthly financial summary, expense breakdown,
  dues, arrears, advance payments, campaigns and student payment history with
  PDF and Excel export.
- **Settings** supports class identity, historical academic sessions, future
  monthly rates, partial payments and fund-level expenditure controls.
- **Shared class dashboard** is public and refreshes automatically every 15 seconds. It shows the active student roster, verified amount paid, amount outstanding, full-month completion count, payment progress bars and class-wide collection totals. It does not expose matriculation numbers, contact details or student access codes. Pending payments are displayed separately and do not count as collected until verified.
- **Individual statement lookup** remains available at `/lookup`. It uses a matriculation number or student reference plus the personal access code, then shows only the matched student’s statement. Students can print the statement or save it as PDF through their browser.
- **Administrator sign-in** is available at `/admin`. Supabase Auth verifies the email and password, and the `administrators` table allowlists accounts permitted to open the private dashboard. All financial mutations independently check administrator membership on the server and in PostgreSQL.

## Database migration

| Tables | Purpose |
| --- | --- |
| `administrators`, `settings` | Auth allowlist and class configuration |
| `sessions`, `dues_rates`, `students` | Session membership and dated rate history |
| `assessments`, `payments`, `allocations` | Dues amounts, payment status and month allocations |
| `campaigns` | Contribution targets and deadlines |
| `ledger`, `audit_log` | Append-only financial postings, reversing entries and administrator activity |
| `lookup_limits` | Shared server-side attempt limits |
| Supabase Storage | Private expense receipt files |

The migrations remove direct data-table access from the public and authenticated
roles, enable RLS, and grant access only to narrowly scoped functions. The public
dashboard function returns class-wide progress fields but not student contact details,
matriculation numbers or access-code hashes. Administrator functions verify
membership. The student lookup function is available only to the server-side
service role. Access codes are generated with cryptographically secure random
bytes and stored as bcrypt hashes.

Money is stored as integer kobo. A database transaction lock serializes financial
writes. Allocations, verification status, income entries and audit entries commit
together. Expenses check the current ledger balance before posting. Corrections
write a compensating entry. Monthly rate changes begin in the next month, or the
first month of a future session, and preserve previously assessed allocations.

Expense receipt storage and PostgreSQL use separate transactions. An upload can
finish before a rejected or interrupted financial write. A Supabase project owner
can remove unreferenced receipts after checking `ledger.receipt`.

## GitHub and Vercel

Create a GitHub repository from the extracted project directory and push the
source. GitHub Actions runs the type check, PostgreSQL tests and production build.
Import the repository in Vercel with the Next.js framework preset and Node.js 24.
Add the four variables in `.env.example` for the environments you intend to
deploy. Apply the migration and set the production Site URL in Supabase Auth.
Use separate Supabase projects for production and previews if both environments
will accept real sign-ins or write financial records.

Before launch, sign in with the provisioned admin and test a payment, an expense
with a private receipt, a report export and a student lookup on the deployed URL.
Use test records in a separate staging project for this check.

## Verification commands

```bash
npm run typecheck
npm test
npm run build
```

The database suite runs the actual migrations in PostgreSQL through PGlite with
minimal Supabase Auth and Storage schemas. It checks public dashboard access and
data minimisation, registration of 100 students, ₦500 and ₦3,000 allocations,
transaction deduplication and rollback, contribution
verification, ₦10,000 expenditure, overspending, reversals and reconciliation,
rate changes, session history, RLS and student lookup isolation and rate limiting.
Hosted Auth, private Storage round trips and Vercel integration require a
configured project and deployment.
