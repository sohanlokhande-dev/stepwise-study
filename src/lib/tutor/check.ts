// Deterministic step checker. The AI only transcribes and explains; this decides what is wrong.
import { create, all } from "mathjs";

const math = create(all ?? {}, {});
const parse = math.parse.bind(math);
const blocked = () => {
  throw new Error("disabled");
};
// Expressions come from student input, so remove everything that can define or run code.
math.import(
  {
    import: blocked,
    createUnit: blocked,
    evaluate: blocked,
    parse: blocked,
    simplify: blocked,
    derivative: blocked,
    resolve: blocked,
    reviver: blocked,
  },
  { override: true },
);

export type Scope = Record<string, number>;
export type LineStatus = "ok" | "wrong" | "unchecked";

export function evalSide(expr: string, scope: Scope): number | null {
  try {
    const value: unknown = parse(expr).evaluate({ ...scope });
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function approx(a: number, b: number, tol: number, zeroBand: number): boolean {
  if (Math.abs(a) < zeroBand && Math.abs(b) < zeroBand) return true;
  return Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b)) + 1e-12;
}

function zeroBandFor(scope: Scope): number {
  const biggest = Math.max(1, ...Object.values(scope).map(Math.abs));
  return 1e-6 * biggest * biggest;
}

function splitSides(line: string): string[] | null {
  if (!line.trim() || line.length > 300 || /[<>!;]/.test(line)) return null;
  const parts = line.split("=").map((p) => p.trim());
  if (parts.length < 2 || parts.some((p) => p === "")) return null;
  return parts;
}

function holds(parts: string[], scope: Scope, tol: number): boolean | null {
  const values = parts.map((p) => evalSide(p, scope));
  const first = values[0];
  if (first == null) return null;
  const band = zeroBandFor(scope);
  for (const v of values) {
    if (v == null) return null;
    if (!approx(first, v, tol, band)) return false;
  }
  return true;
}

/** A line true for only some solutions is fine only when it is a single branch, e.g. "x - 4 = 0". */
function isLinearBranch(parts: string[], scope: Scope, symbol: string): boolean {
  for (let k = 0; k + 1 < parts.length; k++) {
    const left = parts[k];
    const right = parts[k + 1];
    if (left == null || right == null) return false;
    for (const start of [0.37, 3.11]) {
      const f = [0, 1, 2].map((step) => {
        const s = { ...scope, [symbol]: start + step * 1.3 };
        const a = evalSide(left, s);
        const b = evalSide(right, s);
        return a == null || b == null ? null : a - b;
      });
      const [f0, f1, f2] = f;
      if (f0 == null || f1 == null || f2 == null) continue;
      const scale = Math.max(1, Math.abs(f0), Math.abs(f1), Math.abs(f2));
      if (Math.abs(f0 - 2 * f1 + f2) > 1e-6 * scale) return false;
    }
  }
  return true;
}

/**
 * Checks one written line against every verified solution of the problem.
 * A correct step must be true at the true solution; the first step that is not is the mistake.
 */
export function lineStatus(line: string, scopes: Scope[], tol = 2e-3): LineStatus {
  const parts = splitSides(line);
  if (!parts || scopes.length === 0) return "unchecked";
  const results = scopes.map((s) => holds(parts, s, tol));
  if (results.some((r) => r == null)) return "unchecked";
  if (results.every((r) => r === true)) return "ok";
  if (results.every((r) => r === false)) return "wrong";
  const firstScope = scopes[0];
  if (!firstScope) return "unchecked";
  const differing = Object.keys(firstScope).filter((key) =>
    scopes.some((s) => s[key] !== firstScope[key]),
  );
  const symbol = differing[0];
  if (differing.length !== 1 || symbol == null) return "ok";
  const holding = scopes[results.findIndex((r) => r === true)];
  return holding && isLinearBranch(parts, holding, symbol) ? "ok" : "wrong";
}

export type WorkingResult = {
  statuses: LineStatus[];
  wrongIndex: number | null;
  checked: number;
  solved: boolean;
};

export function checkWorking(lines: string[], scopes: Scope[], unknowns: string[]): WorkingResult {
  const statuses = lines.map((l) => lineStatus(l, scopes));
  const first = statuses.indexOf("wrong");
  const wrongIndex = first === -1 ? null : first;
  const checked = statuses.filter((s) => s !== "unchecked").length;
  let solved = false;
  if (wrongIndex === null) {
    solved = lines.some((line, i) => {
      if (statuses[i] !== "ok") return false;
      const sides = line.split("=").map((p) => p.trim());
      const name = sides[0];
      const last = sides[sides.length - 1];
      if (sides.length < 2 || name == null || last == null) return false;
      return unknowns.includes(name) && evalSide(last, {}) !== null;
    });
  }
  return { statuses, wrongIndex, checked, solved };
}

/** The model's own answer is trusted only if it satisfies the equations of the problem. */
export function verifySolution(equations: string[], scopes: Scope[]): boolean {
  if (equations.length === 0 || scopes.length === 0) return false;
  return equations.every((eq) => {
    const parts = splitSides(eq);
    return !!parts && scopes.every((s) => holds(parts, s, 1e-6) === true);
  });
}

/** Adds the student's own symbols (e.g. their x for the problem's a) to each solution. */
export function withDefinitions(scopes: Scope[], definitions: { symbol: string; expression: string }[]): Scope[] {
  return scopes.map((scope) => {
    const extended = { ...scope };
    for (const def of definitions) {
      if (!/^[A-Za-z_]\w{0,23}$/.test(def.symbol) || def.symbol in extended) continue;
      const value = evalSide(def.expression, extended);
      if (value !== null) extended[def.symbol] = value;
    }
    return extended;
  });
}
