import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { crmUuid } from "./validation";
import { portalAccountFields, portalAccountScope } from "./portal-account-input";

export type PortalAccount = {
  id: string;
  email: string;
  full_name: string;
  status: string;
};

const accountScope = portalAccountScope.and(z.object({ accountId: crmUuid() }));
const createAccountInput = portalAccountScope.and(portalAccountFields);

export const revokePortalAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => accountScope.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const admin = getSupabaseAdmin();
    if (data.kind === "installer") {
      const result = await admin
        .from("portal_accounts")
        .update({ status: "disabled" })
        .eq("id", data.accountId)
        .eq("org_id", data.orgId)
        .eq("kind", "installer")
        .select("id")
        .single();
      if (result.error) throw new Error("Couldn’t revoke installer access. Try again.");
      return { revoked: true };
    }
    const { data: account, error: lookupError } = await admin
      .from("portal_accounts")
      .select("id")
      .eq("id", data.accountId)
      .eq("org_id", data.orgId)
      .eq("kind", "customer")
      .maybeSingle();
    if (lookupError || !account) throw new Error("Couldn’t find the customer portal account.");
    const { error } = await admin
      .from("portal_lead_access")
      .delete()
      .eq("account_id", account.id)
      .eq("org_id", data.orgId)
      .eq("lead_id", data.leadId);
    if (error) throw new Error("Couldn’t revoke project access. Try again.");
    return { revoked: true };
  });

export const generatePortalPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => accountScope.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    setResponseHeader("Cache-Control", "private, no-store");
    const admin = getSupabaseAdmin();
    const query = admin
      .from("portal_accounts")
      .select(
        data.kind === "customer"
          ? "id,email,full_name,user_id,status,portal_lead_access!inner()"
          : "id,email,full_name,user_id,status",
      )
      .eq("id", data.accountId)
      .eq("org_id", data.orgId)
      .eq("kind", data.kind);
    if (data.kind === "customer") query.eq("portal_lead_access.lead_id", data.leadId);
    const { data: account, error } = await query
      .maybeSingle()
      .overrideTypes<
        { id: string; email: string; full_name: string; user_id: string | null; status: string },
        { merge: false }
      >();
    if (error || !account || (data.kind === "customer" && account.status === "disabled"))
      throw new Error("Portal account is unavailable.");
    // Only credentials created specifically for this portal account can be rotated here.
    if (account.user_id && account.user_id !== account.id)
      throw new Error(
        "This email uses an existing sign-in. Use that account’s password reset flow.",
      );
    const { randomBytes } = await import("node:crypto");
    const password = `Zg!${randomBytes(24).toString("base64url")}7`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const app_metadata = {
      [`${data.kind}_portal_account_id`]: account.id,
      [`${data.kind}_portal_password_expires_at`]: expiresAt,
    };
    const existing = await admin.auth.admin.getUserById(account.id);
    if (existing.data.user) {
      const user = existing.data.user;
      if (
        user.email?.toLowerCase() !== account.email ||
        user.app_metadata[`${data.kind}_portal_account_id`] !== account.id
      ) {
        throw new Error(
          "This email uses an existing sign-in. Use that account’s password reset flow.",
        );
      }
      const [memberships, platformRoles] = await Promise.all([
        admin.from("organization_members").select("user_id").eq("user_id", user.id).limit(1),
        admin.from("platform_admins").select("user_id").eq("user_id", user.id).limit(1),
      ]);
      if (memberships.error || platformRoles.error)
        throw new Error("Couldn’t verify the sign-in account. Try again.");
      if (memberships.data.length || platformRoles.data.length)
        throw new Error("This email is used for staff access. Use the staff password reset flow.");
      const { error: updateError } = await admin.auth.admin.updateUserById(account.id, {
        password,
        app_metadata,
      });
      if (updateError) throw new Error("Couldn’t replace the temporary password. Try again.");
    } else {
      if (existing.error && existing.error.status !== 404)
        throw new Error("Couldn’t verify the sign-in account. Try again.");
      const { error: createError } = await admin.auth.admin.createUser({
        id: account.id,
        email: account.email,
        password,
        email_confirm: true,
        app_metadata,
        user_metadata: { full_name: account.full_name },
      });
      if (createError?.code === "email_exists" || createError?.code === "user_already_exists") {
        throw new Error(
          "This email already has a sign-in. Check the address or use its existing account.",
        );
      }
      if (createError) throw new Error("Couldn’t create the portal sign-in. Try again.");
    }
    const linked = await admin
      .from("portal_accounts")
      .update({ user_id: account.id, status: "active" })
      .eq("id", account.id)
      .eq("org_id", data.orgId)
      .eq("status", account.status)
      .select("id")
      .single();
    if (linked.error)
      throw new Error("Couldn’t activate portal access. Try generating the password again.");
    return { password, expiresAt };
  });

