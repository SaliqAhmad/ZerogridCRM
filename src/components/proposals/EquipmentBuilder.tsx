import { useWorkspace } from "@/components/app/workspace";
import { useState } from "react";
import { Copy, Plus, Search, Trash2, Package, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Quantity } from "./Fields";
import { Feedback } from "./Feedback";
import { CATEGORY_ORDER, EQUIPMENT, addonLine, equipmentLine, uid } from "@/lib/proposals/catalog";
import { lineRetail, retailFromCost, tierTotals, usd } from "@/lib/proposals/pricing";
import { setQuote, setSettings, useStore } from "@/lib/proposals/store";
import type { Tier, LineItem, Equipment } from "@/lib/proposals/types";

export const updateTier = (id: string, fn: (t: Tier) => Tier) =>
  setQuote((q) => ({ ...q, tiers: q.tiers.map((t) => (t.id === id ? fn(t) : t)) }));

const defaultGroups = [
  {
    name: "Bosch Ductless R-454B",
    categories: ["Bosch Ductless Indoor", "Bosch Ductless Outdoor", "Bosch Accessories"],
  },
  {
    name: "Bosch Central Furnaces & Coils",
    categories: ["Bosch Central Heat Pump", "Bosch Cased Coil", "Bosch Gas Furnace"],
  },
  { name: "Fujitsu Mini-Splits", categories: ["Fujitsu Wall Unit", "Fujitsu Outdoor"] },
  { name: "Custom / Other", categories: ["Custom Equipment"] },
];

