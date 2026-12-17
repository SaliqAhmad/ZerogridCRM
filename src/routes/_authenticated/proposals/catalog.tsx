import { ContextualHelp } from "@/components/app/contextual-help";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, useEffect } from "react";
import {
  ArrowLeft,
  DollarSign,
  Package,
  Plus,
  Save,
  Search,
  Sliders,
  Trash2,
  Building,
  Check,
  RotateCcw,
  AlertCircle,
} from "lucide-react";

import {
  getProposalSettings,
  saveProposalSettings,
  getProposalCatalog,
  createEquipment,
  updateEquipment,
  deleteEquipment,
} from "@/lib/proposals.functions";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionSelect } from "@/components/ui/section-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { retailFromCost, usd } from "@/lib/proposals/pricing";
import { defaultSettings as defaultProposalSettings } from "@/lib/proposals/store";
import { CATEGORY_ORDER } from "@/lib/proposals/catalog";
import type { Equipment, Settings } from "@/lib/proposals/types";

export const Route = createFileRoute("/_authenticated/proposals/catalog")({
  head: () => ({
    meta: [
      { title: "Equipment & Margins — ZeroGrid CRM" },
      {
        name: "description",
        content: "Manage HVAC equipment catalog, wholesale costs, margins and rebates.",
      },
      { property: "og:title", content: "Equipment & Margins — ZeroGrid CRM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProposalCatalogPage,
});

function ProposalCatalogPage() {
  const { activeOrg, hasPermission } = useWorkspace();
  const queryClient = useQueryClient();

  const fetchSettings = useServerFn(getProposalSettings);
  const persistSettings = useServerFn(saveProposalSettings);
  const fetchCatalog = useServerFn(getProposalCatalog);
  const addItem = useServerFn(createEquipment);
  const patchItem = useServerFn(updateEquipment);
  const removeItem = useServerFn(deleteEquipment);

  const canManage = hasPermission("proposals.manage_catalog");

  const [search, setSearch] = useState("");
  const [filterBrand, setFilterBrand] = useState("all");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [activeTab, setActiveTab] = useState("equipment");

  // Dialog Form State
  const [newModel, setNewModel] = useState("");
  const [newBrand, setNewBrand] = useState("Bosch");
  const [newCategory, setNewCategory] = useState("Bosch Ductless Outdoor");
  const [newDescription, setNewDescription] = useState("");
  const [newBtu, setNewBtu] = useState<number | "">(12000);
  const [newListPrice, setNewListPrice] = useState<number | "">(2000);
  const [newCost, setNewCost] = useState<number | "">(1200);

  // Load Settings
  const {
    data: settings,
    isLoading: loadingSettings,
    isError: settingsError,
    error: settingsErr,
  } = useQuery({
    queryKey: ["proposal-settings", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return null;
      return fetchSettings({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
    staleTime: 60_000,
  });

  // Load Catalog
  const {
    data: catalogData,
    isLoading: loadingCatalog,
    isError: catalogError,
    error: catalogErr,
  } = useQuery({
    queryKey: ["proposal-catalog", activeOrg?.org_id],
    queryFn: async () => {
      if (!activeOrg?.org_id) return null;
      return fetchCatalog({ data: { orgId: activeOrg.org_id } });
    },
    enabled: Boolean(activeOrg?.org_id),
    staleTime: 60_000,
  });

  // Local settings draft for edit form
  const [draftSettings, setDraftSettings] = useState<Settings | null>(null);

  useEffect(() => {
    if (settings) {
      setDraftSettings((prev) => prev ?? settings);
    }
  }, [settings]);

  const effectiveSettings = draftSettings ?? settings ?? defaultProposalSettings();

  const saveSettingsMutation = useMutation({
    mutationFn: async (updated: Partial<Settings>) => {
      if (!activeOrg?.org_id) throw new Error("No organization selected");
      return persistSettings({
        data: {
          orgId: activeOrg.org_id,
          settings: updated as Record<string, unknown>,
        },
      });
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["proposal-settings", activeOrg?.org_id], saved);
      queryClient.invalidateQueries({ queryKey: ["proposal-catalog", activeOrg?.org_id] });
      setSuccessMessage("Settings saved successfully!");
      setTimeout(() => setSuccessMessage(""), 4000);
    },
  });

  const createItemMutation = useMutation({
    mutationFn: async () => {
      if (!activeOrg?.org_id) throw new Error("No organization selected");
      return addItem({
        data: {
          orgId: activeOrg.org_id,
          item: {
            brand: newBrand,
            category: newCategory,
            model: newModel,
            description: newDescription,
            btu: newBtu ? Number(newBtu) : undefined,
            list: Number(newListPrice) || 0,
            cost: Number(newCost) || 0,
          },
        },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proposal-catalog", activeOrg?.org_id] });
      setAddDialogOpen(false);
      setNewModel("");
      setNewDescription("");
      setSuccessMessage("Custom equipment added to catalog!");
      setTimeout(() => setSuccessMessage(""), 4000);
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: async (itemId: string) => {
      if (!activeOrg?.org_id) throw new Error("No organization selected");
      return removeItem({ data: { orgId: activeOrg.org_id, itemId } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proposal-catalog", activeOrg?.org_id] });
    },
  });

  const updateCostMutation = useMutation({
    mutationFn: async ({ itemId, cost }: { itemId: string; cost: number }) => {
      if (!activeOrg?.org_id) throw new Error("No organization selected");
      return patchItem({
        data: {
          orgId: activeOrg.org_id,
          itemId,
          patch: { cost },
        },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proposal-catalog", activeOrg?.org_id] });
      queryClient.invalidateQueries({ queryKey: ["proposal-settings", activeOrg?.org_id] });
    },
  });

  // Handle Loading State
  if (loadingCatalog || loadingSettings) {
    return (
      <>
        <PageHeader
          title="Equipment & Margins"
          description="Loading catalog and pricing configurations…"
        />
        <div className="p-4 md:p-8 space-y-6">
          <ListSkeleton />
        </div>
      </>
    );
  }

  // Handle Error State
  if (settingsError || catalogError) {
    return (
      <>
        <PageHeader
          title="Equipment & Margins"
          description="Configure wholesale costs, retail margins, and Mass Save incentives."
        />
        <div className="p-4 md:p-8 space-y-6">
          <EmptyState
            title="Could not load equipment catalog"
            description={
              settingsErr?.message ||
              catalogErr?.message ||
              "Please check your permissions and connection, then try again."
            }
            action={
              <Button
                onClick={() => {
                  queryClient.invalidateQueries({
                    queryKey: ["proposal-settings", activeOrg?.org_id],
                  });
                  queryClient.invalidateQueries({
                    queryKey: ["proposal-catalog", activeOrg?.org_id],
                  });
                }}
                variant="outline"
                className="gap-2"
              >
                <RotateCcw className="size-4" />
                Retry Loading
              </Button>
            }
          />
        </div>
      </>
    );
  }

  const equipmentList = catalogData?.equipment ?? [];
  const costOverrides = catalogData?.costOverrides ?? effectiveSettings.costOverrides ?? {};
  const marginPct = effectiveSettings.marginPct;

  const filteredEquipment = equipmentList.filter((e) => {
    if (filterBrand !== "all" && e.brand.toLowerCase() !== filterBrand.toLowerCase()) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      e.model.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <PageHeader
        title="Equipment & Margins"
        description="Configure wholesale equipment costs, retail margins, Mass Save rebates, and contractor licensing."
        action={
          canManage ? (
            <div className="flex items-center gap-2">
              {activeTab === "equipment" && (
                <Button
                  size="sm"
                  onClick={() => setAddDialogOpen(true)}
                  className="bg-brand text-brand-soft hover:bg-brand/90"
                >
                  <Plus className="mr-1.5 size-4" />
                  Add Equipment
                </Button>
              )}
              {activeTab !== "equipment" && (
                <Button
                  size="sm"
                  disabled={saveSettingsMutation.isPending}
                  onClick={() => saveSettingsMutation.mutate(effectiveSettings)}
                  className="bg-brand text-brand-soft hover:bg-brand/90"
                >
                  <Save className="mr-1.5 size-4" />
                  {saveSettingsMutation.isPending ? "Saving…" : "Save Changes"}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      <div className="p-4 md:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/proposals"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to Proposals
          </Link>
          {successMessage && (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-success animate-in fade-in">
              <Check className="size-4" />
              {successMessage}
            </span>
          )}
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <SectionSelect
            label="Equipment and pricing sections"
            value={activeTab}
            onChange={setActiveTab}
            className="sm:hidden"
          >
            <option value="equipment">Equipment Catalog ({equipmentList.length})</option>
            <option value="margins">Margins &amp; Rebates</option>
            <option value="company">Contractor Info</option>
          </SectionSelect>
          <TabsList
            aria-label="Equipment and pricing sections"
            className="hidden bg-muted/70 p-1 sm:inline-flex"
          >
            <TabsTrigger value="equipment" className="gap-2 text-xs font-medium">
              <Package className="size-3.5" />
              Equipment Catalog ({equipmentList.length})
            </TabsTrigger>
            <TabsTrigger value="margins" className="gap-2 text-xs font-medium">
              <Sliders className="size-3.5" />
              Margins & Rebates
            </TabsTrigger>
            <TabsTrigger value="company" className="gap-2 text-xs font-medium">
              <Building className="size-3.5" />
              Contractor Info
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Equipment Catalog */}
          <TabsContent value="equipment" className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
              <div className="relative w-full min-w-0 flex-1 sm:max-w-sm">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search equipment"
                  placeholder="Search models, capacities…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-h-11 bg-card pl-9 sm:min-h-9"
                />
              </div>
              <div
                role="group"
                aria-label="Equipment brands"
                className="flex flex-wrap items-center gap-1"
              >
                {["all", "bosch", "fujitsu", "custom"].map((b) => (
                  <Button
                    key={b}
                    size="sm"
                    variant={filterBrand === b ? "secondary" : "ghost"}
                    onClick={() => setFilterBrand(b)}
                    aria-pressed={filterBrand === b}
                    className="min-h-11 text-xs capitalize sm:min-h-8"
                  >
                    {b}
                  </Button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-card shadow-xs overflow-hidden">
              <Table mobileLayout="cards">
                <TableHeader>
                  <TableRow className="bg-secondary/40">
                    <TableHead>Brand & Model</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Capacity / Details</TableHead>
                    <TableHead className="text-right">Wholesale Cost</TableHead>
                    <TableHead className="text-right">Est. Retail ({marginPct}%)</TableHead>
                    {canManage && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEquipment.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={canManage ? 6 : 5}
                        className="py-8 text-center text-muted-foreground text-sm"
                      >
                        <div className="space-y-3">
                          <p>
                            {equipmentList.length
                              ? "No equipment matches these filters."
                              : "No equipment in the catalog yet."}
                          </p>
                          {(search.trim() || filterBrand !== "all") && (
                            <Button
                              variant="outline"
                              className="min-h-11"
                              onClick={() => {
                                setSearch("");
                                setFilterBrand("all");
                              }}
                            >
                              Clear filters
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredEquipment.map((eq) => {
                      const effectiveCost = costOverrides[eq.id] ?? eq.cost;
                      const retailPrice = retailFromCost(effectiveCost, marginPct);

                      return (
                        <TableRow key={eq.id} className="hover:bg-muted/30">
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{eq.model}</span>
                              {eq.isCustom ? (
                                <Badge variant="secondary" className="text-[10px] font-normal">
                                  Custom
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] font-normal">
                                  {eq.brand}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {eq.category}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {eq.description || (eq.btu ? `${eq.btu.toLocaleString()} BTU` : "—")}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {canManage ? (
                              <input
                                type="number"
                                min={0}
                                className="w-24 rounded border border-input px-2 py-1 text-right font-mono text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                                aria-label={`Wholesale cost for ${eq.model}`}
                                defaultValue={effectiveCost}
                                onBlur={(e) => {
                                  const val = Number(e.target.value);
                                  if (!isNaN(val) && val >= 0 && val !== effectiveCost) {
                                    updateCostMutation.mutate({ itemId: eq.id, cost: val });
                                  }
                                }}
                              />
                            ) : (
                              usd(effectiveCost, true)
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium text-xs">
                            {usd(retailPrice, true)}
                          </TableCell>
                          {canManage && (
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-11 text-muted-foreground hover:text-destructive hover:bg-destructive/10 sm:size-8"
                                aria-label={`Delete ${eq.model}`}
                                title="Delete equipment item"
                                onClick={() => {
                                  if (confirm(`Remove ${eq.model} from catalog?`)) {
                                    deleteItemMutation.mutate(eq.id);
                                  }
                                }}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          {/* TAB 2: Margins & Rebates */}
          <TabsContent value="margins" className="space-y-6">
            <div className="grid gap-6 md:grid-cols-2">
              <Card className="bg-card shadow-xs">
                <CardHeader>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <DollarSign className="size-4 text-brand" />
                    Target Margins & Labor
                  </CardTitle>
                  <CardDescription>
                    Applied to calculate retail prices across all proposal tiers.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1">
                      <Label htmlFor="margin-pct" className="text-xs font-semibold">
                        Global Target Gross Margin (%)
                      </Label>
                      <ContextualHelp
                        label="Global Target Gross Margin"
                        description="This sets how much of the equipment selling price should remain after paying the wholesale cost."
                      />
                    </div>
                    <Input
                      id="margin-pct"
                      type="number"
                      min={0}
                      max={95}
                      value={effectiveSettings.marginPct}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          marginPct: Math.min(95, Math.max(0, Number(e.target.value))),
                        })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      Applied to wholesale equipment costs across all proposal tiers.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="labor-rate" className="text-xs font-semibold">
                      Labor Hourly Rate ($ / hour)
                    </Label>
                    <Input
                      id="labor-rate"
                      type="number"
                      min={0}
                      value={effectiveSettings.laborRate}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          laborRate: Math.max(0, Number(e.target.value)),
                        })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      Hourly rate charged for equipment installation labor hours.
                    </p>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-xs">
                <CardHeader>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Sliders className="size-4 text-success" />
                    Mass Save & Incentive Rules
                  </CardTitle>
                  <CardDescription>
                    State rebate and financing parameters for Massachusetts proposals.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="rebate-whole" className="text-xs font-semibold">
                      Mass Save Whole-Home Rebate ($)
                    </Label>
                    <Input
                      id="rebate-whole"
                      type="number"
                      min={0}
                      value={effectiveSettings.rebates.wholeHome}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          rebates: {
                            ...effectiveSettings.rebates,
                            wholeHome: Number(e.target.value) || 0,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="rebate-partial" className="text-xs font-semibold">
                        Partial-Home ($ / ton)
                      </Label>
                      <Input
                        id="rebate-partial"
                        type="number"
                        min={0}
                        value={effectiveSettings.rebates.partialPerTon}
                        onChange={(e) =>
                          setDraftSettings({
                            ...effectiveSettings,
                            rebates: {
                              ...effectiveSettings.rebates,
                              partialPerTon: Number(e.target.value) || 0,
                            },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rebate-basic" className="text-xs font-semibold">
                        Basic Rebate ($ / ton)
                      </Label>
                      <Input
                        id="rebate-basic"
                        type="number"
                        min={0}
                        value={effectiveSettings.rebates.basicPerTon}
                        onChange={(e) =>
                          setDraftSettings({
                            ...effectiveSettings,
                            rebates: {
                              ...effectiveSettings.rebates,
                              basicPerTon: Number(e.target.value) || 0,
                            },
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="heat-loan-max" className="text-xs font-semibold">
                      0% HEAT Loan Maximum ($)
                    </Label>
                    <Input
                      id="heat-loan-max"
                      type="number"
                      min={0}
                      value={effectiveSettings.heatLoanMax}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          heatLoanMax: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* TAB 3: Company & Contractor Info */}
          <TabsContent value="company" className="space-y-6">
            <Card className="max-w-2xl bg-card shadow-xs">
              <CardHeader>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Building className="size-4 text-brand" />
                  Massachusetts Contractor & Contract Header
                </CardTitle>
                <CardDescription>
                  These details are displayed on customer proposals and the Massachusetts Home
                  Improvement Contract.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="co-name" className="text-xs font-semibold">
                    Legal Company Name
                  </Label>
                  <Input
                    id="co-name"
                    value={effectiveSettings.company.name}
                    onChange={(e) =>
                      setDraftSettings({
                        ...effectiveSettings,
                        company: { ...effectiveSettings.company, name: e.target.value },
                      })
                    }
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="co-address" className="text-xs font-semibold">
                      Street Address
                    </Label>
                    <Input
                      id="co-address"
                      value={effectiveSettings.company.address}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          company: { ...effectiveSettings.company, address: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="co-city" className="text-xs font-semibold">
                      City, State & ZIP
                    </Label>
                    <Input
                      id="co-city"
                      value={effectiveSettings.company.city}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          company: { ...effectiveSettings.company, city: e.target.value },
                        })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="co-phone" className="text-xs font-semibold">
                      Phone Number
                    </Label>
                    <Input
                      id="co-phone"
                      value={effectiveSettings.company.phone}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          company: { ...effectiveSettings.company, phone: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="co-email" className="text-xs font-semibold">
                      Email Address
                    </Label>
                    <Input
                      id="co-email"
                      value={effectiveSettings.company.email}
                      onChange={(e) =>
                        setDraftSettings({
                          ...effectiveSettings,
                          company: { ...effectiveSettings.company, email: e.target.value },
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="co-license" className="text-xs font-semibold">
                    Massachusetts Contractor License #
                  </Label>
                  <Input
                    id="co-license"
                    value={effectiveSettings.company.license}
                    onChange={(e) =>
                      setDraftSettings({
                        ...effectiveSettings,
                        company: { ...effectiveSettings.company, license: e.target.value },
                      })
                    }
                  />
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Add Custom Equipment Dialog */}
        <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Add Custom Equipment</DialogTitle>
              <DialogDescription>
                Add a new heat pump or HVAC unit to your organization's proposal catalog.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2 text-sm">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Brand</Label>
                <Input
                  placeholder="e.g. Bosch, Mitsubishi, Daikin"
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Category</Label>
                <select
                  className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                >
                  {CATEGORY_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Model Number</Label>
                <Input
                  placeholder="e.g. MSZ-FS12NA"
                  value={newModel}
                  onChange={(e) => setNewModel(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Description</Label>
                <Input
                  placeholder="e.g. 1-ton high-efficiency wall-mounted unit"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">BTU</Label>
                  <Input
                    type="number"
                    min={0}
                    value={newBtu}
                    onChange={(e) => setNewBtu(Number(e.target.value) || "")}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Wholesale ($)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={newCost}
                    onChange={(e) => setNewCost(Number(e.target.value) || "")}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">List Price ($)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={newListPrice}
                    onChange={(e) => setNewListPrice(Number(e.target.value) || "")}
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setAddDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={!newModel.trim() || createItemMutation.isPending}
                onClick={() => createItemMutation.mutate()}
                className="bg-brand text-brand-soft hover:bg-brand/90"
              >
                {createItemMutation.isPending ? "Adding…" : "Add to Catalog"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
}
