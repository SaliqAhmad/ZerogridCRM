import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProposalSummary } from "./proposal-summary";
import { DEFAULT_ROLES, rolePermissions } from "@/lib/permissions";
it("shows organization-wide proposal amounts only to Super Admin while retaining counts", () => {
  for (const id of ["sales", "manager", "admin", "super_admin"]) {
    const financial = rolePermissions(DEFAULT_ROLES.find((r) => r.id === id)!).includes(
      "finances.view",
    );
    const html = renderToStaticMarkup(
      createElement(ProposalSummary, { count: 4, accepted: 2, financial, gross: 11181, net: 6681 }),
    );
    expect(html).toContain("Total proposals");
    expect(html).toContain("50% close rate");
    expect(html.includes("Gross pipeline")).toBe(id === "super_admin");
    expect(html.includes("11,181")).toBe(id === "super_admin");
  }
});
