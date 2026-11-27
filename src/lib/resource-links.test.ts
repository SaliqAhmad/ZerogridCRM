import { expect, it } from "vitest";
import { resourceCategoryOptions, resourceLink, websiteResourceLinks } from "./resource-links";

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
