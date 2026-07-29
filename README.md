# Spenza

Spenza is a private, mobile-first personal balance and expense tracker. Add money first, then let everyday expenses, reserves, and category budgets show what is truly safe to spend.

## Features

- Current balance, safe-to-spend balance, income, expenses, and active reserves
- Fast add-money and add-expense sheets with minor-unit money storage
- Searchable activity history with edit, delete, duplicate, and type conversion
- Monthly category budgets, daily allowance, and overspending states
- Reserves that protect money without double-counting it as an expense
- Private per-person accounts with optional email/password protection and row-level security
- Dark, light, and system themes
- Validated JSON backup/restore and CSV export
- Installable PWA with iPhone safe-area support and an offline app shell

## Stack

Next.js App Router, TypeScript, Tailwind CSS, Supabase PostgreSQL/Auth, Zod, Lucide React, date-fns, Sonner, Vitest, Vercel.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and add the public Supabase values.
3. Link the database with `npx supabase link --project-ref <project-ref>`.
4. Apply migrations with `npx supabase db push`.
5. Start with `npm run dev`.

## Environment variables

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_APP_URL`

Never expose or commit a service-role key or database password.

## Database

The initial migration creates profiles, categories, transactions, reserves, budgets, and app settings. UUID keys, indexes, update triggers, deterministic constraints, and row-level security are included. Currency values are stored as integer minor units.

## Deployment

Create a Vercel project, configure the three public environment variables for production and preview, and deploy the main branch. Add the production URL to Supabase Auth redirect URLs if using a custom domain.

## PWA installation

On iPhone, open Spenza in Safari, tap Share, then **Add to Home Screen**. The supplied manifest, Apple touch icon, maskable icon, and offline shell are included.

## Backup and restore

Settings → Data exports a versioned JSON backup or transaction CSV. JSON imports are schema-validated and show a record summary before writing.

## Accounts

Spenza starts with a private anonymous account so it can be used immediately. In Settings → Account, the current account can be upgraded in place with a profile name and verified email, then protected with a password. This preserves the existing user ID and all linked financial records. On a clean device, use **Already protected? Sign in** to restore that person's private data.

## Project structure

- `app/` — interface, metadata, and global design system
- `lib/` — finance calculations, validation, Supabase client, and shared types
- `public/` — supplied brand and PWA assets
- `supabase/migrations/` — relational schema and security policies
