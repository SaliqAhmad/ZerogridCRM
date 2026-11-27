import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "./table";

function records(selectable: boolean, mobileLayout: "cards" | "scroll" = "cards") {
  return renderToStaticMarkup(
    <Table mobileLayout={mobileLayout}>
      <TableHeader>
        <TableRow>
          {selectable && (
            <TableHead>
              <input type="checkbox" aria-label="Select all" />
            </TableHead>
          )}
          <TableHead>
            <span>Household</span>
          </TableHead>
          <TableHead>Owner</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {["Apartment B"].map((name) => (
          <TableRow key={name}>
            {selectable && (
              <TableCell>
                <input type="checkbox" aria-label="Select household" />
              </TableCell>
            )}
            <TableCell>
              <a href="/leads/test">{name}</a>
            </TableCell>
            <TableCell>Salesperson</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>,
  );
}

it("keeps mobile record labels aligned when selection columns are permission-controlled", () => {
  for (const selectable of [true, false]) {
    const html = records(selectable);
    expect(html).toContain('data-label="Household"><a');
    expect(html).toContain('data-label="Owner">Salesperson');
    expect(html).toContain('href="/leads/test"');
    expect(html).toContain("<thead");
    expect(html.includes('aria-label="Select household"')).toBe(selectable);
  }
});

it("keeps scroll-based comparison tables free of card formatting", () => {
  const html = records(false, "scroll");
  expect(html).not.toContain("mobile-record-cards");
  expect(html).not.toContain("data-label");
});
