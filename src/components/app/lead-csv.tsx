import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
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

function download(name: string, text: string) {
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
      download(`zerogrid-leads-${new Date().toISOString().slice(0, 10)}.csv`, csv);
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
}: {
  orgId: string;
  buttonLabel?: string;
  title?: string;
  defaultSource?: string;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileText, setFileText] = useState<string>("");
  const [step, setStep] = useState<"upload" | "preview" | "complete">("upload");
  const [preview, setPreview] = useState<CsvPreviewResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const queryClient = useQueryClient();

  const previewFn = useServerFn(previewCsvImport);
  const importFn = useServerFn(importLeads);

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Please choose a CSV file");
      if (file.size > 2_000_000) throw new Error("File is larger than 2 MB");
      const text = await file.text();
      setFileText(text);
      return previewFn({ data: { orgId, csv: text } });
    },
    onSuccess: (data) => {
      setPreview(data);
      setStep("preview");
    },
    onError: (e: Error) => toast.error(e.message || "Failed to parse CSV"),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!fileText) throw new Error("Missing CSV data");
      return importFn({ data: { orgId, csv: fileText, defaultSource } });
    },
    onSuccess: (r) => {
      setResult(r);
      setStep("complete");
      queryClient.invalidateQueries();
      toast.success(`Imported ${r.imported} ${countLabel(r.imported, "lead")}`);
    },
    onError: (e: Error) => toast.error(e.message || "Import failed"),
  });

  const resetState = () => {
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
        setOpen(o);
        if (!o) resetState();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="mr-2 h-4 w-4" /> {buttonLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className={step === "preview" ? "sm:max-w-4xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            {step === "upload" && title}
            {step === "preview" && "Pre-Import Preview & Validation"}
            {step === "complete" && "Import Finished"}
          </DialogTitle>
          <DialogDescription>
            {step === "upload" &&
              `Upload up to ${CSV_MAX_ROWS} rows. Verify columns and check duplicate detection before finalizing.`}
            {step === "preview" &&
              "Review valid rows, duplicate matches, and any syntax errors before writing to the database."}
            {step === "complete" && "Leads have been processed into your organization's pipeline."}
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
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
              <span>Required: Name and Email or Phone</span>
              <button
                type="button"
                className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                onClick={() =>
                  download(
                    "zerogrid-leads-template.csv",
                    toCsv(CSV_HEADERS, [
                      [
                        "Marcus Sterling",
                        "marcus.sterling@example.com",
                        "(555) 234-5678",
                        "124 Elmwood Terrace, Austin TX",
                        "solar",
                        "new",
                        "website",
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
                        "heat-pump",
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
                    <TableHead>Stage</TableHead>
                    <TableHead>Status</TableHead>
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
                      <TableCell className="capitalize text-xs">
                        {r.data["installation_stage"] ? (
                          <Badge variant="outline" className="text-[10px] py-0">
                            {r.data["installation_stage"].replace(/_/g, " ")}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">Not Started</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.isValid ? (
                          <Badge
                            variant="secondary"
                            className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-[10px]"
                          >
                            Ready
                          </Badge>
                        ) : r.isDuplicate ? (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                            {r.error}
                          </span>
                        ) : (
                          <span className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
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
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400 mb-2" />
              <h4 className="font-semibold text-lg text-emerald-950 dark:text-emerald-200">
                Successfully Imported {result.imported} Leads
              </h4>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
                {result.skipped.length > 0
                  ? `${result.skipped.length} rows were skipped due to duplicate detection or validation errors.`
                  : "All parsed leads were cleanly added to your pipeline."}
              </p>
            </div>

            {result.skipped.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Skipped Row Details:</Label>
                <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-3 text-xs">
                  {result.skipped.map((s) => (
                    <li key={s.row} className="flex items-center gap-2">
                      <span className="font-medium text-foreground">Row {s.row}:</span>
                      <span className="text-muted-foreground">{s.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex items-center justify-between sm:justify-between w-full">
          {step === "upload" && (
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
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
              <Button variant="outline" onClick={() => setStep("upload")}>
                <ArrowLeft className="mr-2 h-4 w-4" /> Back
              </Button>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => importMutation.mutate()}
                  disabled={!preview || preview.validCount === 0 || importMutation.isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {importMutation.isPending
                    ? "Importing Leads…"
                    : `Confirm Import (${preview?.validCount ?? 0} leads)`}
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
