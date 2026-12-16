// Rules the owner set for Galti Guru. Client-safe: no maths engine in here.
export const TRIES_TO_UNLOCK = 3;
export const HINT_LADDER = 3;

export type Lang = "en" | "hi";

/** The final answer unlocks only after 3 tries, or after the whole hint ladder plus an explicit ask. */
export function canReveal(a: { tries: number; hintsUsed: number }): boolean {
  return a.tries >= TRIES_TO_UNLOCK || a.hintsUsed >= HINT_LADDER;
}

export const MISCONCEPTIONS = [
  "sign_error",
  "arithmetic_slip",
  "unit_conversion",
  "wrong_formula",
  "expansion_or_factoring",
  "moving_terms",
  "problem_setup",
  "concept_gap",
] as const;
export type Misconception = (typeof MISCONCEPTIONS)[number];

export const MISCONCEPTION_LABELS: Record<Misconception, Record<Lang, string>> = {
  sign_error: { en: "Sign error", hi: "चिह्न (+/−) की गलती" },
  arithmetic_slip: { en: "Calculation slip", hi: "गणना की गलती" },
  unit_conversion: { en: "Unit conversion", hi: "इकाई बदलने की गलती" },
  wrong_formula: { en: "Wrong formula", hi: "गलत सूत्र" },
  expansion_or_factoring: { en: "Expanding or factoring", hi: "विस्तार / गुणनखंड की गलती" },
  moving_terms: { en: "Moving terms across =", hi: "पद इधर-उधर करने की गलती" },
  problem_setup: { en: "Setting up the equation", hi: "समीकरण बनाने की गलती" },
  concept_gap: { en: "Concept not clear", hi: "अवधारणा स्पष्ट नहीं" },
};

export function misconceptionLabel(tag: string, lang: Lang): string {
  const entry = (MISCONCEPTION_LABELS as Record<string, Record<Lang, string> | undefined>)[tag];
  return entry ? entry[lang] : tag;
}

const DEVANAGARI = "०१२३४५६७८९";

function numbersIn(text: string): number[] {
  const ascii = text
    .replace(/[०-९]/g, (d) => String(DEVANAGARI.indexOf(d)))
    .replace(/[−–]/g, "-");
  const found = ascii.match(/-?\d+(?:\.\d+)?/g) ?? [];
  return found.map(Number).filter((n) => Number.isFinite(n));
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= 5e-3 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9;
}

/**
 * True when tutor text contains an answer value that the student has not already
 * seen in the problem or written themselves. Backstop against jailbreaks.
 */
export function leaksAnswer(text: string, answers: number[], alreadyVisible: string): boolean {
  const visible = numbersIn(alreadyVisible).map(Math.abs);
  const said = numbersIn(text).map(Math.abs);
  return answers.some((answer) => {
    const target = Math.abs(answer);
    if (visible.some((v) => near(v, target))) return false;
    return said.some((s) => near(s, target));
  });
}
