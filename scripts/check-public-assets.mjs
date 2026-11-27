// Keep financial and credential boundaries mandatory after every production build.
await import("./check-client-pricing.mjs");
await import("./check-client-secrets.mjs");
