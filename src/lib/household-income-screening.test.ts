import { expect, it } from "vitest";
import { householdIncomeScreening } from "./household-income-screening";

it("matches the provided ZIP and size without claiming household income or Turnkey eligibility", () => {
  const result = householdIncomeScreening("01801", "Woburn", 2);
  expect(result.qualification).toBe("unconfirmed");
  expect(result.zipScreening.status).toBe("qualified");
  expect(result.reference).toMatchObject({
    status: "matched",
    verification: "unverified",
    range: { lower: 70074, upper: 109700 },
  });
  expect(result.reason).toContain("Actual household income");
});
it("keeps missing ZIP coverage distinct from ineligibility", () => {
  const result = householdIncomeScreening("01824", "Chelmsford", 2);
  expect(result.qualification).toBe("unconfirmed");
  expect(result.reference.range).toBeNull();
  expect(result.zipScreening.status).toBe("not_qualified");
  expect(result.reason).toContain("program eligibility has not been determined");
});
it("does not infer household size or extrapolate unsupported sizes", () => {
  expect(householdIncomeScreening("01801", "Woburn")).toMatchObject({
    householdSize: null,
    reference: { range: null, status: "missing_size" },
    zipScreening: { status: "qualified" },
  });
  const large = householdIncomeScreening("01801", "Woburn", 9);
  expect(large.reference.status).toBe("unsupported_size");
  expect(large.qualification).toBe("unconfirmed");
});
it("withholds ranges for conflicting or review-flagged locations", () => {
  for (const [zip, town] of [
    ["01801", "Lowell"],
    ["01054", "Everett"],
  ]) {
    const result = householdIncomeScreening(zip!, town!, 2);
    expect(result.reference.range).toBeNull();
    expect(result.reference.status).toBe("review_required");
    expect(result.zipScreening.status).toBe("review_required");
  }
});

it("uses ZIP coverage even without a household size and normalizes ZIP+4", () => {
  const missing = householdIncomeScreening("01824", "Chelmsford");
  expect(missing.zipScreening.status).toBe("not_qualified");
  expect(missing.reason).toContain("not in the supplied reference");
  expect(householdIncomeScreening("01801-1234", "Woburn").zipScreening.status).toBe("qualified");
  expect(householdIncomeScreening("", "Woburn").zipScreening.status).toBe("not_qualified");
});
