import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { IncomeQualification } from "./income-qualification";
import { householdIncomeScreening } from "@/lib/household-income-screening";

it("shows the saved size and unverified reference prominently, with no eligibility verdict", () => {
  const html = renderToStaticMarkup(
    createElement(IncomeQualification, {
      zip: "01801",
      town: "Woburn",
      screening: householdIncomeScreening("01801", "Woburn", 2),
    }),
  );
  expect(html).toContain("Potential program match - verification needed");
  expect(html).toContain("$70,074");
  expect(html).toContain("$109,700");
  expect(html).toContain("amounts from supplied PDF");
  expect(html).toContain('value="2"');
  expect(html).toContain("General Rebates is the default workflow");
  expect(html).not.toContain("Eligible for Turnkey");
});
it("allows a blank size and explains missing ZIP coverage without declaring ineligibility", () => {
  const html = renderToStaticMarkup(
    createElement(IncomeQualification, {
      zip: "01824",
      town: "Chelmsford",
      screening: householdIncomeScreening("01824", "Chelmsford", 2),
    }),
  );
  expect(html).toContain("ZIP not listed in reference dataset");
  expect(html).toContain("No annual income reference for this ZIP");
  expect(html).not.toContain("Annual income reference chart");
  expect(html).not.toContain("Reference unavailable");
  const blank = renderToStaticMarkup(
    createElement(IncomeQualification, { zip: "01801", town: "Woburn" }),
  );
  expect(blank).toContain("Household size is not recorded");
  expect(blank).toContain("Annual income reference chart");
  expect(blank).toContain("Potential program match - verification needed");
  expect(blank).not.toContain("<details");
  expect(blank).not.toContain("Save household size to history");
});

it("does not show inaccurate ranges when a listed ZIP conflicts with the town", () => {
  const html = renderToStaticMarkup(
    createElement(IncomeQualification, { zip: "01801", town: "Lowell" }),
  );
  expect(html).toContain("ZIP match needs review");
  expect(html).not.toContain("$70,074");
  expect(html).not.toContain("<table");
});

it("updates old stored unconfirmed screenings to the current ZIP display without rewriting history", () => {
  const legacy = { ...householdIncomeScreening("01801", "Woburn", 2), zipScreening: undefined };
  const html = renderToStaticMarkup(
    createElement(IncomeQualification, {
      zip: "01801",
      town: "Woburn",
      screening: legacy as never,
    }),
  );
  expect(html).toContain("Potential program match - verification needed");
  expect(html).toContain("$70,074");
  expect(legacy.qualification).toBe("unconfirmed");
});
