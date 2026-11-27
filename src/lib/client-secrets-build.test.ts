import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

function check(source: string) {
  const directory = mkdtempSync(join(tmpdir(), "crm-public-assets-"));
  try {
    writeFileSync(join(directory, "client.js"), source);
    return spawnSync(process.execPath, ["scripts/check-client-secrets.mjs", directory], {
      encoding: "utf8",
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function token(role: string) {
  return `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.signature`;
}

it("allows publishable/anonymous configuration in public assets", () => {
  expect(check(`const key = '${token("anon")}';`).status).toBe(0);
});

it("blocks secret keys, service tokens and private keys without printing their values", () => {
  for (const secret of [
    "sb_secret_abcdefghijklmnopqrstuvwxyz123456",
    token("service_role"),
    "-----BEGIN PRIVATE KEY-----",
  ]) {
    const result = check(`const privateValue = '${secret}';`);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Server credential found");
    expect(result.stderr).not.toContain(secret);
  }
});
