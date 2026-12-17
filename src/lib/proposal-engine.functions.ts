import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { crmUuid } from "./validation";
import { requireOrgMembership } from "./org.server";
import { requireLeadRecord } from "./record-access.server";
import { getLeadWorkflow, getOrgWorkflowConfig } from "./workflow.server";
import { proposalStageError } from "./workflow";
import { engineDraft, engineGenerate, engineReport, MANUAL_J_MAX_BYTES } from "./proposals/engine";

const scope = z.object({ orgId: crmUuid(), leadId: crmUuid() });

function draftStorageMissing(error: { code: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

export const listEngineProposalDrafts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(scope)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.create");
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const { error, data: rows } = await getSupabaseAdmin()
      .from("engine_proposal_drafts")
      .select("draft,updated_at")
      .eq("org_id", data.orgId)
      .eq("lead_id", data.leadId)
      .order("updated_at", { ascending: false });
    const engineReady = Boolean(
      process.env["PROPOSAL_ENGINE_URL"] && process.env["PROPOSAL_ENGINE_SECRET"],
    );
    if (draftStorageMissing(error)) return { drafts: [], storageReady: false, engineReady };
    if (error) throw new Error("Could not load saved engineering drafts.");
    return {
      drafts: (rows ?? []).map((row) => engineDraft.parse(row.draft)),
      storageReady: true,
      engineReady,
    };
  });

export const runEngineProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Choose a Manual J PDF.");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { orgId, leadId } = scope.parse({ orgId: data.get("orgId"), leadId: data.get("leadId") });
    await requireOrgMembership(supabase, userId, orgId, "proposals.create");
    await requireLeadRecord(supabase, userId, orgId, leadId);
    const admin = getSupabaseAdmin();
    const [workflow, config] = await Promise.all([
      getLeadWorkflow(admin, orgId, leadId),
      getOrgWorkflowConfig(admin, orgId),
    ]);
    const stageError = proposalStageError(config, workflow);
    if (stageError) throw new Error(stageError);
    const file = data.get("file");
    if (!(file instanceof File) || file.size < 5 || file.size > MANUAL_J_MAX_BYTES)
      throw new Error("Choose a Manual J PDF up to 4 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-")
      throw new Error("Choose a Manual J PDF.");
    const action = z.enum(["inspect", "generate"]).parse(data.get("action"));
    const generation =
      action === "generate"
        ? engineGenerate.parse(JSON.parse(z.string().max(30_000).parse(data.get("generation"))))
        : undefined;
    const baseUrl = process.env["PROPOSAL_ENGINE_URL"];
    const secret = process.env["PROPOSAL_ENGINE_SECRET"];
    if (!baseUrl || !secret) throw new Error("The proposal engine has not been configured.");
    const url = new URL("draft", baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    )
      throw new Error("The proposal engine needs a secure connection.");
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          action,
          pdf: bytes.toString("base64"),
          ...(generation
            ? {
                inspected_sha256: generation.inspected_sha256,
                intake: {
                  ...generation.intake,
                  allow_new_ductwork_retrofit: false,
                  ductless_room_merges: [],
                },
              }
            : {}),
        }),
      });
    } catch {
      throw new Error("The proposal engine did not respond. Try again shortly.");
    }
    if (!response.ok) {
      if (response.status === 413) throw new Error("Choose a Manual J PDF up to 4 MB.");
      if (response.status === 422) {
        const detail = z
          .object({ detail: z.string().max(240) })
          .safeParse(await response.json().catch(() => null));
        if (detail.success) throw new Error(detail.data.detail);
      }
      throw new Error("The proposal engine is unavailable. Try again shortly.");
    }
    const result: unknown = await response.json();
    if (action === "inspect") return { action, report: engineReport.parse(result) };
    const draft = engineDraft.parse(result);
    if (
      !generation ||
      draft.report.reportSha256 !== generation.inspected_sha256 ||
      draft.option !== generation.intake.option_type
    )
      throw new Error("The result did not match the reviewed report and option. Try again.");
    const { error } = await admin.from("engine_proposal_drafts").upsert(
      {
        org_id: orgId,
        lead_id: leadId,
        option: draft.option,
        draft,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,lead_id,option" },
    );
    if (error && !draftStorageMissing(error))
      throw new Error("The draft was generated but could not be saved. Try again.");
    return { action, draft, saved: !error };
  });
