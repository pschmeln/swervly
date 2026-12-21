import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every API route under src/app/api wraps its handlers in handle() (which logs
 * and reports failures) and takes the user from apiUser() or apiOnboardedUser(),
 * never from the request. A route that reads a JSON body does it through
 * parseBody(), which validates with zod.
 *
 * Allowlist: src/app/invite/[code]/route.ts is a public redirect that sets a
 * cookie. It is outside src/app/api and is not checked here.
 */

const ROOT = path.resolve(__dirname, "..");
const API = path.join(ROOT, "src", "app", "api");
const METHODS = "GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS";

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

const exportedHandler = new RegExp(
  "^export\\s+(?:(async)\\s+function\\s+(" + METHODS + ")\\b|const\\s+(" + METHODS + ")\\s*=\\s*([^;]*))",
  "gm",
);

describe("API routes use handle(), the auth helpers and parseBody", () => {
  const files = routeFiles(API);

  it("finds the API routes", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("wraps every exported handler in handle()", () => {
    const bad: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(exportedHandler)) {
        const rel = path.relative(ROOT, file);
        if (m[1] || m[2]) bad.push(rel + ": export async function " + m[2] + " is not wrapped in handle()");
        else if (!/^handle\(/.test(m[4].trim())) bad.push(rel + ": " + m[3] + " is not wrapped in handle()");
      }
    }
    expect(bad).toEqual([]);
  });

  it("takes the user from apiUser() or apiOnboardedUser()", () => {
    const bad = files
      .filter((file) => !/\b(apiUser|apiOnboardedUser)\s*\(/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));
    expect(bad).toEqual([]);
  });

  it("reads JSON bodies only through parseBody()", () => {
    const bad = files
      .filter((file) => {
        const src = readFileSync(file, "utf8");
        return /\breq(uest)?\.json\s*\(/.test(src) && !/\bparseBody\s*\(/.test(src);
      })
      .map((file) => path.relative(ROOT, file));
    expect(bad).toEqual([]);
  });
});
