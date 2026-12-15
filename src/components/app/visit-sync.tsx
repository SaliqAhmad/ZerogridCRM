import type { ReactNode } from "react";
import type { Scope } from "@/lib/visit-outbox";
import { VisitContext, useWorkspaceVisitSync } from "./use-visit-sync";

export function VisitSync({ orgId, actorId, children }: Scope & { children: ReactNode }) {
  const value = useWorkspaceVisitSync(orgId, actorId);
  return <VisitContext.Provider value={value}>{children}</VisitContext.Provider>;
}
