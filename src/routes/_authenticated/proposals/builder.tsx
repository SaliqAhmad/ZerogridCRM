import { userErrorMessage } from "@/lib/user-error";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileCheck2,
  Home,
  Layers3,
  Leaf,
  Printer,
  RotateCcw,
  Save,
  ShieldAlert,
  UserRound,
  DollarSign,
  Briefcase,
  AlertCircle,
  Ellipsis,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SectionSelect } from "@/components/ui/section-select";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EquipmentBuilder } from "@/components/proposals/EquipmentBuilder";
import { IncentivesStep, Metric } from "@/components/proposals/IncentivesStep";
import { AgreementDocument } from "@/components/proposals/AgreementDocument";
import { financing, tierTotals, usd } from "@/lib/proposals/pricing";
import {
  hydrate,
  loadQuoteIntoStore,
  newNumber,
  resetQuote,
  retrySave,
  setQuote,
  setSettings,
  useStorageStatus,
  useStore,
} from "@/lib/proposals/store";
import { Feedback, WizardBoundary, WizardLoading } from "@/components/proposals/Feedback";
import { QuoteDocument } from "@/components/proposals/QuoteDocument";
import { EngineeringDraft } from "@/components/proposals/EngineeringDraft";
import { validateStep } from "@/lib/proposals/quote-validation";
import { useBrandedPrint } from "@/hooks/use-branded-print";
import {
  getProposalSettings,
  getProposalCatalog,
  getProposal,
  saveProposal,
  getLeadProposalContext,
} from "@/lib/proposals.functions";
import { useWorkspace, PageHeader } from "@/components/app/workspace";
import { cn } from "@/lib/utils";
import type { Quote } from "@/lib/proposals/types";

const searchSchema = z.object({
  leadId: z.string().optional().catch(undefined),
  proposalId: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/proposals/builder")({
  validateSearch: (search) => searchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Proposal Builder — ZeroGrid CRM" },
      {
        name: "description",
        content:
          "Guided 4-step HVAC proposal builder with Mass Save rebates and Massachusetts contracts.",
      },
      { property: "og:title", content: "Proposal Builder — ZeroGrid CRM" },
      {
        property: "og:description",
        content: "Compare system options and create your Massachusetts installation agreement.",
      },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <WizardBoundary>
      <ProposalBuilderPage />
    </WizardBoundary>
  ),
  pendingComponent: WizardLoading,
});

const steps = [
  { label: "Customer", subtitle: "Project & Homeowner", icon: UserRound },
  { label: "Equipment", subtitle: "Catalog & Margins", icon: Layers3 },
  { label: "Incentives & Options", subtitle: "Mass Save & Loan", icon: Leaf },
  { label: "Review & Contract", subtitle: "MA Agreement & PDF", icon: FileCheck2 },
];

