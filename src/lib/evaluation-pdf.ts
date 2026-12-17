import { formatBusinessDate } from "@/lib/crm-time";
import type { EstimateVersion, SavedEvaluationVersion } from "./household-estimates";
import type { AutomaticPayload, Range } from "./automatic-evaluation";
import type { Settings } from "./proposals/types";
import { retailFromCost } from "./proposals/pricing";

type PdfData = Pick<
  AutomaticPayload,
  "property" | "area" | "reportedHeating" | "missing" | "assumptions"
> & {
  rates: { periods: string };
  pricing?: { marginPct: number; laborRate: number };
  financialAdjustments?: { verifiedIncentives: number; netInvestment: number };
  reference: { version: string; count: number };
  options: Pick<
    AutomaticPayload["options"][number],
    | "id"
    | "name"
    | "applicability"
    | "installedCost"
    | "annualSavings"
    | "annualBaseline"
    | "annualProposed"
    | "payback"
    | "items"
    | "catalogSubtotal"
    | "allowance"
    | "assumptions"
  >[];
};

export async function downloadManualEvaluationPdf(
  version: EstimateVersion,
  company: Settings["company"] | undefined,
) {
  const { inputs, results, property, pricing } = version.payload;
  const point = (value: number): Range => ({ low: value, typical: value, high: value });
  const document = await createEvaluationPdf(
    version,
    {
      property,
      area: null,
      reportedHeating: inputs.existingHeating ?? null,
      missing: [],
      assumptions: [
        "Saved manual estimate using reviewer-supplied operating costs.",
        "Incentives included in net cost require the saved verification evidence.",
      ],
      rates: {
        periods: `Current cost source / ${inputs.currentCostSource}. Projected cost source / ${inputs.proposedCostSource}.`,
      },
      pricing: { marginPct: pricing.marginPct, laborRate: pricing.laborRate },
      financialAdjustments: {
        verifiedIncentives: results.verifiedIncentives,
        netInvestment: results.netInvestment,
      },
      reference: { version: version.payload.method, count: 0 },
      options: [
        {
          id: "manual",
          name: inputs.scope,
          applicability: "Saved manual estimate",
          installedCost: point(results.installedPrice),
          annualSavings: point(results.annualSavings),
          annualBaseline: point(inputs.currentAnnualCost),
          annualProposed: point(inputs.proposedAnnualCost),
          payback: results.simplePaybackYears == null ? null : point(results.simplePaybackYears),
          items: pricing.items,
          catalogSubtotal: results.equipment + results.labor,
          allowance: point(0),
          assumptions: [
            `Verified incentives / $${results.verifiedIncentives}. Net investment / $${results.netInvestment}. ${inputs.incentiveEvidence}`,
          ],
        },
      ],
    },
    company,
    "manual",
  );
  document.save(`property-estimate-v${version.version}.pdf`);
}

