import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AutomaticResult } from "./automatic-evaluation";
import { buildAutomaticEvaluation } from "@/lib/automatic-evaluation";
import { EQUIPMENT } from "@/lib/proposals/catalog-data.server";
import { defaultProposalSettings } from "@/lib/proposals.server";
import { normalizeParcelResponse } from "@/lib/parcels";
import type { SavedEvaluationVersion } from "@/lib/household-estimates";

vi.mock("./household-estimates", () => ({ VersionOverview: () => null }));
vi.mock("@/lib/automatic-evaluation.functions", () => ({
  generateAutomaticEvaluation: vi.fn(),
  getAutomaticEvaluationHistory: vi.fn(),
}));
vi.mock("@/lib/household-estimates.functions", () => ({ getEstimateOptions: vi.fn() }));

it("does not load the PDF module when the estimate screen loads", async () => {
  vi.resetModules();
  const loadPdfModule = vi.fn(() => ({ downloadEvaluationPdf: vi.fn() }));
  vi.doMock("@/lib/evaluation-pdf", loadPdfModule);
  try {
    await import("./automatic-evaluation");
    expect(loadPdfModule).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock("@/lib/evaluation-pdf");
    vi.resetModules();
  }
});

it("renders available ranges and exports a structured PDF without browser headers", async () => {
  const property = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-71, 42],
              [-71, 43],
              [-72, 43],
              [-71, 42],
            ],
          ],
        },
        properties: {
          OBJECTID: 1,
          TOWN_ID: 56,
          USE_CODE: "101",
          SITE_ADDR: "12 EXAMPLE ST",
          CITY: "CHELMSFORD",
        },
      },
    ],
  }).collection.features[0]!;
  const settings = defaultProposalSettings();
  const payload = {
    ...buildAutomaticEvaluation(
      property,
      { status: "unavailable" },
      { equipment: EQUIPMENT, costOverrides: {}, addons: [] },
      settings,
      {
        version: "reference-v1",
        source: "https://example.com/reference",
        sha256: "reference",
        scope: "fixture",
        rows: [],
      },
      "2026-11-12T00:00:00Z",
    ),
    pricingVersion: "internal-price-fingerprint",
  };
  payload.options = payload.options.slice(0, 1);
  payload.options[0]!.annualSavings = { low: -150, typical: 0, high: 300 };
  const version: SavedEvaluationVersion = {
    id: "version",
    household_id: "household",
    version: 3,
    created_at: "2026-11-12T00:00:00Z",
    created_by: null,
    author: "Test",
    payload,
  };
  const html = renderToStaticMarkup(
    createElement(AutomaticResult, {
      version,
      payload,
      company: { ...settings.company, name: "Test Company" },
    }),
  );
  expect(html).toContain("Saved screening");
  expect(html).toContain("-$150");
  expect(html).toContain("$300");
  expect(html).toContain("Some scenarios increase operating costs");
  expect(html).toContain("Review &amp; export PDF");
  expect(html).toContain("Estimate highlights");
  expect(html).toContain("Income &amp; ZIP screening");
  expect(html).toContain("ZIP unavailable - screening incomplete");

  expect(html).toContain("Seasonal COP sensitivity");
  expect(html).not.toContain("internal-price-fingerprint");
  const { createEvaluationPdf } = await import("@/lib/evaluation-pdf");
  const pdf = await createEvaluationPdf(
    version,
    payload,
    { ...settings.company, name: "Test Company" },
    payload.options[0]!.id,
  );
  const content = pdf.output();
  expect(content).toContain("PRELIMINARY PROPERTY ESTIMATE");
  expect(content).toContain("Unit price");
  expect(content).toContain("Equipment and components");
  expect(content).toContain("ESTIMATED INSTALLATION");
  expect(content).not.toContain("Installation cost breakdown");
  expect(content).not.toContain("Confirm before a final proposal");
  expect(content).not.toContain("Estimate basis");
  expect(content).toContain("Test Company");
  expect(content).not.toContain("localhost");
  expect(pdf.getNumberOfPages()).toBeGreaterThan(0);
  await expect(
    createEvaluationPdf(version, payload, settings.company, "missing-option"),
  ).rejects.toThrow("Choose a saved");
  // Also exercise the full package list, long names and multipage table flow.
  const longPayload = {
    ...payload,
    options: [
      {
        ...payload.options[0]!,
        items: Array.from({ length: 25 }, (_, i) => ({
          ...payload.options[0]!.items[0]!,
          uid: String(i),
          name: "Long equipment description with a manufacturer and model identifier requiring a second line",
          qty: 2,
        })),
      },
    ],
  };
  const longPdf = await createEvaluationPdf(
    version,
    longPayload,
    settings.company,
    longPayload.options[0]!.id,
  );
  expect(longPdf.getNumberOfPages()).toBeGreaterThan(1);
});
