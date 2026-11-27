# ZeroGrid CRM

Multi-tenant CRM and operations platform tailored for whole-home electrification, heat pump installations, solar, and weatherization contractors.

## Features

- **Action-Oriented Operations Dashboard**: Overdue alerts, tasks due today, upcoming installation milestones, and full workflow pipeline tracking.
- **Whole-Home Electrification Workflow**: 8-stage installation & compliance tracking (Initial Qualification, Energy Assessment, Manual J Calculations, Disclosures, Weatherization, and HPC Rebate approval).
- **Proposals & Tool Integration**: Built-in thermodynamic proposal engine with equipment and margin configurations.
- **Role-Based Access Control**: Granular roles (Admin, Manager, Member) and permissions for teams and organizations.
- **Lead & Task Management**: Complete activity history, timelines, and audit logs.

## Getting Started

### Prerequisites

- [Bun](https://bun.sh) (recommended) or Node.js >= 20
- Supabase project credentials

### Environment Setup

Copy `.env.example` to `.env` and fill in your Supabase project keys:

```sh
cp .env.example .env
```

Set server-side `APP_URL` to your application's canonical origin in each environment
(for example, `http://localhost:8080` locally and your deployed HTTPS origin in
production). Run `db/migrations/0008_manual_team_invitations.sql` in your Supabase SQL
Editor to enable secure, copyable manual invitation links without SMTP.
See [authentication and domain setup](docs/auth-and-domains.md) for deployment,
manual invitation, future email setup and custom-domain migration steps.

### Installation & Development

```sh
bun install
bun run dev
```

The app will be available at `http://localhost:8080`.

## Tech Stack

- **Framework**: TanStack Start (Full-stack React)
- **Styling**: Tailwind CSS, Radix UI Primitives, Lucide Icons
- **Database / Auth**: Supabase PostgreSQL & Auth
- **State & Routing**: TanStack Router, TanStack Query
