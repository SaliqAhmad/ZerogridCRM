import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

// Public authentication entry points are intentional: recovery configuration and
// invitation-token inspection/registration must work before an account signs in.
// Keep this inventory explicit; this is a regression tripwire, not a proof that
// an endpoint's authorization is correct.
const publicEndpoints = new Map([
  ["src/lib/auth.functions.ts:getPasswordResetRedirect", { method: "GET" }],
  [
    "src/lib/manual-invitations.functions.ts:inspectManualInvitation",
    { method: "POST", guard: "getManualInvitation" },
  ],
  [
    "src/lib/manual-invitations.functions.ts:registerFromInvitation",
    { method: "POST", guard: "registerManualInvitee" },
  ],
]);
const seenPublicEndpoints = new Set();
function files(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(path, entry.name)) : [join(path, entry.name)],
  );
}
let checked = 0;
for (const file of files("src").filter((path) => path.endsWith(".functions.ts"))) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const chain = [];
      let expression = declaration.initializer;
      while (
        expression &&
        ts.isCallExpression(expression) &&
        ts.isPropertyAccessExpression(expression.expression)
      ) {
        chain.push({ name: expression.expression.name.text, args: expression.arguments });
        expression = expression.expression.expression;
      }
      if (
        !expression ||
        !ts.isCallExpression(expression) ||
        expression.expression.getText(source) !== "createServerFn"
      )
        continue;
      checked++;
      const id = `${relative(".", file).replaceAll("\\", "/")}:${declaration.name.getText(source)}`;
      const endpoint = publicEndpoints.get(id);
      if (endpoint) {
        if (!expression.arguments[0]?.getText(source).includes(JSON.stringify(endpoint.method)))
          throw new Error(`Public function method changed: ${id}`);
        if (
          endpoint.guard &&
          (!chain.some((item) => item.name === "validator") ||
            !chain.some(
              (item) =>
                item.name === "handler" &&
                item.args.some((arg) => arg.getText(source).includes(endpoint.guard)),
            ))
        )
          throw new Error(`Public invitation guard changed: ${id}`);
        seenPublicEndpoints.add(id);
        continue;
      }
      if (
        !chain.some(
          (item) =>
            item.name === "middleware" &&
            item.args.some((arg) => arg.getText(source).includes("requireSupabaseAuth")),
        )
      )
        throw new Error(`Server function is missing authentication middleware: ${id}`);
    }
  }
}
if (checked === 0 || seenPublicEndpoints.size !== publicEndpoints.size)
  throw new Error("Server authentication inventory is incomplete.");
console.log(
  `Authentication middleware inventory passed for ${checked} server functions (${publicEndpoints.size} documented public authentication entry points).`,
);
