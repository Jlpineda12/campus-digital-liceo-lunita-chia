import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

/**
 * Frontera cliente/servidor: ningún componente "use client" puede arrastrar el ORM, la
 * conexión a la base ni módulos de servidor al navegador (pesa ~55 KB y expone el esquema).
 * Recorre las importaciones estáticas (no las `import type`) desde cada archivo de cliente.
 */
const SRC = path.resolve(import.meta.dirname, "..");
const FORBIDDEN = [/^drizzle-orm/, /^pg$/, /^nodemailer$/, /^exceljs$/, /^@\/db(\/|$)/, /^server-only$/];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name.startsWith("._") || name === "node_modules") return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return listFiles(full);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

const files = listFiles(SRC);
const sources = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (sources.has(candidate)) return candidate;
  }
  return null;
}

function runtimeImports(file: string): string[] {
  const src = sources.get(file) ?? "";
  return [...src.matchAll(/^import\s+(?!type\s)[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1] ?? "");
}

/** Cadena de importaciones que llega a un módulo prohibido, o `null`. */
function forbiddenChain(file: string, seen = new Set<string>()): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  for (const spec of runtimeImports(file)) {
    if (FORBIDDEN.some((re) => re.test(spec))) return [file, spec];
    const next = resolveImport(file, spec);
    // Las Server Actions ("use server") se llaman por referencia: no viajan al cliente.
    if (next && !/^["']use server["']/m.test(sources.get(next) ?? "")) {
      const chain = forbiddenChain(next, seen);
      if (chain) return [file, ...chain];
    }
  }
  return null;
}

describe("Frontera cliente/servidor", () => {
  it("ningún componente de cliente importa el ORM ni módulos de servidor", () => {
    const offenders = files
      .filter((f) => /^["']use client["']/m.test(sources.get(f) ?? ""))
      .map((f) => forbiddenChain(f))
      .filter((chain): chain is string[] => chain !== null)
      .map((chain) => chain.map((p) => path.relative(SRC, p)).join(" → "));
    assert.deepEqual(offenders, []);
  });
});
