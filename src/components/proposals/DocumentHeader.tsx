import { useStore } from "@/lib/proposals/store";
import type { Settings } from "@/lib/proposals/types";

export function DocumentHeader({ title }: { title: string }) {
  const { quote, settings } = useStore();
  return (
    <BrandedDocumentHeader
      title={title}
      label="ZeroGrid proposals"
      reference={`No. ${quote.number}`}
      date={new Date(`${quote.date}T12:00:00`)}
      company={settings.company}
    />
  );
}

export function BrandedDocumentHeader({
  title,
  label,
  reference,
  date,
  company,
}: {
  title: string;
  label: string;
  reference: string;
  date: Date;
  company?: Settings["company"];
}) {
  const logoUrl = company?.logo || "/zerogrid-logo.png";
  const address = [company?.address, company?.city].filter(Boolean).join(", ");
  const contact = [company?.phone, company?.email].filter(Boolean).join(" · ");
  return (
    <header className="document-header flex flex-wrap items-start justify-between gap-6 border-b-4 border-primary bg-brand-forest p-6 text-brand-forest-foreground">
      <div className="space-y-4">
        <img
          src={logoUrl}
          alt="ZeroGrid"
          className="h-auto w-44 object-contain brightness-0 invert"
        />
        <div className="text-xs leading-relaxed">
          <p className="font-semibold">{company?.name || "ZeroGrid LLC"}</p>
          {address && <p>{address}</p>}
          {contact && <p>{contact}</p>}
          {company?.license && <p>License: {company.license}</p>}
        </div>
      </div>
      <div className="max-w-64 text-right">
        <p className="mb-3 font-mono text-[10px] uppercase tracking-widest text-[#c6f279]">
          {label}
        </p>
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="mt-3 font-mono text-[11px]">{reference}</p>
        <p className="mt-1 text-xs">
          {date.toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </p>
      </div>
    </header>
  );
}
