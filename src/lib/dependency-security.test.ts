import { createRequire } from "node:module";
import { expect, it } from "vitest";

it("patches the modern glob matcher without changing ESLint's legacy callable API", () => {
  const require = createRequire(import.meta.url);
  const parserRequire = createRequire(require.resolve("@typescript-eslint/typescript-estree"));
  const eslintRequire = createRequire(require.resolve("eslint"));
  const modern = parserRequire("minimatch") as {
    minimatch: (path: string, pattern: string, options: { dot: boolean }) => boolean;
  };
  const legacy = eslintRequire("minimatch") as (
    path: string,
    pattern: string,
    options: { dot: boolean },
  ) => boolean;
  expect(parserRequire("minimatch/package.json").version).toBe("11.0.8");
  expect(eslintRequire("minimatch/package.json").version).toBe("3.1.5");
  expect(typeof legacy).toBe("function");
  for (const match of [modern.minimatch, legacy]) {
    expect(match("src/lib/schemas.ts", "src/**/*.ts", { dot: true })).toBe(true);
    expect(match("src/lib/schemas.ts", "src/**/*.tsx", { dot: true })).toBe(false);
    expect(match(".config.ts", "*.ts", { dot: true })).toBe(true);
  }
});
