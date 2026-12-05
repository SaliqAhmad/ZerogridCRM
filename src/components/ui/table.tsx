import * as React from "react";

import { cn } from "@/lib/utils";

type TableProps = React.HTMLAttributes<HTMLTableElement> & { mobileLayout?: "scroll" | "cards" };

function columnText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (React.isValidElement<{ children?: React.ReactNode }>(node))
    return columnText(node.props.children);
  return React.Children.toArray(node).map(columnText).join(" ").trim();
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, children, mobileLayout = "scroll", ...props }, ref) => {
    const sections = React.Children.toArray(children);
    const header = sections.find(
      (child) => React.isValidElement(child) && child.type === TableHeader,
    ) as React.ReactElement<{ children: React.ReactNode }> | undefined;
    const headerRow = React.Children.toArray(header?.props.children)[0] as
      React.ReactElement<{ children: React.ReactNode }> | undefined;
    const labels = React.Children.toArray(headerRow?.props.children).map(columnText);
    const content =
      mobileLayout === "cards"
        ? sections.map((section) => {
            if (
              !React.isValidElement<{ children: React.ReactNode }>(section) ||
              section.type !== TableBody
            )
              return section;
            return React.cloneElement(
              section,
              {},
              React.Children.map(section.props.children, (row) => {
                if (
                  !React.isValidElement<{ children: React.ReactNode }>(row) ||
                  row.type !== TableRow
                )
                  return row;
                return React.cloneElement(
                  row,
                  {},
                  React.Children.toArray(row.props.children).map((cell, index) => {
                    if (
                      !React.isValidElement<
                        React.TdHTMLAttributes<HTMLTableCellElement> & { "data-label"?: string }
                      >(cell)
                    )
                      return cell;
                    return React.cloneElement(cell, {
                      "data-label": (cell.props.colSpan ?? 1) > 1 ? "" : labels[index] || "",
                    });
                  }),
                );
              }),
            );
          })
        : children;
    return (
      <div
        className="relative min-w-0 w-full max-w-full overflow-auto"
        tabIndex={0}
        role="region"
        aria-label="Scrollable records"
      >
        <table
          ref={ref}
          className={cn(
            "w-full caption-bottom text-sm",
            mobileLayout === "cards" && "mobile-record-cards",
            className,
          )}
          {...props}
        >
          {content}
        </table>
      </div>
    );
  },
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("[&_tr]:border-b", className)} {...props} />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        "border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-10 px-2 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className,
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "p-2 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className,
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
));
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