export function EquipmentBuilder({
  tier,
  activeId,
  onTier,
  availableEquipment = EQUIPMENT,
}: {
  tier: Tier;
  activeId: string;
  onTier: (id: string) => void;
  availableEquipment?: Equipment[] | undefined;
}) {
  const { quote, settings } = useStore();
  const { hasPermission } = useWorkspace();
  const financial = hasPermission("finances.view");
  const [group, setGroup] = useState(0);
  const [search, setSearch] = useState("");
  const [equipmentId, setEquipmentId] = useState("");

  const groups = defaultGroups;
  const categories = groups[group]?.categories ?? CATEGORY_ORDER;
  const options = availableEquipment.filter((e) => {
    const matchesGroup =
      categories.includes(e.category) || (group === 3 && !CATEGORY_ORDER.includes(e.category));
    const matchesSearch = `${e.model} ${e.description}`
      .toLowerCase()
      .includes(search.toLowerCase());
    return matchesGroup && matchesSearch;
  });

  const update = (id: string, patch: Partial<LineItem>) =>
    updateTier(tier.id, (t) => ({
      ...t,
      items: t.items.map((i) => (i.uid === id ? { ...i, ...patch } : i)),
    }));

  const totals = tierTotals(tier, settings);

  return (
    <div className="space-y-7">
      {quote.mode === "gbb" && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <div className="flex gap-2" role="tablist" aria-label="Equipment tiers">
            {quote.tiers.map((t) => (
              <Button
                key={t.id}
                role="tab"
                aria-selected={activeId === t.id}
                variant={activeId === t.id ? "default" : "ghost"}
                onClick={() => onTier(t.id)}
              >
                {t.name}
                <span className="text-xs opacity-70">
                  {t.items.filter((i) => i.kind === "equipment").reduce((a, i) => a + i.qty, 0)}
                </span>
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {quote.tiers
              .filter((t) => t.id !== tier.id)
              .map((t) => (
                <Button
                  key={t.id}
                  variant="outline"
                  size="sm"
                  title={`Replace ${t.name} equipment with ${tier.name}`}
                  onClick={() =>
                    updateTier(t.id, (other) => ({
                      ...other,
                      items: tier.items.map((i) => ({ ...i, uid: uid() })),
                      massSave: tier.massSave,
                      fed25c: tier.fed25c,
                    }))
                  }
                >
                  <Copy className="mr-1 size-3.5" />
                  Clone to {t.name}
                </Button>
              ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Option name">
          <input
            className="field"
            maxLength={100}
            value={tier.name}
            onChange={(e) => updateTier(tier.id, (t) => ({ ...t, name: e.target.value }))}
          />
        </Field>
        <Field label="Feature highlight">
          <input
            className="field"
            maxLength={500}
            value={tier.tagline}
            placeholder="System features"
            onChange={(e) => updateTier(tier.id, (t) => ({ ...t, tagline: e.target.value }))}
          />
        </Field>
      </div>

      <section className="space-y-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Package className="size-5 text-foreground" />
          Equipment
        </h3>
        <div className="flex flex-wrap gap-2">
          {groups.map((g, i) => (
            <Button
              key={g.name}
              size="sm"
              variant={group === i ? "secondary" : "ghost"}
              onClick={() => {
                setGroup(i);
                setEquipmentId("");
              }}
            >
              {g.name}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <label className="relative">
            <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <input
              aria-label="Search equipment"
              maxLength={200}
              className="field !pl-9"
              placeholder="Search model or capacity"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setEquipmentId("");
              }}
            />
          </label>
          <select
            aria-label="Select equipment"
            className="field min-w-0"
            value={equipmentId}
            onChange={(e) => setEquipmentId(e.target.value)}
          >
            <option value="">Select equipment · {options.length} models</option>
            {Array.from(new Set(options.map((o) => o.category))).map((cat) => (
              <optgroup key={cat} label={cat}>
                {options
                  .filter((e) => e.category === cat)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.model} — {e.description} ·{" "}
                      {usd(
                        retailFromCost(settings.costOverrides[e.id] ?? e.cost, settings.marginPct),
                      )}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <Button
            disabled={!equipmentId}
            onClick={() => {
              const e = availableEquipment.find((x) => x.id === equipmentId);
              if (!e) return;
              updateTier(tier.id, (t) => ({
                ...t,
                items: [...t.items, equipmentLine(e, settings.costOverrides)],
              }));
              setEquipmentId("");
            }}
          >
            <Plus className="mr-1 size-4" />
            Add
          </Button>
        </div>
        {options.length === 0 && (
          <Feedback
            title="No matching equipment"
            action="Clear search"
            onAction={() => setSearch("")}
          >
            Try another model or choose a different equipment category.
          </Feedback>
        )}
        {!tier.items.some((i) => i.kind === "equipment") && (
          <Feedback title={`Build your ${tier.name} system`}>
            Select equipment above to add your first unit. Accessories alone don’t make a complete
            system.
          </Feedback>
        )}
        <div className="divide-y rounded-lg border bg-card">
          {tier.items.map((item) => (
            <div key={item.uid} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-48">
                {item.kind === "custom" ? (
                  <input
                    aria-label="Custom item name"
                    maxLength={200}
                    className="field"
                    value={item.name}
                    onChange={(e) => update(item.uid, { name: e.target.value })}
                  />
                ) : (
                  <p className="break-words text-sm font-semibold">{item.name}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.detail} · {financial ? "Wholesale" : "Price"}{" "}
                  {usd(financial ? item.unitCost : lineRetail(item, settings), true)}
                </p>
              </div>
              <Quantity
                value={item.qty}
                name={item.name}
                onChange={(qty) => update(item.uid, { qty })}
              />
              <label className="grid gap-1 text-xs text-muted-foreground">
                Labor h / unit
                <input
                  aria-label={`${item.name} labor hours`}
                  className="field !w-20 !py-1"
                  type="number"
                  min={0}
                  step="0.25"
                  value={item.laborHours}
                  onChange={(e) =>
                    update(item.uid, { laborHours: Math.max(0, Number(e.target.value)) })
                  }
                />
              </label>
              {item.kind === "custom" ? (
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Price / unit
                  <input
                    aria-label="Custom item price"
                    className="field !w-24 !py-1"
                    type="number"
                    min={0}
                    value={item.fixedPrice ?? 0}
                    onChange={(e) =>
                      update(item.uid, { fixedPrice: Math.max(0, Number(e.target.value)) })
                    }
                  />
                </label>
              ) : (
                <span className="w-24 text-right font-mono text-sm">
                  {usd(lineRetail(item, settings) * item.qty)}
                </span>
              )}
              <Button
                variant="ghost"
                size="icon"
                title={`Remove ${item.name}`}
                aria-label={`Remove ${item.name}`}
                onClick={() =>
                  updateTier(tier.id, (t) => ({
                    ...t,
                    items: t.items.filter((i) => i.uid !== item.uid),
                  }))
                }
              >
                <Trash2 className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <Wrench className="size-5 text-foreground" />
          Accessories & add-ons
        </h3>
        <div className="flex flex-wrap gap-2">
          {settings.addons.map((a) => (
            <Button
              key={a.id}
              size="sm"
              variant="outline"
              onClick={() =>
                updateTier(tier.id, (t) => {
                  const existing = t.items.find((i) => i.kind === "addon" && i.refId === a.id);
                  return {
                    ...t,
                    items: existing
                      ? t.items.map((i) =>
                          i.uid === existing.uid
                            ? { ...i, qty: i.qty + (a.unit === "ft" ? 10 : 1) }
                            : i,
                        )
                      : [...t.items, addonLine(a, a.unit === "ft" ? 10 : 1)],
                  };
                })
              }
            >
              <Plus className="mr-1 size-3.5" />
              {a.name}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              updateTier(tier.id, (t) => ({
                ...t,
                items: [
                  ...t.items,
                  {
                    uid: uid(),
                    kind: "custom",
                    name: "Custom item",
                    qty: 1,
                    unitCost: 0,
                    laborHours: 0,
                    fixedPrice: 0,
                  },
                ],
              }))
            }
          >
            <Plus className="mr-1 size-3.5" />
            Custom line
          </Button>
        </div>
      </section>

      <div className="grid gap-4 border-y py-5 sm:grid-cols-3">
        <Field label="Target margin (%) · all tiers">
          <input
            className="field"
            type="number"
            min={0}
            max={95}
            value={settings.marginPct}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                marginPct: Math.min(95, Math.max(0, Number(e.target.value))),
              }))
            }
          />
        </Field>
        <Field label="Labor rate ($ / hour) · all tiers">
          <input
            className="field"
            type="number"
            min={0}
            value={settings.laborRate}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                laborRate: Math.max(0, Number(e.target.value)),
              }))
            }
          />
        </Field>
        <div className="self-center text-sm">
          <p className="text-muted-foreground">
            {totals.hours.toFixed(1)} labor hours · {totals.grossMarginPct.toFixed(1)}% gross margin
          </p>
          <p className="mt-1 font-semibold">
            Contract price <span className="float-right font-mono">{usd(totals.subtotal)}</span>
          </p>
        </div>
      </div>

      <Field label="Scope of work">
        <textarea
          className="field"
          maxLength={10000}
          rows={4}
          value={quote.scope}
          onChange={(e) => setQuote((q) => ({ ...q, scope: e.target.value }))}
        />
      </Field>
    </div>
  );
}
