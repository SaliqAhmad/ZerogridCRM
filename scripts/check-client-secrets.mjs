import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

// Only read known server credentials, and never print their values. Supabase
// publishable/anon keys are intentionally public and are not server credentials.
const privateNames = ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"];
const environments = [process.env];
for (const path of [".env", ".env.local", ".env.production", ".env.production.local"])
  if (existsSync(path)) environments.push(parseEnv(readFileSync(path, "utf8")));
const credentials = environments.flatMap((env) =>
  privateNames.flatMap((name) => {
    const value = env[name];
    return value && value.length >= 20 ? [value] : [];
  }),
);

const root = process.argv[2] ?? ".vercel/output/static";
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}

let checked = 0;
for (const file of files(root).filter((path) => /\.(?:m?js|map)$/.test(path))) {
  checked++;
  const code = readFileSync(file, "utf8");
  let privateToken = false;
  for (const match of code.matchAll(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/g)) {
    try {
      const payload = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
      if (payload.role === "service_role") privateToken = true;
    } catch {
      // Malformed strings are not service-role JWTs.
    }
  }
  if (
    privateToken ||
    /sb_secret_[A-Za-z0-9_-]{16,}/.test(code) ||
    /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(code) ||
    credentials.some((credential) => code.includes(credential))
  ) {
    throw new Error(`Server credential found in public asset ${file}. Build must not be deployed.`);
  }
}
if (!checked) throw new Error("No public JavaScript assets found; run the production build first.");
console.log(`Credential boundary check passed for ${checked} public assets.`);
