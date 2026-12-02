import { Fragment, type ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
import type { TrainingBlock } from "@/lib/training-courses";
import { cn } from "@/lib/utils";

/**
 * Safely renders inline emphasis (**bold**, *italic*, __underline__) without raw HTML injection.
 */
function renderInlineText(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*.*?\*\*|__.*?__|\*[^*]+?\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {renderInlineText(token.slice(2, -2))}
        </strong>
      );
    }
    if (token.startsWith("__") && token.endsWith("__") && token.length > 4) {
      return (
        <span key={idx} className="underline underline-offset-2">
          {renderInlineText(token.slice(2, -2))}
        </span>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={idx} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

export function TrainingModuleRenderer({ blocks }: { blocks: TrainingBlock[] }) {
  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-foreground/90">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "lead":
            return (
              <p key={index} className="text-base text-muted-foreground">
                {renderInlineText(block.text)}
              </p>
            );
          case "heading":
            return (
              <h3
                key={index}
                className="pt-2 text-base font-semibold tracking-tight text-foreground"
              >
                {renderInlineText(block.text)}
              </h3>
            );
          case "paragraph":
            return (
              <p
                key={index}
                className={cn(block.muted ? "text-xs text-muted-foreground" : "text-foreground/90")}
              >
                {renderInlineText(block.text)}
              </p>
            );
          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            return (
              <ListTag
                key={index}
                className={cn(
                  "space-y-1.5 pl-5",
                  block.ordered
                    ? block.listType === "lower-alpha"
                      ? "list-[lower-alpha]"
                      : "list-decimal"
                    : "list-disc",
                  block.muted && "text-sm text-muted-foreground",
                )}
              >
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="pl-1">
                    {renderInlineText(item)}
                  </li>
                ))}
              </ListTag>
            );
          }
          case "callout": {
            const isWarn = block.variant === "warn";
            return (
              <div
                key={index}
                className={cn(
                  "rounded-xl border-l-4 px-4 py-3 text-sm",
                  isWarn
                    ? "border-amber-500 bg-amber-500/10 text-foreground"
                    : "border-primary bg-primary/10 text-foreground",
                )}
              >
                <div className="mb-1 flex items-center gap-2 font-semibold">
                  {isWarn ? (
                    <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <Info className="size-4 shrink-0 text-primary" />
                  )}
                  <span>{block.title}</span>
                </div>
                {block.text && <p className="text-foreground/90">{renderInlineText(block.text)}</p>}
                {block.items && (
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-foreground/90">
                    {block.items.map((item, idx) => (
                      <li key={idx}>{renderInlineText(item)}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }
          case "table":
            return (
              <div key={index} className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full min-w-[480px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b bg-muted/60">
                      {block.headers.map((header, hIdx) => (
                        <th key={hIdx} className="px-3.5 py-2.5 font-semibold text-foreground">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="border-b last:border-b-0">
                        {row.cells.map((cell, cIdx) => {
                          const obj = typeof cell === "string" ? { text: cell } : cell;
                          return (
                            <td
                              key={cIdx}
                              rowSpan={obj.rowSpan}
                              colSpan={obj.colSpan}
                              className={cn(
                                "border-r px-3.5 py-2.5 align-top last:border-r-0",
                                obj.highlight && "bg-primary/10 font-semibold text-foreground",
                              )}
                            >
                              {renderInlineText(obj.text)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "examples":
            return (
              <div key={index} className="space-y-2">
                {block.items.map((item, eIdx) => (
                  <div
                    key={eIdx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm"
                  >
                    <span className="text-foreground/90">{item.label}</span>
                    <span className="font-semibold tabular-nums text-foreground">{item.value}</span>
                  </div>
                ))}
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
