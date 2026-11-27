import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import {
  calculateEstimate,
  type EstimateInputs,
  type EstimateVersion,
} from "@/lib/household-estimates";
import { normalizeParcelResponse } from "@/lib/parcels";
import { defaultProposalSettings } from "@/lib/proposals.server";
import type { LineItem } from "@/lib/proposals/types";
import { EvaluationDocument } from "./EvaluationDocument";

it("prints saved values and proposal branding without exposing income references or margins", () => {
  const settings = defaultProposalSettings();
  const [property] = normalizeParcelResponse({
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
        properties: { OBJECTID: 1, SITE_ADDR: "12 EXAMPLE ST", CITY: "LOWELL" },
      },
    ],
  }).collection.features;
  const inputs: EstimateInputs = {
    householdType: "unit",
    unit: "2",
    householdSize: 3,
    scope: "Ducted heat pump",
    currentAnnualCost: 2200,
    proposedAnnualCost: 2400,
    currentCostSource: "Prior bills",
    proposedCostSource: "Installer projection",
    incentiveMode: "none",
    incentiveAmount: 0,
    incentiveEvidence: "",
    items: [{ kind: "equipment", refId: "example", qty: 2, laborHours: 3 }],
  };
  const items: LineItem[] = [
    {
      uid: "item",
      name: "Example equipment",
      kind: "equipment",
      qty: 2,
      laborHours: 3,
      unitCost: 500,
      fixedPrice: 750,
    },
  ];
  const version: EstimateVersion = {
    id: "version",
    household_id: "household",
    version: 2,
    created_at: "2026-11-12T12:00:00Z",
    created_by: null,
    author: "Test",
    payload: {
      inputs,
      results: calculateEstimate(inputs, items, settings),
      property: property!,
      pricing: { items, marginPct: settings.marginPct, laborRate: settings.laborRate },
      method: "manual",
      pricingVersion: "internal fingerprint",
      incomeVersion: "internal reference",
      reference: {} as EstimateVersion["payload"]["reference"],
      propertyRetrievedAt: "2026-11-11T12:00:00Z",
    },
  };
  const html = renderToStaticMarkup(
    createElement(EvaluationDocument, {
      version,
      company: { ...settings.company, name: "Test Company" },
      documentRef: null,
    }),
  );
  expect(html).toContain("Preliminary Property Estimation");
  expect(html).toContain("document-header");
  expect(html).toContain("Test Company");
  expect(html).toContain("Version 2");
  expect(html).toContain("12 EXAMPLE ST");
  expect(html).toContain("Unit 2");
  expect(html).toContain("$1,500.00");
  expect(html).toContain("-$200.00");
  expect(html).not.toContain("internal fingerprint");
  expect(html).not.toContain("internal reference");
});
