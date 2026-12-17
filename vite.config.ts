// Vite & TanStack Start build configuration
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  nitro: {
    preset: process.env["VERCEL"] ? "vercel" : process.env["NITRO_PRESET"] || "vercel",
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Cache each rendering engine independently of the CRM components that use it.
    // Match only the browser SDKs. Leave CSS and the separate MapLibre worker alone.
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "mapbox-engine",
                    test: /[\\/]node_modules[\\/]mapbox-gl[\\/]dist[\\/]mapbox-gl\.js$/,
                    includeDependenciesRecursively: false,
                  },
                  {
                    name: "maplibre-engine",
                    test: /[\\/]node_modules[\\/]maplibre-gl[\\/]dist[\\/]maplibre-gl(?:-shared)?\.mjs$/,
                    includeDependenciesRecursively: false,
                  },
                ],
              },
            },
          },
        },
      },
    },
    ssr: {
      external: ["google-auth-library"],
    },
    // Keep the application optimizer separate from standalone component previews.
    cacheDir: "node_modules/.vite/zerogrid-crm",
    // Pre-bundle UI primitives up front so the first page that uses one doesn't
    // trigger a mid-session dependency re-optimization (stale dynamic-import crash).
    optimizeDeps: {
      include: [
        "cmdk",
        "jspdf",
        "maplibre-gl",
        "@turf/boolean-point-in-polygon",
        "@turf/union",
        "@turf/difference",
        "@radix-ui/react-checkbox",
        "@radix-ui/react-tabs",
        "@radix-ui/react-select",
        "@radix-ui/react-dialog",
        "@radix-ui/react-context-menu",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-popover",
        "@radix-ui/react-tooltip",
        "@radix-ui/react-switch",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-avatar",
        "@radix-ui/react-label",
        "@radix-ui/react-slot",
      ],
    },
  },
});