export const listCustomerPortalStatuses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ orgId: crmUuid(), leadIds: z.array(crmUuid()).max(100) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    if (!data.leadIds.length) return [];
    const { data: rows, error } = await getSupabaseAdmin()
      .from("portal_lead_access")
      .select("lead_id,portal_accounts!inner(status)")
      .eq("org_id", data.orgId)
      .eq("portal_accounts.kind", "customer")
      .in("lead_id", data.leadIds)
      .overrideTypes<
        { lead_id: string; portal_accounts: { status: string } }[],
        { merge: false }
      >();
    if (error) throw new Error("Couldn’t load customer portal statuses.");
    return rows.map((row) => ({ leadId: row.lead_id, status: row.portal_accounts.status }));
  });

export const getPortalLoginUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => portalAccountScope.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const configured =
      process.env[data.kind === "customer" ? "CUSTOMER_PORTAL_URL" : "INSTALLER_PORTAL_URL"];
    if (!configured) return null;
    const url = URL.parse(configured);
    if (!url || url.username || url.password) return null;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return url.protocol === "https:" || (local && url.protocol === "http:") ? url.href : null;
  });

export const listPortalAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => portalAccountScope.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const query = getSupabaseAdmin()
      .from("portal_accounts")
      .select(
        data.kind === "customer"
          ? "id,email,full_name,status,portal_lead_access!inner()"
          : "id,email,full_name,status",
      )
      .eq("org_id", data.orgId)
      .eq("kind", data.kind)
      .order("full_name");
    if (data.kind === "customer") query.eq("portal_lead_access.lead_id", data.leadId);
    const result = await query.overrideTypes<PortalAccount[], { merge: false }>();
    if (["PGRST200", "PGRST205", "42P01"].includes(result.error?.code ?? ""))
      return { unavailable: true, accounts: [] as PortalAccount[] };
    if (result.error) throw new Error("Could not load portal accounts.");
    return { unavailable: false, accounts: result.data };
  });

export const createPortalAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createAccountInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "admin");
    const admin = getSupabaseAdmin();
    if (data.kind === "customer") {
      const { data: lead, error } = await admin
        .from("leads")
        .select("id")
        .eq("id", data.leadId)
        .eq("org_id", data.orgId)
        .eq("status", "won")
        .maybeSingle();
      if (error || !lead) throw new Error("Choose a won customer in this workspace.");
    }
    const email = data.email.toLowerCase();
    const { data: savedAccounts, error } = await admin
      .from("portal_accounts")
      .upsert(
        {
          org_id: data.orgId,
          kind: data.kind,
          email,
          full_name: data.name,
        },
        { onConflict: "org_id,kind,email", ignoreDuplicates: true },
      )
      .select("id");
    if (error) throw new Error("Couldn’t save the portal account. Try again.");
    if (data.kind === "installer" && !savedAccounts.length) {
      return { saved: false as const, reason: "duplicate_email" as const };
    }
    if (data.kind === "customer") {
      let accountId = savedAccounts[0]?.id;
      if (!accountId) {
        const { data: account, error: lookupError } = await admin
          .from("portal_accounts")
          .select("id")
          .eq("org_id", data.orgId)
          .eq("kind", data.kind)
          .eq("email", email)
          .single();
        if (lookupError) throw new Error("Couldn’t find the saved portal account. Try again.");
        accountId = account.id;
      }
      const { error: grantError } = await admin.from("portal_lead_access").upsert(
        {
          account_id: accountId,
          org_id: data.orgId,
          lead_id: data.leadId,
        },
        { onConflict: "account_id,lead_id" },
      );
      if (grantError)
        throw new Error("Account saved, but property access could not be saved. Try again.");
    }
    return { saved: true as const };
  });
