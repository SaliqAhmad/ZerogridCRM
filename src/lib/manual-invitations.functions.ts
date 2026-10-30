import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  getManualInvitation,
  acceptManualInvitation,
  registerManualInvitee,
} from "./invitations.server";

const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/, "Invalid invitation");
// POST keeps invitation tokens out of server-function query strings/access logs.
export const inspectManualInvitation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ token: tokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const invitation = await getManualInvitation(getSupabaseAdmin(), data.token);
    return {
      email: invitation.email,
      fullName: invitation.full_name,
      expiresAt: invitation.expires_at,
    };
  });

export const registerFromInvitation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        token: tokenSchema,
        password: z.string().min(8, "Use at least 8 characters").max(128),
      })
      .parse(input),
  )
  .handler(({ data }) => registerManualInvitee(getSupabaseAdmin(), data.token, data.password));

export const acceptSignedInInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ token: tokenSchema }).parse(input))
  .handler(({ data, context }) =>
    acceptManualInvitation(getSupabaseAdmin(), data.token, context.userId),
  );
