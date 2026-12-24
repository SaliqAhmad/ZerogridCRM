import { expect, it } from "vitest";
import {
  alphabetizeDirectoryQuickLinks,
  quickLinkInitial,
  resourceCategoryOptions,
  resourceLink,
  websiteResourceLinks,
} from "./resource-links";

it("sends only external links with safe URLs and strips CRM visibility fields", () => {
  const link = {
    title: "Resource",
    description: "",
    category: "Guides",
    placement: "featured",
    url: "/faq",
  };
  const links = [
    resourceLink.parse({ ...link, visibility: "internal" }),
    resourceLink.parse({ ...link, visibility: "external", adminOnly: true }),
    resourceLink.parse({ ...link, visibility: "external", url: "" }),
    resourceLink.parse({ ...link, visibility: "external" }),
  ];
  expect(websiteResourceLinks(links)).toEqual([
    {
      title: "Resource",
      description: "Resource",
      category: "Guides",
      placement: "featured",
      url: "/faq",
    },
  ]);
});

it("offers standard categories and reuses saved categories regardless of casing", () => {
  const link = { title: "Resource", description: "", url: "/faq" };
  const options = resourceCategoryOptions(
    ["tools", "Training", "TRAINING", "", null].map((category) =>
      resourceLink.parse({ ...link, category }),
    ),
  );
  expect([...options.values()]).toEqual(["General", "Tools", "Guides", "Incentives", "Training"]);
});

it("handles existing website links and rejects unsafe destinations", () => {
  const link = { title: "Resource", description: "", url: "https://example.com" };
  expect(resourceLink.parse(link).visibility).toBe("external");
  expect(resourceLink.parse({ ...link, category: "Tools" })).toMatchObject({
    category: "Tools",
    placement: "regular",
  });
  expect(
    resourceLink.parse({ ...link, visibility: "internal", category: "Quick Links" }),
  ).toMatchObject({ category: null, placement: "quick-links" });
  for (const url of [
    "//example.com",
    "/\\example.com",
    "javascript:alert(1)",
    "https://name:secret@example.com",
  ])
    expect(resourceLink.safeParse({ ...link, url }).success).toBe(false);
});

it("alphabetizes quick links case-insensitively and naturally, without moving other resources or mutating saved order", () => {
  const makeLink = (
    title: string,
    placement: "regular" | "featured" | "quick-links",
    id: string,
  ) => ({
    ...resourceLink.parse({ id, title, placement, description: "", url: "/faq" }),
    websitePending: id === "a2",
  });
  const links = Object.freeze([
    makeLink("Zoning map", "quick-links", "z"),
    makeLink("Featured Z", "featured", "f"),
    makeLink("assessment 10", "quick-links", "a10"),
    makeLink("Library B", "regular", "l"),
    makeLink("Assessment 2", "quick-links", "a2"),
    makeLink("assessment 2", "quick-links", "a2-copy"),
  ] as const);
  const saved = websiteResourceLinks([...links]);
  const ordered = alphabetizeDirectoryQuickLinks(links);
  expect(ordered.map((link) => link.id)).toEqual(["a2", "f", "a2-copy", "l", "a10", "z"]);
  expect(ordered[0]).toBe(links[4]);
  expect(ordered[0]?.websitePending).toBe(true);
  expect(links.map((link) => link.id)).toEqual(["z", "f", "a10", "l", "a2", "a2-copy"]);
  expect(websiteResourceLinks([...links])).toEqual(saved);
  expect(alphabetizeDirectoryQuickLinks([])).toEqual([]);
  expect(alphabetizeDirectoryQuickLinks([links[1], links[3]])).toEqual([links[1], links[3]]);
});

it("matches quick links by initial regardless of case, accents or leading spaces", () => {
  expect(
    ["  energy", "Energy", "\u00c9lectric", "2026 forms", "$ rebates"].map(quickLinkInitial),
  ).toEqual(["E", "E", "E", "#", "#"]);
});
