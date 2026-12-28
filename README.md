# Konark Computers — Official Web Platform & IT Solutions Portal

![Next.js 15](https://img.shields.io/badge/Next.js-15.1.0-black?style=for-the-badge&logo=next.js)
![React 19](https://img.shields.io/badge/React-19.0.0-blue?style=for-the-badge&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?style=for-the-badge&logo=typescript)
![Supabase](https://img.shields.io/badge/Database-Supabase_Postgres-3ECF8E?style=for-the-badge&logo=supabase)

The official web platform and digital customer portal for **Konark Computers** — Rajkot's trusted IT hardware, laptop repair, and computer solutions provider established in 1999 (27+ years of service).

---

## 🚀 Key Modules

### 1. Production Web Platform & Service Portal
- **Service & Product Showcase**: Dedicated hubs for desktop/laptop repair, hardware upgrades (SSD, RAM, screens, batteries, chargers), networking, and troubleshooting.
- **Programmatic Local SEO Engine**: High-conversion landing pages optimized for regional search dominance in Rajkot (`/services/*`, `/products/*`) embedded with structured Schema.org (`LocalBusiness`, `BreadcrumbList`) JSON-LD microdata.
- **Inquiry & Omnichannel Dispatch**: Direct WhatsApp chat integration and TLS SMTP automated email pipelines (`src/lib/mailer.ts` over Gmail port 465) with rate limiting and honeypot protection.
- **Precision Workshop Design System**: Responsive, high-contrast dark theme built with modular CSS, fluid typography, and Framer Motion micro-interactions.

### 2. Admin Backoffice (`/admin`)
- **Google Sign-In for Admins**: Supabase Auth with Google; only allowlisted accounts (`src/lib/constants/auth.ts`) are admins, and every admin API request verifies the session server-side.
- **Catalog & Inventory Control**: Full CRUD for products, repair services, categories, and brands with dynamic specification fields and inline price/stock adjustments.
- **Audit Trail (`/admin/audit`)**: Immutable log recording product modifications, price variations, and operational status histories with before/after state diffs.
- **Tax & Business Configuration**: GST state code and rate, round-off, quotation validity, store warranty policies, and company banking details.
- **Image Uploads**: Category images go straight from the browser to Supabase Storage through short-lived signed upload URLs.

### 3. Smart Quotation Engine (`/quote`) — *[In Active Development]*
> **Note**: An upcoming feature currently in active development to automate client estimates and eliminate hardware part mismatches.
- **Device Context Discovery**: Auto-detects device type (Desktop PC vs Laptop) and narrows down OEM brand and model compatibility.
- **3-Layer Compatibility Engine**:
  - **Layer 1 (Generic Spec Matching)**: Auto-evaluates attributes flagged as `compatKey` (e.g. `memoryType`, `memoryFormFactor`, `connectorType`, `wattage`, `screenPin`, `screenSize`).
  - **Layer 2 (Explicit Rules in the database)**: Configurable rules with `sourceField`, `targetField`, operator (`eq`, `in`, `intersects`, `lte`, `gte`), and severity (`block` or `warn`).
  - **Layer 3 (Brand & Model Specifics)**: Normalizes OEM tokens to verify model-level compatibility for laptops.
  - **Status Categories**: `COMPATIBLE` (highlighted & sorted first), `INCOMPATIBLE` (dimmed with explanation; toggleable), `NEUTRAL` (unrelated items remain accessible), `CHECK` (needs workshop confirmation).
- **Deterministic & High Performance**: Evaluates 2,000+ candidate items in under 50ms.
- **Server-Authoritative Pricing**: Money is stored strictly as integer **PAISE** (eliminating floating-point drift). Customers see a hardware-only estimate before GST; the final price with GST (CGST+SGST in Gujarat, IGST elsewhere) and applicable service charges is computed for the admin panel only.
- **Digital Quote Delivery (`/quote/[token]`)**: Unguessable tokenized URLs with strict noindex privacy, zero-DOM serverless PDF generation (`pdf-lib`), and instant WhatsApp/Email dispatch.

---

## 🛠️ Tech Stack & Architecture

| Technology | Purpose |
| :--- | :--- |
| **Framework** | Next.js 15 (App Router with Server Components & ISR) |
| **Language** | TypeScript 5 (Strict Mode) |
| **Styling** | Vanilla CSS Modules & Precision Workshop Design Tokens |
| **Database** | Supabase Postgres (server-only access; row-level security locks out browsers) |
| **Authentication** | Supabase Auth with Google sign-in |
| **Storage** | Supabase Storage (public image bucket) |
| **PDF Generation** | `pdf-lib` (Serverless-compatible, zero-DOM PDF generation) |
| **Email Service** | Node.js TLS SMTP (`src/lib/mailer.ts` over Gmail port 465) |
| **Validation** | Zod (End-to-end type validation for DB & APIs) |
| **Scheduled jobs** | Vercel Cron: daily keepalive so the free database never pauses |

---

## 📦 Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables
Copy `.env.example` to `.env` and fill in the Supabase, storage, email and cron values:
```bash
cp .env.example .env
```

### 3. Database
Apply the schema in `supabase/migrations/` to the Supabase database (needs `SUPABASE_DB_URL`):
```bash
npm run db:migrate
npm run db:status
```

### 4. Run Development Server
```bash
npm run dev
```
Open:
- Main Platform: [http://localhost:3000](http://localhost:3000)
- Admin Backoffice: [http://localhost:3000/admin](http://localhost:3000/admin)
- Quotation Builder *(Beta / In Development)*: [http://localhost:3000/quote](http://localhost:3000/quote)

---

## 🔒 Security

- **Server-only data access**: Every table has row-level security with no browser policies; only the server (secret key) can read or write. The publishable key in the browser is used for sign-in alone.
- **Admin APIs**: Each handler verifies the Supabase session (signature, Google sign-in, allowlisted email) before touching data.
- **Quotations**: Private. Retrieved only by their unguessable public token or by a signed-in admin.
- **Admin Audit**: Product, price, settings and quote-status changes are recorded with before/after values.
- **Anti-Bot Protection**: Database-backed rate limiting per IP on inquiries and quote creation, plus hidden honeypot fields.

---

## 📄 Quotation Document Notice
All quotes generated via the platform are officially marked as **"Quotation / Estimate"**, not a tax invoice. Prices reflect physical stock availability and carry valid manufacturer warranties backed by Konark Computers at Rajkot, Gujarat.
