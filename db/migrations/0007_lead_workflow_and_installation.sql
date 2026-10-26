-- ============================================================================
-- Migration: 0007_lead_workflow_and_installation.sql
-- Description: Add installation progress tracking, stage history, and deadlines
-- ============================================================================

-- 1. Add workflow and installation stage columns to leads table
alter table public.leads
  add column if not exists installation_stage text not null default 'not_started',
  add column if not exists stage_updated_at timestamptz not null default now(),
  add column if not exists stage_due_date date,
  add column if not exists stage_history jsonb not null default '[]'::jsonb;

-- 2. Create performance indexes
create index if not exists idx_leads_installation_stage
  on public.leads(org_id, installation_stage);

create index if not exists idx_leads_stage_due_date
  on public.leads(org_id, stage_due_date);
