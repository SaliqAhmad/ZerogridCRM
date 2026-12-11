import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { refreshLeadQueries } from "@/lib/lead-query-refresh";
import {
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  FileSpreadsheet,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";

import {
  exportLeads,
  importLeads,
  previewCsvImport,
  type CsvPreviewResult,
  type ImportResult,
} from "@/lib/leads.functions";
import { CSV_HEADERS, CSV_MAX_ROWS, toCsv } from "@/lib/lead-import";
import { countLabel } from "@/lib/count-label";
import { userErrorMessage } from "@/lib/user-error";
import type { LeadStatus, ServiceType } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function downloadCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export type LeadFilters = {
  mode?: "pipeline" | "inbox" | "all";
  inboxTab?: "pending" | "archived" | "all";
  search?: string;
  status?: LeadStatus;
  serviceType?: ServiceType;
  owner?: string;
  installationStage?: string;
};

export function ExportLeadsButton({
  orgId,
  filters,
  buttonLabel = "Export",
}: {
  orgId: string;
  filters: LeadFilters;
  buttonLabel?: string;
}) {
  const run = useServerFn(exportLeads);
  const mutation = useMutation({
    mutationFn: () => run({ data: { orgId, ...filters } }),
    onSuccess: ({ csv, count }) => {
      downloadCsv(`zerogrid-leads-${new Date().toISOString().slice(0, 10)}.csv`, csv);
      toast.success(`Exported ${count} ${countLabel(count, "lead")}`);
    },
    onError: () => toast.error("Could not export leads"),
  });
  return (
    <Button variant="outline" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
      <Download className="mr-2 h-4 w-4" />
      {mutation.isPending ? "Exporting…" : buttonLabel}
    </Button>
  );
}

export function ImportLeadsDialog({
  orgId,
  buttonLabel = "Import CSV",
  title = "Import Leads from CSV",
  defaultSource = "crm-import",
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  orgId: string;
  buttonLabel?: string;
  title?: string;
  defaultSource?: "crm-import" | "pre-lead";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [file, setFile] = useState<File | null>(null);
  const [fileText, setFileText] = useState<string>("");
  const [step, setStep] = useState<"upload" | "preview" | "complete">("upload");
  const [preview, setPreview] = useState<CsvPreviewResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const queryClient = useQueryClient();
  const intake = defaultSource === "pre-lead";

  const previewFn = useServerFn(previewCsvImport);
  const importFn = useServerFn(importLeads);

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose a CSV file to continue.");
      if (!file.name.toLowerCase().endsWith(".csv"))
        throw new Error("Choose a .csv file. Export the spreadsheet as CSV first if needed.");
      if (file.size > 2_000_000)
        throw new Error("This file is over 2 MB. Split it into smaller CSV files.");
      const text = await file.text();
      if (!text.trim()) throw new Error("This CSV is empty. Choose a file with at least one lead.");
      setFileText(text);
      return previewFn({ data: { orgId, csv: text, defaultSource } });
    },
    onSuccess: (data) => {
      importMutation.reset();
      setPreview(data);
      setStep("preview");
    },
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!fileText) throw new Error("Missing CSV data");
      const result = await importFn({ data: { orgId, csv: fileText, defaultSource } });
      return { result, orgId };
    },
    onSuccess: ({ result: r, orgId: importedOrgId }) => {
      setResult(r);
      setStep("complete");
      if (r.imported > 0) {
        void refreshLeadQueries(queryClient, importedOrgId, { kind: "import" });
        toast.success(`Imported ${r.imported} ${countLabel(r.imported, "lead")}`);
      }
    },
  });

  const busy = previewMutation.isPending || importMutation.isPending;
  const inlineError = step === "upload" ? previewMutation.error : importMutation.error;
  const resultIssues = [
    ...(result?.skipped ?? []).map((issue) => ({ ...issue, outcome: "Skipped" })),
    ...(result?.warnings ?? []).map((issue) => ({ ...issue, outcome: "Imported with a warning" })),
  ].sort((a, b) => a.row - b.row);

  const resetState = () => {
    previewMutation.reset();
    importMutation.reset();
    setFile(null);
    setFileText("");
    setStep("upload");
    setPreview(null);
    setResult(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        setOpen(o);
        if (!o) resetState();
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button variant="outline">
            <Upload className="mr-2 h-4 w-4" /> {buttonLabel}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className={step === "preview" ? "sm:max-w-4xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            {step === "upload" && title}
            {step === "preview" && "Review CSV import"}
            {step === "complete" && "Import results"}
          </DialogTitle>
          <DialogDescription>
            {step === "upload" &&
              `Upload a CSV with up to ${CSV_MAX_ROWS} rows to ${intake ? "Pre-Leads" : "Leads"}.`}
            {step === "preview" &&
              "Only rows marked Ready will be imported. Review the other rows before continuing."}
            {step === "complete" && "Review which rows were imported or skipped."}
          </DialogDescription>
        </DialogHeader>

        {step === "upload" && (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="csv-file">Choose CSV File</Label>
              <Input
                id="csv-file"
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(e) => {
                  previewMutation.reset();
                  setFile(e.target.files?.[0] ?? null);
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
              <span>Include a name and an email or phone for each lead.</span>
              <button
                type="button"
                className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                onClick={() =>
                  downloadCsv(
                    "zerogrid-leads-template.csv",
                    toCsv(CSV_HEADERS, [
                      [
                        "Marcus Sterling",
                        "marcus.sterling@example.com",
                        "(555) 234-5678",
                        "124 Elmwood Terrace, Austin TX",
                        "solar",
                        "new",
                        "referral",
                        "32000",
                        "Requested 12kW solar + battery backup inquiry",
                        "",
                        "initial_qualification",
                      ],
                      [
                        "Elena Rostova",
                        "elena.r@example.com",
                        "(555) 987-6543",
                        "88 Highland Park, Denver CO",
                        "hvac",
                        "qualified",
                        "referral",
                        "18500",
                        "Whole home heat pump conversion candidate",
                        "",
                        "assessment_booked",
                      ],
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Download Sample CSV Template
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              {intake
                ? "Imported rows appear in Households."
                : "Imported rows appear in Leads. Inquiry sources such as Website are saved as CRM Import to keep them in Leads."}{" "}
              Columns outside the template and recognized contact fields are ignored.
            </p>
          </div>
        )}

        {step === "preview" && preview && (
          <div className="space-y-4 py-2">
            {/* Summary statistics badges */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="rounded-lg border bg-muted/30 p-2.5">
                <span className="text-xs text-muted-foreground">Total Rows</span>
                <p className="text-xl font-bold">{preview.totalRows}</p>
              </div>
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2.5 text-emerald-900 dark:text-emerald-300">
                <span className="text-xs font-medium flex items-center justify-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Valid to Import
                </span>
                <p className="text-xl font-bold">{preview.validCount}</p>
              </div>
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-300">
                <span className="text-xs font-medium flex items-center justify-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" /> Duplicates Skipped
                </span>
                <p className="text-xl font-bold">{preview.duplicateCount}</p>
              </div>
              <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-2.5 text-rose-900 dark:text-rose-300">
                <span className="text-xs font-medium flex items-center justify-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" /> Errors
                </span>
                <p className="text-xl font-bold">{preview.invalidCount}</p>
              </div>
            </div>

            {/* Preview table */}
            <div className="max-h-72 overflow-y-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-16">Row #</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Service</TableHead>
                    {!intake && <TableHead>Stage</TableHead>}
                    <TableHead>Import check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.previewRows.map((r) => (
                    <TableRow
                      key={r.rowNumber}
                      className={
                        !r.isValid
                          ? r.isDuplicate
                            ? "bg-amber-500/5 text-amber-950 dark:text-amber-200"
                            : "bg-rose-500/5 text-rose-950 dark:text-rose-200"
                          : ""
                      }
                    >
                      <TableCell className="font-mono text-xs">{r.rowNumber}</TableCell>
                      <TableCell className="font-medium text-xs">{r.data["name"] || "—"}</TableCell>
                      <TableCell className="text-xs">
                        {r.data["email"] || r.data["phone"] || "—"}
                      </TableCell>
                      <TableCell className="capitalize text-xs">
                        {r.data["service_type"] || "solar"}
                      </TableCell>
                      {!intake && (
                        <TableCell className="capitalize text-xs">
                          {r.data["installation_stage"] ? (
                            <Badge variant="outline" className="text-[10px] py-0">
                              {r.data["installation_stage"].replace(/_/g, " ")}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">Not Started</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-xs">
                        {r.isValid ? (
                          <Badge
                            variant="secondary"
                            className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[10px]"
                          >
                            Ready
                          </Badge>
                        ) : r.isDuplicate ? (
                          <span className="block min-w-40 whitespace-normal text-sm text-foreground">
                            {r.error}
                          </span>
                        ) : (
                          <span className="block min-w-40 whitespace-normal text-sm text-foreground">
                            {r.error}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {step === "complete" && result && (
          <div className="space-y-4 py-2">
            <div
              className={`rounded-xl border p-4 text-center ${result.imported === 0 ? "border-destructive/30 bg-destructive/5" : resultIssues.length ? "border-border bg-muted" : "border-emerald-500/25 bg-emerald-500/10"}`}
            >
              {result.imported === 0 ? (
                <AlertCircle aria-hidden="true" className="mx-auto mb-2 size-8 text-destructive" />
              ) : resultIssues.length ? (
                <AlertTriangle
                  aria-hidden="true"
                  className="mx-auto mb-2 size-8 text-muted-foreground"
                />
              ) : (
                <CheckCircle2
                  aria-hidden="true"
                  className="mx-auto mb-2 size-8 text-emerald-600 dark:text-emerald-400"
                />
              )}
              <h4 className="text-lg font-semibold">
                {result.imported === 0
                  ? "No leads imported"
                  : `Imported ${result.imported} ${countLabel(result.imported, "lead")}`}
              </h4>
              <p className="mt-1 text-sm text-muted-foreground">
                {result.skipped.length > 0
                  ? `${result.skipped.length} ${countLabel(result.skipped.length, "row")} skipped. See the reason for each row below.`
                  : resultIssues.length
                    ? "Some imported rows need a follow-up. See the details below."
                    : "All rows were imported."}
              </p>
            </div>

            {resultIssues.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">Rows to review</h4>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadCsv(
                        "zerogrid-import-report.csv",
                        toCsv(
                          ["Row", "Result", "What to check"],
                          resultIssues.map(({ row, outcome, reason }) => [row, outcome, reason]),
                        ),
                      )
                    }
                  >
                    <Download aria-hidden="true" /> Download report
                  </Button>
                </div>
                <ul className="max-h-44 divide-y overflow-y-auto rounded-md border border-border px-3 text-sm">
                  {resultIssues.map((s) => (
                    <li key={s.row} className="grid gap-0.5 py-2">
                      <span className="font-medium text-foreground">
                        Row {s.row} · {s.outcome}
                      </span>
                      <span className="text-muted-foreground">{s.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {step !== "complete" && inlineError && (
          <p
            role="alert"
            className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
            {userErrorMessage(
              inlineError,
              step === "upload"
                ? "We couldn’t review this CSV. Check the file and try again."
                : "We couldn’t finish the import. Try again. Any leads already saved will be skipped.",
            )}
          </p>
        )}

        <DialogFooter className="flex items-center justify-between sm:justify-between w-full">
          {step === "upload" && (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => previewMutation.mutate()}
                disabled={!file || previewMutation.isPending}
              >
                {previewMutation.isPending ? "Analyzing CSV…" : "Preview & Validate"}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </>
          )}

          {step === "preview" && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setStep("upload")}>
                <ArrowLeft className="mr-2 h-4 w-4" /> Back
              </Button>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => importMutation.mutate()}
                  disabled={!preview || preview.validCount === 0 || importMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {importMutation.isPending
                    ? "Importing Leads…"
                    : `Import ${preview?.validCount ?? 0} ${countLabel(preview?.validCount ?? 0, "lead")}`}
                </Button>
              </div>
            </>
          )}

          {step === "complete" && (
            <Button className="w-full" onClick={() => setOpen(false)}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
