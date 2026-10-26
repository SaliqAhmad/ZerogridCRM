import { useStore } from "@/lib/proposals/store";

export function DocumentHeader({ title }: { title: string }) {
  const { quote, settings } = useStore();
  const c = settings.company;
  const logoUrl = c.logo || "/zerogrid-logo.png";

  return (
    <header className="document-header flex flex-wrap items-start justify-between gap-6 border-b-4 border-primary bg-brand-forest p-6 text-brand-forest-foreground">
      <div className="space-y-4">
        <img src={logoUrl} alt="ZeroGrid" className="h-auto w-44 object-contain brightness-0 invert" />
        <div className="text-xs leading-relaxed">
          <p className="font-semibold">{c.name}</p>
          <p>
            {c.address}, {c.city}
          </p>
          <p>{[c.phone, c.email].filter(Boolean).join(" · ")}</p>
          {c.license && <p>License: {c.license}</p>}
        </div>
      </div>
      <div className="max-w-64 text-right">
        <p className="mb-3 font-mono text-[10px] uppercase tracking-widest text-[#c6f279]">
          ZeroGrid proposals
        </p>
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="mt-3 font-mono text-[11px]">No. {quote.number}</p>
        <p className="mt-1 text-xs">
          {new Date(`${quote.date}T12:00:00`).toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </p>
      </div>
    </header>
  );
}
