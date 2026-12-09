import { crmUuid } from "@/lib/validation";
import { permittedQuotes, crmReadClient } from "./record-access.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { estimateSchemaUnavailable } from "./household-estimates.server";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";
import { getUserRoleAndPermissions } from "./roles.server";
import { getOrgProposals } from "./proposals.server";
import { filterTasksByAssignee, missingTaskAssignees } from "./tasks.functions";

export type WorkspaceSearchResult = {
  kind: "lead" | "inquiry" | "task" | "proposal" | "evaluation";
  id: string;
  title: string;
  detail: string;
  leadId?: string;
  evaluationStatus?: "pending" | "completed" | "needs_review";
};

export const searchWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z.object({ orgId: crmUuid(), term: z.string().trim().min(2).max(100) }).parse(raw),
  )
  .handler(async ({ data, context }): Promise<WorkspaceSearchResult[]> => {
    const { supabase, userId } = context;
    const { orgId, term } = data;
    const { permissions, baseRole } = await getUserRoleAndPermissions(
      supabase,
      orgId,
      userId,
      true,
    );
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    const quoted = `"${pattern.replace(/[\\"]/g, "\\$&")}"`;
    const filters = (fields: string[]) =>
      fields.map((field) => `${field}.ilike.${quoted}`).join(",");
    const lookupLeads = async (kind: "lead" | "inquiry"): Promise<WorkspaceSearchResult[]> => {
      const result = await withLeadPlacement((legacy) =>
        supabase
          .from("leads")
          .select("id,name,address,email,phone")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .or(leadPlacementFilter(kind === "lead" ? "pipeline" : "inbox", "all", legacy))
          .or(filters(["name", "email", "phone", "address"]))
          .order("name")
          .limit(7),
      );
      if (result.error) throw new Error("Could not search contacts.");
      return (result.data ?? []).map((row) => ({
        kind,
        id: row.id,
        title: row.name,
        detail: row.address || row.email || row.phone || "",
      }));
    };
    const lookupTasks = async (): Promise<WorkspaceSearchResult[]> => {
      const load = (multi: boolean) => {
        const query = supabase
          .from("lead_tasks")
          .select("id,title,lead_id,leads(name,deleted_at)")
          .eq("org_id", orgId)
          .eq("status", "open")
          .ilike("title", pattern)
          .order("due_date")
          .limit(7);
        return baseRole === "admin" ? query : filterTasksByAssignee(query, multi, userId);
      };
      let result = await load(true);
      if (missingTaskAssignees(result.error)) result = await load(false);
      if (estimateSchemaUnavailable(result.error)) return [];
      if (result.error) throw new Error("Could not search tasks.");
      return (result.data ?? [])
        .filter(
          (row) => !(row.leads as unknown as { deleted_at: string | null } | null)?.deleted_at,
        )
        .map((row) => ({
          kind: "task",
          id: row.id,
          title: row.title,
          ...(row.lead_id && row.leads ? { leadId: row.lead_id } : {}),
          detail:
            (row.leads as unknown as { name: string } | null)?.name ??
            (row.lead_id ? "Assigned task" : "Standalone task"),
        }));
    };
    const lookupProposals = async (): Promise<WorkspaceSearchResult[]> => {
      const proposals = await permittedQuotes(
        supabase,
        userId,
        orgId,
        await getOrgProposals(getSupabaseAdmin(), orgId),
      );
      const needle = term.toLowerCase();
      return proposals
        .filter(
          (quote) =>
            quote.id &&
            [
              quote.number,
              quote.customer?.name,
              quote.customer?.address,
              quote.customer?.email,
            ].some((field) => field?.toLowerCase().includes(needle)),
        )
        .slice(0, 7)
        .map((quote) => ({
          kind: "proposal",
          id: quote.id!,
          title: quote.customer?.name || quote.number,
          detail: [quote.number, quote.customer?.address].filter(Boolean).join(" · "),
        }));
    };
    const lookupEvaluations = async (): Promise<WorkspaceSearchResult[]> => {
      const result = await (
        await crmReadClient(supabase, userId, orgId)
      )
        .from("property_evaluation_queue")
        .select("id,status,address,town,label,system")
        .eq("org_id", orgId)
        .or(filters(["address", "town", "label", "system"]))
        .order("updated_at", { ascending: false })
        .limit(7);
      if (estimateSchemaUnavailable(result.error)) return [];
      if (result.error) throw new Error("Could not search evaluations.");
      return (result.data ?? []).map((row) => ({
        kind: "evaluation",
        id: row.id,
        evaluationStatus: row.status,
        title: row.address || row.label || "Property evaluation",
        detail: [row.town, row.system].filter(Boolean).join(" · "),
      }));
    };
    const results = await Promise.all([
      permissions.includes("leads.view") ? lookupLeads("lead") : [],
      permissions.includes("inbox.view") ? lookupLeads("inquiry") : [],
      permissions.includes("leads.view") ? lookupTasks() : [],
      permissions.includes("proposals.view") ? lookupProposals() : [],
      permissions.includes("inbox.view") && permissions.includes("proposals.view")
        ? lookupEvaluations()
        : [],
    ]);
    return results.flat();
  });