function ProposalBuilderPage() {
  const { leadId, proposalId } = Route.useSearch();
  const { activeOrg, hasPermission, session } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fetchSettings = useServerFn(getProposalSettings);
  const fetchCatalog = useServerFn(getProposalCatalog);
  const fetchExistingQuote = useServerFn(getProposal);
  const fetchLeadContext = useServerFn(getLeadProposalContext);
  const persistProposal = useServerFn(saveProposal);

  const canCreate = hasPermission("proposals.create");
  const [engineeringLead, setEngineeringLead] = useState<string | null>(null);

  // Load server-side proposal settings and catalog
  const { data: serverSettings, error: settingsError } = useQuery({
    queryKey: ["proposal-settings", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return null;
      return fetchSettings({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
    staleTime: 60_000,
  });

  const { data: catalogData, error: catalogError } = useQuery({
    queryKey: ["proposal-catalog", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return null;
      return fetchCatalog({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
    staleTime: 60_000,
  });

  // Load existing quote if proposalId is provided
  const { data: existingQuote, isLoading: loadingQuote } = useQuery({
    queryKey: ["proposal-detail", activeOrg?.org_id, proposalId],
    queryFn: async () => {
      if (!activeOrg?.org_id || !proposalId) return null;
      return fetchExistingQuote({ data: { orgId: activeOrg.org_id, proposalId } });
    },
    enabled: Boolean(activeOrg?.org_id && proposalId),
    staleTime: 30_000,
  });

  // Load lead context if leadId is provided
  const {
    data: leadContext,
    isPending: loadingLead,
    error: leadError,
  } = useQuery({
    queryKey: ["lead-proposal-context", activeOrg?.org_id, leadId],
    queryFn: async () => {
      if (!activeOrg?.org_id || !leadId) return null;
      return fetchLeadContext({ data: { orgId: activeOrg.org_id, leadId } });
    },
    enabled: Boolean(activeOrg?.org_id && leadId && !proposalId),
    staleTime: 30_000,
  });

  // Hydrate store on mount or when data arrives
  const initialized = useRef("");
  useEffect(() => {
    if (serverSettings) setSettings(() => serverSettings);
  }, [serverSettings]);
  useEffect(() => {
    if (!serverSettings || !catalogData) return;
    if (existingQuote) {
      const identity = `${activeOrg?.org_id}:proposal:${existingQuote.id}`;
      if (initialized.current === identity) return;
      initialized.current = identity;
      hydrate(serverSettings ?? undefined, existingQuote);
      loadQuoteIntoStore(existingQuote, serverSettings ?? undefined);
    } else if (!proposalId && leadContext && !leadContext.proposalError) {
      const identity = `${activeOrg?.org_id}:${leadContext.id}`;
      if (initialized.current !== identity) {
        hydrate(serverSettings ?? undefined);
        resetQuote(newNumber());
        setQuote((q) => ({
          ...q,
          tiers: q.tiers.map((tier) => ({
            ...tier,
            items: tier.items.map((item) => {
              const equipment = catalogData.equipment.find((e) => e.id === item.refId);
              const addon = catalogData.addons.find((a) => a.id === item.refId);
              return {
                ...item,
                unitCost:
                  item.kind === "equipment" && equipment
                    ? (catalogData.costOverrides[equipment.id] ?? equipment.cost)
                    : (addon?.cost ?? item.unitCost),
              };
            }),
          })),
        }));
        initialized.current = identity;
      } else return;
      if (leadContext) {
        setQuote((q) => ({
          ...q,
          leadId: leadContext.id,
          customer: {
            name: leadContext.name || q.customer.name,
            address: leadContext.address || q.customer.address,
            city: q.customer.city,
            phone: leadContext.phone || q.customer.phone,
            email: leadContext.email || q.customer.email,
          },
          notes: leadContext.notes ? `Lead notes: ${leadContext.notes}` : q.notes,
        }));
      }
    }
  }, [existingQuote, serverSettings, catalogData, leadContext, proposalId, activeOrg?.org_id]);

  // Set default rep name if available
  useEffect(() => {
    if (session?.fullName) {
      setSettings((s) => ({
        ...s,
        rep: {
          name: s.rep.name || session.fullName,
          email: s.rep.email || session.email,
          phone: s.rep.phone || "",
        },
      }));
    }
  }, [session, serverSettings]);

  const { quote, settings } = useStore();
  const [activeId, setActiveId] = useState("");
  const [validationStep, setValidationStep] = useState<number | null>(null);
  const [printKind, setPrintKind] = useState<"quote" | "agreement">("agreement");
  const [saveSuccessMessage, setSaveSuccessMessage] = useState("");

  const { ready, error: storageError } = useStorageStatus();
  const { print, printing, printError } = useBrandedPrint();

  const errors = validationStep === null ? {} : validateStep(quote, settings, validationStep);
  const setError = (_message: string) => setValidationStep(null);
  const step = Math.min(3, Math.max(0, quote.wizardStep ?? 0));
  const tiers = quote.mode === "single" ? quote.tiers.slice(0, 1) : quote.tiers;
  const active = tiers.find((t) => t.id === activeId) ?? tiers[0];
  const selected =
    tiers.find((t) => t.id === quote.selectedTierId) ??
    (quote.mode === "single" ? tiers[0] : undefined);
  const tier = (step >= 2 ? selected : undefined) ?? active;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!activeOrg?.org_id) throw new Error("No organization selected");
      return persistProposal({
        data: {
          orgId: activeOrg.org_id,
          quote: quote as unknown as Record<string, unknown>,
        },
      });
    },
    onSuccess: (saved: Quote) => {
      queryClient.invalidateQueries({ queryKey: ["org-proposals", activeOrg?.org_id] });
      if (saved.leadId)
        void queryClient.invalidateQueries({ queryKey: ["lead", activeOrg?.org_id, saved.leadId] });
      setSaveSuccessMessage(`Proposal ${saved.number} saved successfully!`);
      setTimeout(() => setSaveSuccessMessage(""), 5000);
      setQuote((q) => ({
        ...q,
        ...(saved.id ? { id: saved.id } : {}),
        number: saved.number,
      }));
    },
  });

  if (
    !proposalId &&
    (!leadId || leadError || (!loadingLead && (!leadContext || leadContext.proposalError)))
  )
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-8">
        <h1 className="text-2xl font-semibold">Create a proposal from a lead</h1>
        <p className="text-muted-foreground">
          {leadError?.message ??
            leadContext?.proposalError ??
            "Choose a converted lead at its configured proposal creation stage."}
        </p>
        <Button asChild>
          <Link to="/leads">Choose lead</Link>
        </Button>
      </div>
    );
  if (settingsError || catalogError)
    return (
      <div className="p-8">
        <Feedback kind="error" title="Pricing is unavailable">
          Refresh to load current customer prices before editing this proposal.
        </Feedback>
      </div>
    );
  if (!serverSettings || !catalogData || !ready || loadingQuote || (!proposalId && loadingLead))
    return <WizardLoading />;
  if (proposalId && !existingQuote) return <p className="p-8">This proposal is unavailable.</p>;
  if ((!proposalId && quote.leadId !== leadId) || (existingQuote && quote.id !== existingQuote.id))
    return <WizardLoading />;
  if (!tier || !active)
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <Feedback
          title="No system options in this proposal"
          action="Start a new proposal"
          onAction={resetQuote}
        >
          Create a fresh proposal to add equipment and compare your options.
        </Feedback>
      </main>
    );

  const totals = tierTotals(tier, settings);
  const payment = financing(quote, totals.subtotal, settings);
  const scrollToStep = () => document.getElementById("workspace-content")?.scrollTo({ top: 0 });

  const move = (next: number) => {
    if (next > step) {
      const result = validateStep(quote, settings, next - 1);
      setValidationStep(next - 1);
      if (Object.keys(result).length) {
        scrollToStep();
        return;
      }
    }
    setError("");
    setQuote((q) => ({ ...q, wizardStep: next }));
    scrollToStep();
  };

  const exportDocument = (kind: "quote" | "agreement") => {
    const check = kind === "quote" ? 1 : 3;
    setValidationStep(check);
    if (Object.keys(validateStep(quote, settings, check)).length) {
      scrollToStep();
      return;
    }
    setPrintKind(kind);
    void print(kind);
  };

  const customer = quote.customer;

  if (
    canCreate &&
    !proposalId &&
    leadId &&
    engineeringLead === leadId &&
    leadContext &&
    !leadContext.proposalError
  ) {
    return (
      <div>
        <PageHeader
          title="Proposal Builder"
          description="Internal Manual J and equipment review"
          action={
            <Button type="button" variant="outline" onClick={() => setEngineeringLead(null)}>
              Back to manual builder
            </Button>
          }
        />
        <div className="p-4 md:p-6">
          <EngineeringDraft
            key={`${activeOrg.org_id}:${leadId}`}
            orgId={activeOrg.org_id}
            leadId={leadId}
            leadAddress={leadContext.address}
          />
        </div>
      </div>
    );
  }

  const manualJ = canCreate &&
    !proposalId &&
    leadId &&
    leadContext &&
    !leadContext.proposalError && (
      <Button type="button" variant="outline" onClick={() => setEngineeringLead(leadId)}>
        Generate from Manual J
      </Button>
    );
  const chooseLead = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        if (confirm("Start a new proposal? This replaces the current draft.")) {
          void navigate({ to: "/leads" });
        }
      }}
    >
      <RotateCcw className="size-4" aria-hidden="true" />
      Choose another lead
    </Button>
  );
  const printAgreement = (
    <Button
      variant="outline"
      size="sm"
      disabled={printing}
      onClick={() => exportDocument("agreement")}
      className="gap-1.5"
    >
      <Printer className="size-4" aria-hidden="true" />
      {printing ? "Preparing…" : "Print Agreement"}
    </Button>
  );

  return (
    <div className={`wizard-print-${printKind}`}>
      {/* CRM PageHeader */}
      <PageHeader
        title={quote.number ? `Proposal ${quote.number}` : "Proposal Builder"}
        description={
          quote.leadId ? "Connected to CRM Lead" : "Massachusetts heat pump & hybrid quote"
        }
        action={
          <div className="no-print flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {canCreate && (
              <Button
                size="sm"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
                className="min-h-11 gap-1.5 sm:min-h-9"
              >
                <Save className="size-4" />
                {saveMutation.isPending ? "Saving…" : "Save Proposal"}
              </Button>
            )}
            <div className="hidden flex-wrap items-center gap-2 sm:flex">
              {manualJ}
              {chooseLead}
              {printAgreement}
            </div>
            <div className="sm:hidden">
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" className="min-h-11">
                    More actions <Ellipsis className="size-4" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  aria-label="Proposal actions"
                  className="grid w-max max-w-[calc(100vw-2rem)] gap-1 p-1.5 motion-reduce:animate-none [&>button]:min-h-11 [&>button]:justify-start"
                >
                  {manualJ && <PopoverClose asChild>{manualJ}</PopoverClose>}
                  <PopoverClose asChild>{chooseLead}</PopoverClose>
                  <PopoverClose asChild>{printAgreement}</PopoverClose>
                </PopoverContent>
              </Popover>
            </div>
            {saveSuccessMessage && (
              <span
                role="status"
                className="flex items-center gap-1.5 text-xs font-semibold text-success"
              >
                <Check className="size-4" aria-hidden="true" />
                {saveSuccessMessage}
              </span>
            )}
          </div>
        }
      />

      <div className="space-y-3 p-4 sm:space-y-6 md:p-8">
        {/* Navigation Breadcrumb Row */}
        <div className="no-print flex items-center justify-between">
          <Link
            to="/proposals"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to All Proposals
          </Link>
        </div>

        {/* Stepper Card */}
        <SectionSelect
          label="Proposal step"
          value={String(step)}
          onChange={(value) => move(Number(value))}
          className="no-print sm:hidden"
        >
          {steps.map(({ label }, index) => (
            <option key={label} value={index}>
              Step {index + 1} of {steps.length} · {label}
            </option>
          ))}
        </SectionSelect>
        <Card className="no-print hidden bg-card shadow-xs sm:block">
          <CardContent className="p-2 sm:p-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {steps.map((s, i) => (
                <button
                  key={s.label}
                  type="button"
                  aria-current={step === i ? "step" : undefined}
                  onClick={() => move(i)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-all cursor-pointer",
                    step === i
                      ? "bg-brand text-brand-soft shadow-xs"
                      : i < step
                        ? "bg-secondary/60 text-foreground hover:bg-secondary"
                        : "text-muted-foreground hover:bg-muted/50",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
                      step === i
                        ? "bg-brand-soft text-brand"
                        : i < step
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {i < step ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{s.label}</p>
                    <p
                      className={cn(
                        "text-[10px] truncate",
                        step === i ? "text-brand-soft/80" : "text-muted-foreground",
                      )}
                    >
                      {s.subtitle}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Main Content Area */}
        <div className="no-print space-y-4 empty:hidden">
          {!canCreate && (
            <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-semibold">View-Only Proposal Access</p>
                <p>
                  You are currently viewing this proposal in read-only mode. Generating, saving, and
                  modifying proposals requires proposal authorization from your administrator.
                </p>
              </div>
            </div>
          )}

          {storageError && (
            <Feedback
              kind="error"
              title="Device saving needs attention"
              action="Retry saving"
              onAction={retrySave}
            >
              {storageError}
            </Feedback>
          )}
          {Object.keys(errors).length > 0 && (
            <Feedback kind="error" title="A few details need attention">
              <ul className="list-disc space-y-1 pl-4">
                {Object.entries(errors).map(([key, message]) => (
                  <li key={key}>{message}</li>
                ))}
              </ul>
            </Feedback>
          )}
          {printing && (
            <Feedback kind="loading" title="Preparing your ZeroGrid document">
              Loading ZeroGrid typography and document assets before opening print.
            </Feedback>
          )}
          {saveMutation.isError && (
            <Feedback
              kind="error"
              title="Couldn’t save the proposal"
              action="Try again"
              onAction={() => saveMutation.mutate()}
            >
              {userErrorMessage(
                saveMutation.error,
                "We couldn’t save the proposal. Your edits are still here. Try again.",
              )}
            </Feedback>
          )}
          {printError && (
            <Feedback
              kind="error"
              title="Document not ready"
              action="Try again"
              onAction={() => exportDocument(printKind)}
            >
              {printError}
            </Feedback>
          )}
        </div>

        {/* Grid Layout: Main Step Work Area + Right Overview Rail */}
        <div className={step === 3 ? "" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]"}>
          <div className="min-w-0 space-y-6">
            {/* STEP 0: Customer & Project Details */}
            {step === 0 && (
              <div className="space-y-6">
                {/* Homeowner Card */}
                <Card className="bg-card shadow-xs">
                  <CardHeader>
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      <Home className="size-4 text-brand" />
                      Homeowner & Installation Address
                    </CardTitle>
                    <CardDescription>Client contact and job location information.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="cust-name" className="text-xs font-semibold">
                          Homeowner Name
                        </Label>
                        <Input
                          id="cust-name"
                          maxLength={100}
                          placeholder="John & Jane Doe"
                          value={customer.name}
                          onChange={(e) =>
                            setQuote((q) => ({
                              ...q,
                              customer: { ...q.customer, name: e.target.value },
                            }))
                          }
                        />
                        {errors["customer.name"] && (
                          <p className="text-xs text-destructive">{errors["customer.name"]}</p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="cust-phone" className="text-xs font-semibold">
                          Phone Number
                        </Label>
                        <Input
                          id="cust-phone"
                          type="tel"
                          maxLength={40}
                          placeholder="(781) 555-0199"
                          value={customer.phone}
                          onChange={(e) =>
                            setQuote((q) => ({
                              ...q,
                              customer: { ...q.customer, phone: e.target.value },
                            }))
                          }
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="cust-address" className="text-xs font-semibold">
                          Street Address
                        </Label>
                        <Input
                          id="cust-address"
                          maxLength={200}
                          placeholder="59 Cambridge Rd"
                          value={customer.address}
                          onChange={(e) =>
                            setQuote((q) => ({
                              ...q,
                              customer: { ...q.customer, address: e.target.value },
                            }))
                          }
                        />
                        {errors["customer.address"] && (
                          <p className="text-xs text-destructive">{errors["customer.address"]}</p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="cust-city" className="text-xs font-semibold">
                          City, State & ZIP
                        </Label>
                        <Input
                          id="cust-city"
                          maxLength={150}
                          placeholder="Woburn, MA 01801"
                          value={customer.city}
                          onChange={(e) =>
                            setQuote((q) => ({
                              ...q,
                              customer: { ...q.customer, city: e.target.value },
                            }))
                          }
                        />
                        {errors["customer.city"] && (
                          <p className="text-xs text-destructive">{errors["customer.city"]}</p>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="cust-email" className="text-xs font-semibold">
                          Email Address
                        </Label>
                        <Input
                          id="cust-email"
                          type="email"
                          maxLength={255}
                          placeholder="homeowner@example.com"
                          value={customer.email}
                          onChange={(e) =>
                            setQuote((q) => ({
                              ...q,
                              customer: { ...q.customer, email: e.target.value },
                            }))
                          }
                        />
                        {errors["customer.email"] && (
                          <p className="text-xs text-destructive">{errors["customer.email"]}</p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="cust-utility" className="text-xs font-semibold">
                          Massachusetts Electric / Gas Utility Provider
                        </Label>
                        <select
                          id="cust-utility"
                          className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                          value={quote.utilityProvider ?? ""}
                          onChange={(e) =>
                            setQuote((q) => ({ ...q, utilityProvider: e.target.value }))
                          }
                        >
                          <option value="">Select utility provider</option>
                          {[
                            "Eversource",
                            "National Grid",
                            "Unitil",
                            "Cape Light Compact",
                            "Liberty Utilities",
                            "Berkshire Gas",
                            "Other / Municipal utility",
                          ].map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Mass Save pre-qualification: confirm utility participation and homeowner
                      eligibility before submitting an application.
                    </p>
                  </CardContent>
                </Card>

                {/* Project Details Card */}
                <Card className="bg-card shadow-xs">
                  <CardHeader>
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      <Briefcase className="size-4 text-brand" />
                      Project Details
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="rep-name" className="text-xs font-semibold">
                          Sales Representative
                        </Label>
                        <Input
                          id="rep-name"
                          maxLength={100}
                          value={settings.rep.name}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              rep: { ...s.rep, name: e.target.value },
                            }))
                          }
                        />
                        {errors["rep"] && (
                          <p className="text-xs text-destructive">{errors["rep"]}</p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="quote-date" className="text-xs font-semibold">
                          Proposal Date
                        </Label>
                        <Input
                          id="quote-date"
                          type="date"
                          value={quote.date}
                          onChange={(e) => setQuote((q) => ({ ...q, date: e.target.value }))}
                        />
                        {errors["date"] && (
                          <p className="text-xs text-destructive">{errors["date"]}</p>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Quote Mode Card */}
                <Card className="bg-card shadow-xs">
                  <CardHeader>
                    <CardTitle className="text-base font-bold">
                      Proposal Presentation Mode
                    </CardTitle>
                    <CardDescription>
                      Choose between a single tailored system or a Good / Better / Best comparison.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(
                        [
                          [
                            "single",
                            "Quick Single Quote",
                            "One tailored system for direct agreement",
                          ],
                          [
                            "gbb",
                            "Good / Better / Best",
                            "Three options to compare efficiencies and rebates",
                          ],
                        ] as const
                      ).map(([mode, label, caption]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setActiveId("");
                            setQuote((q) => ({
                              ...q,
                              mode,
                              selectedTierId: mode === "single" ? (q.tiers[0]?.id ?? null) : null,
                            }));
                          }}
                          className={cn(
                            "flex items-start gap-3 rounded-xl border p-4 text-left transition-all cursor-pointer",
                            quote.mode === mode
                              ? "border-primary bg-secondary/40 ring-1 ring-primary shadow-xs"
                              : "border-border hover:bg-muted/40",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-5 shrink-0 place-items-center rounded-full border text-xs mt-0.5",
                              quote.mode === mode
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-muted-foreground/40",
                            )}
                          >
                            {quote.mode === mode && <Check className="size-3" />}
                          </span>
                          <div>
                            <p className="font-semibold text-sm text-foreground">{label}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{caption}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* STEP 1: Equipment & Scope Builder */}
            {step === 1 && (
              <Card className="bg-card shadow-xs">
                <CardContent className="p-6">
                  <EquipmentBuilder
                    tier={active}
                    activeId={active.id}
                    onTier={setActiveId}
                    availableEquipment={catalogData?.equipment}
                  />
                </CardContent>
              </Card>
            )}

            {/* STEP 2: Incentives, Financing & Decision */}
            {step === 2 && (
              <div className="space-y-6">
                <Card className="bg-card shadow-xs">
                  <CardContent className="p-6">
                    <IncentivesStep tier={active} onTier={setActiveId} />
                    <Button
                      variant="outline"
                      className="no-print mt-6 gap-2"
                      disabled={printing}
                      onClick={() => exportDocument("quote")}
                    >
                      <Printer className="size-4" />
                      {printing ? "Preparing document…" : "Print Quote Comparison"}
                    </Button>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* STEP 3: Review & Agreement Contract */}
            {step === 3 && (
              <div className="space-y-6">
                <div className="no-print grid gap-6 lg:grid-cols-[1fr_320px]">
                  <Card className="bg-card shadow-xs">
                    <CardHeader>
                      <CardTitle className="text-base font-bold flex items-center gap-2">
                        <CheckCircle2 className="size-4 text-success" />
                        Ready for Review · {tier.name}
                      </CardTitle>
                      <CardDescription>
                        Massachusetts Home Improvement Contract terms and dates.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="start-date" className="text-xs font-semibold">
                            Estimated Start Date
                          </Label>
                          <Input
                            id="start-date"
                            type="date"
                            value={quote.startDate ?? ""}
                            onChange={(e) => setQuote((q) => ({ ...q, startDate: e.target.value }))}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="completion-date" className="text-xs font-semibold">
                            Estimated Completion Date
                          </Label>
                          <Input
                            id="completion-date"
                            type="date"
                            min={quote.startDate}
                            value={quote.completionDate ?? ""}
                            onChange={(e) =>
                              setQuote((q) => ({ ...q, completionDate: e.target.value }))
                            }
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="deposit-pct" className="text-xs font-semibold">
                            Required Deposit (%)
                          </Label>
                          <Input
                            id="deposit-pct"
                            type="number"
                            min={0}
                            max={100}
                            value={quote.depositPct}
                            onChange={(e) =>
                              setQuote((q) => ({
                                ...q,
                                depositPct: Math.min(100, Math.max(0, Number(e.target.value))),
                              }))
                            }
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="quote-notes" className="text-xs font-semibold">
                            Notes / Exclusions
                          </Label>
                          <Input
                            id="quote-notes"
                            placeholder="e.g. Electrical service upgrade excluded"
                            value={quote.notes}
                            onChange={(e) => setQuote((q) => ({ ...q, notes: e.target.value }))}
                          />
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Massachusetts 3-day right to cancel disclosure and cancellation notice form
                        are included in the contract below.
                      </p>
                    </CardContent>
                  </Card>

                  {/* Payment Summary Box */}
                  <Card className="bg-card shadow-xs">
                    <CardHeader>
                      <CardTitle className="text-base font-bold">Payment Summary</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <Metric label="Contract Price" value={usd(totals.subtotal, true)} />
                      <Metric
                        label={`Deposit (${quote.depositPct}%)`}
                        value={usd(payment.deposit, true)}
                      />
                      <Metric label="Amount Financed" value={usd(payment.financed, true)} />
                      <Metric
                        label="Due at Completion"
                        value={usd(payment.dueAtCompletion, true)}
                      />
                      {payment.monthly > 0 && (
                        <Metric
                          label="Monthly Payment"
                          value={`${usd(payment.monthly, true)}/mo`}
                        />
                      )}
                      <div className="pt-3 space-y-2">
                        <Button
                          className="w-full gap-2 bg-brand text-brand-soft hover:bg-brand/90"
                          disabled={printing}
                          onClick={() => exportDocument("agreement")}
                        >
                          <Printer className="size-4" />
                          {printing ? "Preparing Print…" : "Save as PDF / Print"}
                        </Button>
                        {canCreate && (
                          <Button
                            variant="outline"
                            className="w-full gap-2"
                            disabled={saveMutation.isPending}
                            onClick={() => saveMutation.mutate()}
                          >
                            <Save className="size-4" />
                            {saveMutation.isPending ? "Saving to CRM…" : "Save to CRM"}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Embedded Contract Document */}
                <div className="agreement-export">
                  <AgreementDocument quote={quote} settings={settings} embedded />
                </div>
              </div>
            )}
          </div>

          {/* Right Rail: Proposal Overview Card (for Steps 0, 1, 2) */}
          {step < 3 && (
            <aside className="no-print hidden lg:block">
              <Card className="sticky top-20 bg-card shadow-xs">
                <CardHeader className="pb-3 border-b">
                  <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Project Overview
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 pt-4 text-xs">
                  <div>
                    <p className="font-semibold text-sm text-foreground">
                      {customer.name || "New Homeowner"}
                    </p>
                    <p className="text-muted-foreground mt-0.5 truncate">
                      {customer.address || "Installation address"}
                      {customer.city && `, ${customer.city}`}
                    </p>
                  </div>

                  <div className="space-y-2 border-y py-3">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-foreground">
                        {quote.mode === "gbb" ? "Good / Better / Best" : "Single system"}
                      </span>
                      <Badge variant="outline" className="text-[10px] capitalize font-normal">
                        {selected ? "Selected" : "Active"} · {tier.name}
                      </Badge>
                    </div>
                    <Metric label="Equipment & Materials" value={usd(totals.equipment)} />
                    <Metric label="Installation Labor" value={usd(totals.labor)} />
                  </div>

                  <div className="space-y-2 text-xs">
                    <Metric label="Contract Price" value={usd(totals.subtotal)} />
                    <Metric label="Mass Save Rebate" value={`−${usd(totals.massSave)}`} savings />
                    <Metric label="Federal 25C Credit" value={`−${usd(totals.fed)}`} savings />
                  </div>

                  <div className="border-t pt-3">
                    <p className="text-[10px] uppercase font-semibold text-muted-foreground">
                      Estimated Net Investment
                    </p>
                    <p className="mt-1 font-mono text-2xl font-bold text-success">
                      {usd(totals.net)}
                    </p>
                  </div>

                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    Incentives are estimates and are not deducted from the contractor price.
                  </p>
                </CardContent>
              </Card>
            </aside>
          )}
        </div>

        {/* Floating Workspace Stepper Controls (Inside workspace, never full-screen!) */}
        <div className="no-print sticky bottom-4 z-20 mx-auto max-w-5xl rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={step === 0}
                onClick={() => move(step - 1)}
                className="min-h-11 gap-1.5 sm:min-h-9"
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <span className="text-xs font-medium text-muted-foreground hidden sm:inline">
                Step {step + 1} of 4: {steps[step]?.label}
              </span>
            </div>

            <div className="hidden md:flex items-center gap-4 text-xs">
              <div>
                <span className="text-muted-foreground">Gross:</span>{" "}
                <strong className="font-mono">{usd(totals.subtotal)}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Mass Save:</span>{" "}
                <strong className="font-mono text-success">−{usd(totals.massSave)}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Net:</span>{" "}
                <strong className="font-mono text-success font-bold">{usd(totals.net)}</strong>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {step < 3 ? (
                <Button
                  size="sm"
                  onClick={() => move(step + 1)}
                  className="min-h-11 gap-1.5 bg-brand text-brand-soft hover:bg-brand/90 sm:min-h-9"
                >
                  Continue
                  <ArrowRight className="size-4" />
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={printing}
                  onClick={() => exportDocument("agreement")}
                  className="bg-brand text-brand-soft hover:bg-brand/90 gap-1.5"
                >
                  <Printer className="size-4" />
                  {printing ? "Preparing…" : "Export Agreement"}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Hidden container for print comparison document */}
      <div className="quote-export">
        <QuoteDocument />
      </div>
    </div>
  );
}
