import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "ZeroGrid CRM — Home Electrification Platform" },
      {
        name: "description",
        content:
          "Manage household outreach, leads and home electrification projects in ZeroGrid CRM.",
      },
      { property: "og:title", content: "ZeroGrid CRM — Home Electrification Platform" },
      {
        property: "og:description",
        content:
          "Manage household outreach, leads and home electrification projects in ZeroGrid CRM.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  beforeLoad: () => {
    // The protected route checks the session and sends signed-out visitors to sign-in.
    throw redirect({ to: "/dashboard", replace: true });
  },
});