/** Direct PDF output avoids browser print headers and parent-page URLs. */
export async function createEvaluationPdf(
  version: SavedEvaluationVersion,
  payload: PdfData,
  company: Settings["company"] | undefined,
  optionId: string,
) {
  const option = payload.options.find((item) => item.id === optionId);
  if (!option) throw new Error("Choose a saved equipment option before exporting.");
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const ink = "#0c2417",
    muted = "#5a6e60",
    cream = "#f4f3ec",
    lime = "#c6f279",
    border = "#e2e1d7";
  const left = 40,
    right = 572,
    width = 532,
    bottom = 728;
  const clean = (value: string) =>
    value
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u00b7/g, " / ")
      .replace(/[\u2018\u2019]/g, "'");
  const money = (value: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    }).format(value);
  const range = (value: Range) =>
    value.low === value.high ? money(value.low) : `${money(value.low)} - ${money(value.high)}`;
  const companyName = company?.name || "ZeroGrid";
  const address = payload.property.properties.address || "Property estimate";
  doc.setProperties({
    title: `Property estimate - ${address}`,
    author: companyName,
    subject: "Preliminary heating system and installation estimate",
  });
  let y = 108;
  const fit = (value: string, size: number, maxWidth: number) => {
    doc.setFontSize(size);
    return Math.min(size, (size * maxWidth) / Math.max(maxWidth, doc.getTextWidth(value)));
  };
  const header = () => {
    doc.setFillColor(ink);
    doc.rect(0, 0, 612, 88, "F");
    doc.setFillColor(lime);
    doc.rect(0, 88, 612, 4, "F");
    doc.setFont("helvetica", "bold");
    doc.setTextColor(lime);
    doc.setFontSize(fit(clean(companyName), 24, 330));
    doc.text(clean(companyName), left, 35);
    doc.setFontSize(9);
    doc.setTextColor("#ffffff");
    doc.text("PRELIMINARY PROPERTY ESTIMATE", left, 55);
    const contact = [company?.phone, company?.email].filter(Boolean).join(" | ");
    if (contact) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(fit(contact, 8, 340));
      doc.text(contact, left, 72);
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`ESTIMATE ${version.household_id.slice(0, 8).toUpperCase()}`, right, 33, {
      align: "right",
    });
    doc.text(`Version ${version.version} | ${formatBusinessDate(version.created_at)}`, right, 49, {
      align: "right",
    });
    doc.text("Budget estimate / not a final quote", right, 66, { align: "right" });
  };
  const space = (height: number) => {
    if (y + height > bottom) {
      doc.addPage();
      header();
      y = 110;
    }
  };
  const text = (
    value: string,
    bold = false,
    size = 10,
    color = ink,
    maxWidth = width,
    x = left,
  ) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(clean(value), maxWidth) as string[];
    for (const line of lines) {
      space(size * 1.4 + 3);
      doc.setTextColor(color);
      doc.setFont("helvetica", bold ? "bold" : "normal");
      doc.setFontSize(size);
      doc.text(line, x, y + size);
      y += size * 1.4;
    }
    y += 5;
  };
  const heading = (value: string, description?: string) => {
    space(65);
    y += 13;
    text(value, true, 13);
    if (description) text(description, false, 8, muted);
    doc.setDrawColor(border);
    doc.line(left, y, right, y);
    y += 12;
  };
  const row = (label: string, value: string, emphasized = false) => {
    space(34);
    doc.setFillColor(emphasized ? ink : cream);
    doc.roundedRect(left, y, width, 29, 4, 4, "F");
    doc.setTextColor(emphasized ? "#ffffff" : muted);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(label, left + 11, y + 19);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(emphasized ? lime : ink);
    doc.setFontSize(fit(value, 10, 250));
    doc.text(value, right - 11, y + 19, { align: "right" });
    y += 34;
  };
  header();
  text(address, true, 20);
  text(
    [payload.property.properties.town, "MA", payload.property.properties.zip]
      .filter(Boolean)
      .join(" "),
    false,
    10,
    muted,
  );
  const facts = [
    payload.property.properties.useDescription,
    payload.area ? `${payload.area.value.toLocaleString()} sq ft` : null,
    payload.property.properties.yearBuilt ? `Built ${payload.property.properties.yearBuilt}` : null,
    version.payload.inputs.householdType === "unit" ? `Unit ${version.payload.inputs.unit}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
  if (facts) text(facts, false, 8, muted);
  if (payload.reportedHeating)
    text(
      `Recorded heating: ${payload.reportedHeating.fuel} / ${payload.reportedHeating.type}`,
      false,
      8,
      muted,
    );
  y += 8;
  const nameLines = doc.splitTextToSize(clean(option.name), width - 26) as string[];
  const optionHeight = 40 + nameLines.length * 16;
  space(optionHeight + 100);
  doc.setFillColor(cream);
  doc.roundedRect(left, y, width, optionHeight, 7, 7, "F");
  doc.setFillColor(lime);
  doc.roundedRect(left, y, 4, optionHeight, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(muted);
  doc.text("SELECTED HEATING SYSTEM", left + 13, y + 17);
  doc.setFontSize(13);
  doc.setTextColor(ink);
  doc.text(nameLines, left + 13, y + 36);
  y += optionHeight + 11;
  const cardWidth = option.annualSavings ? (width - 12) / 2 : width;
  const metricCard = (x: number, label: string, value: string, note: string, primary: boolean) => {
    doc.setFillColor(primary ? ink : lime);
    doc.roundedRect(x, y, cardWidth, 88, 7, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setTextColor(primary ? "#ffffff" : ink);
    doc.setFontSize(8);
    doc.text(label, x + 13, y + 20);
    doc.setFontSize(fit(value, 17, cardWidth - 26));
    doc.text(value, x + 13, y + 46);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(note, x + 13, y + 69);
  };
  metricCard(
    left,
    "ESTIMATED INSTALLATION",
    range(option.installedCost),
    "Equipment, labor and allowances / before incentives",
    true,
  );
  if (option.annualSavings)
    metricCard(
      left + cardWidth + 12,
      "ANNUAL SAVINGS / (EXTRA COST)",
      range(option.annualSavings),
      "Heating-only scenario / actual results may differ",
      false,
    );
  y += 100;
  if (option.annualBaseline) row("Current annual heating cost", range(option.annualBaseline));
  if (option.annualProposed) row("Projected annual heating cost", range(option.annualProposed));
  if (option.payback) row("Simple payback", `${option.payback.low} - ${option.payback.high} years`);
  heading(
    "Equipment and components",
    payload.pricing
      ? "Customer-facing equipment prices. Quantities remain subject to site confirmation."
      : "Saved equipment scope. Individual equipment prices were not recorded in this version.",
  );
  const quantityX = payload.pricing ? 390 : right - 10;
  const tableHeader = () => {
    space(28);
    doc.setFillColor(ink);
    doc.rect(left, y, width, 25, "F");
    doc.setFont("helvetica", "bold");
    doc.setTextColor("#ffffff");
    doc.setFontSize(8);
    doc.text("Equipment / model", left + 10, y + 16);
    doc.text("Qty", quantityX, y + 16, { align: "right" });
    if (payload.pricing) {
      doc.text("Unit price", 470, y + 16, { align: "right" });
      doc.text("Amount", right - 10, y + 16, { align: "right" });
    }
    y += 25;
  };
  tableHeader();
  option.items.forEach((item, index) => {
    const unit = payload.pricing
      ? (item.fixedPrice ?? retailFromCost(item.unitCost, payload.pricing.marginPct))
      : null;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(clean(item.name), payload.pricing ? 305 : 455) as string[];
    const height = Math.max(33, lines.length * 12 + 16);
    if (y + height > bottom) {
      doc.addPage();
      header();
      y = 110;
      tableHeader();
    }
    if (index % 2 === 0) {
      doc.setFillColor(cream);
      doc.rect(left, y, width, height, "F");
    }
    doc.setFont("helvetica", "normal");
    doc.setTextColor(ink);
    doc.setFontSize(9);
    doc.text(lines, left + 10, y + 17);
    doc.text(String(item.qty), quantityX, y + 17, { align: "right" });
    if (unit !== null) {
      doc.text(money(unit), 470, y + 17, { align: "right" });
      doc.setFont("helvetica", "bold");
      doc.text(money(unit * item.qty), right - 10, y + 17, { align: "right" });
    }
    y += height;
    doc.setDrawColor(border);
    doc.line(left, y, right, y);
  });
  if (payload.financialAdjustments && payload.financialAdjustments.verifiedIncentives > 0) {
    y += 12;
    row("Verified incentives", `-${money(payload.financialAdjustments.verifiedIncentives)}`);
    row("Estimated net investment", money(payload.financialAdjustments.netInvestment), true);
  }
  for (let page = 1; page <= doc.getNumberOfPages(); page++) {
    doc.setPage(page);
    doc.setDrawColor(border);
    doc.line(left, 748, right, 748);
    doc.setTextColor(muted);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(clean(companyName), left, 765);
    doc.text("Preliminary estimate / site verification required", 306, 765, { align: "center" });
    doc.text(`${page} / ${doc.getNumberOfPages()}`, right, 765, { align: "right" });
  }
  return doc;
}

export async function downloadEvaluationPdf(
  version: SavedEvaluationVersion,
  payload: PdfData,
  company: Settings["company"] | undefined,
  optionId: string,
) {
  const document = await createEvaluationPdf(version, payload, company, optionId);
  document.save(`property-estimate-v${version.version}.pdf`);
}
