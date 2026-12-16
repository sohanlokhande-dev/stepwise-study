// Orchestration + all writes. Attempts, turns and answers are written here only, with the service
// role, after the caller's id is verified by requireSupabaseAuth. Students cannot edit counts.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { GatewayError } from "@lovable.dev/ai-gateway";
import * as ai from "./ai.server";
import { checkWorking, verifySolution, withDefinitions, type Scope } from "./check";
import { canReveal, HINT_LADDER, leaksAnswer, TRIES_TO_UNLOCK, type Lang } from "./rules";

export class UserError extends Error {}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function safe<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, error: error.message };
    console.error(error);
    if (error instanceof GatewayError && error.httpStatus === 402) {
      return { ok: false, error: "The tutor is out of AI credits. Please tell the app owner." };
    }
    if (error instanceof GatewayError && error.httpStatus === 429) {
      return { ok: false, error: "The tutor is busy right now. Please try again in a minute." };
    }
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}


const SAFE_FALLBACK: Record<Lang, string> = {
  en: "I can't give the answer away, but look again at the step where the two sides stopped matching. What changed between that line and the one before?",
  hi: "मैं उत्तर नहीं बता सकता, पर उस स्टेप को दोबारा देखो जहाँ दोनों पक्ष बराबर नहीं रहे। उस लाइन और उससे पहले वाली लाइन में क्या बदला?",
};

type Secret = { constants: Scope; sets: Scope[]; unknowns: string[] };

function toSecret(solved: ai.Solved): { secret: Secret; scopes: Scope[] } {
  const constants: Scope = {};
  for (const c of solved.constants) constants[c.symbol] = c.value;
  const sets = solved.solutions.map((s) => {
    const set: Scope = {};
    for (const v of s.values) set[v.symbol] = v.value;
    return set;
  });
  return {
    secret: { constants, sets, unknowns: solved.unknowns },
    scopes: sets.map((set) => ({ ...constants, ...set })),
  };
}

async function solveVerified<T extends ai.Solved>(run: (retryNote?: string) => Promise<T>): Promise<T> {
  let note: string | undefined;
  for (let i = 0; i < 2; i++) {
    const solved = await run(note);
    const { scopes } = toSecret(solved);
    if (verifySolution(solved.equations, scopes)) return solved;
    note = "the solutions did not satisfy the equations when substituted. Fix the equations or the values.";
  }
  throw new UserError("I could not verify this question with a maths check. Please check the values or try a clearer photo.");
}

async function saveAttempt(
  userId: string,
  input: { problem: string; givens: ai.Given[]; subject: string; lang: Lang; practiceFor?: string },
  solved: ai.Solved,
) {
  const { secret } = toSecret(solved);
  const { data: member } = await supabaseAdmin
    .from("class_members")
    .select("class_id")
    .eq("student_id", userId)
    .maybeSingle();
  const { data: attempt, error } = await supabaseAdmin
    .from("attempts")
    .insert({
      student_id: userId,
      class_id: member?.class_id ?? null,
      subject: input.subject,
      problem_text: input.problem,
      givens: input.givens,
      language: input.lang,
      practice_for: input.practiceFor ?? null,
    })
    .select("id")
    .single();
  if (error || !attempt) throw new Error(error?.message ?? "could not save attempt");
  const { error: secretError } = await supabaseAdmin.from("attempt_secrets").insert({
    attempt_id: attempt.id,
    equations: solved.equations,
    solutions: secret,
    answer_text: `${solved.answer_text}\n\n${solved.worked_solution}`,
    verified: true,
  });
  if (secretError) throw new Error(secretError.message);
  return attempt.id;
}

export async function startAttempt(
  userId: string,
  input: { problem: string; givens: ai.Given[]; subject: string; lang: Lang },
) {
  const solved = await solveVerified((retryNote) =>
    ai.solveProblem({ problem: input.problem, givens: input.givens, lang: input.lang, ...(retryNote ? { retryNote } : {}) }),
  );
  return { attemptId: await saveAttempt(userId, input, solved) };
}

async function loadOwned(userId: string, attemptId: string) {
  const { data: attempt } = await supabaseAdmin.from("attempts").select("*").eq("id", attemptId).maybeSingle();
  if (!attempt || attempt.student_id !== userId) throw new UserError("Question not found.");
  const { data: row } = await supabaseAdmin
    .from("attempt_secrets")
    .select("*")
    .eq("attempt_id", attemptId)
    .maybeSingle();
  if (!row) throw new UserError("Question not found.");
  const secret = row.solutions as unknown as Secret;
  const lang: Lang = attempt.language === "hi" ? "hi" : "en";
  const answers = secret.sets.flatMap((set) => secret.unknowns.map((u) => set[u]).filter((v) => v != null));
  return { attempt, secret, lang, answers, answerText: row.answer_text };
}

async function lastWorking(attemptId: string): Promise<string> {
  const { data } = await supabaseAdmin
    .from("turns")
    .select("input")
    .eq("attempt_id", attemptId)
    .eq("kind", "try")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.input ?? "";
}

/** Whatever the model was talked into, an answer value never reaches the student through tutor text. */
function guard(text: string, ctx: { answers: number[]; lang: Lang }, visible: string): string {
  return leaksAnswer(text, ctx.answers, visible) ? SAFE_FALLBACK[ctx.lang] : text;
}

export async function submitWorking(userId: string, input: { attemptId: string; text?: string; image?: string }) {
  const ctx = await loadOwned(userId, input.attemptId);
  const symbols = [...Object.keys(ctx.secret.constants), ...ctx.secret.unknowns];
  const { lines, definitions } = await ai.transcribeWorking({
    problem: ctx.attempt.problem_text,
    symbols,
    ...(input.text ? { text: input.text } : {}),
    ...(input.image ? { image: input.image } : {}),
  });
  const scopes = withDefinitions(
    ctx.secret.sets.map((set) => ({ ...ctx.secret.constants, ...set })),
    definitions,
  );
  const names = [...ctx.secret.unknowns, ...definitions.map((d) => d.symbol)];
  const result = checkWorking(lines.map((l) => l.math), scopes, names);
  if (result.checked === 0) {
    throw new UserError("I could not find any maths steps to check. Write one step per line and try again.");
  }
  const marked = lines.map((l, i) => ({ original: l.original, status: result.statuses[i] ?? "unchecked" }));
  const written = lines.map((l) => l.original).join("\n");

  let reply: string;
  let misconception: string | null = null;
  if (result.solved) {
    reply = ctx.lang === "hi" ? "बिल्कुल सही! हर स्टेप जाँच में सही निकला।" : "Correct! Every step passed the check.";
  } else {
    const explained = await ai.explainMistake({
      problem: ctx.attempt.problem_text,
      lines: marked,
      wrongIndex: result.wrongIndex,
      lang: ctx.lang,
    });
    reply = guard(explained.message, ctx, `${ctx.attempt.problem_text}\n${written}`);
    if (result.wrongIndex !== null) misconception = explained.misconception;
  }

  await supabaseAdmin.from("turns").insert({
    attempt_id: ctx.attempt.id,
    student_id: userId,
    class_id: ctx.attempt.class_id,
    kind: "try",
    input: written,
    lines: marked,
    wrong_line: result.wrongIndex,
    misconception,
    reply,
  });
  await supabaseAdmin
    .from("attempts")
    .update({ tries: ctx.attempt.tries + 1, solved: ctx.attempt.solved || result.solved })
    .eq("id", ctx.attempt.id);
  return { solved: result.solved };
}

export async function getHint(userId: string, attemptId: string) {
  const ctx = await loadOwned(userId, attemptId);
  if (ctx.attempt.hints_used >= HINT_LADDER) throw new UserError("You have used all 3 hints.");
  const level = ctx.attempt.hints_used + 1;
  const working = await lastWorking(attemptId);
  const text = await ai.giveHint({ problem: ctx.attempt.problem_text, lastWorking: working, level, lang: ctx.lang });
  await supabaseAdmin.from("turns").insert({
    attempt_id: attemptId,
    student_id: userId,
    class_id: ctx.attempt.class_id,
    kind: "hint",
    input: String(level),
    reply: guard(text, ctx, `${ctx.attempt.problem_text}\n${working}`),
  });
  await supabaseAdmin.from("attempts").update({ hints_used: level }).eq("id", attemptId);
  return { level };
}

export async function askDoubt(userId: string, input: { attemptId: string; question: string }) {
  const ctx = await loadOwned(userId, input.attemptId);
  const working = await lastWorking(input.attemptId);
  const text = await ai.answerDoubt({
    problem: ctx.attempt.problem_text,
    lastWorking: working,
    question: input.question,
    lang: ctx.lang,
  });
  await supabaseAdmin.from("turns").insert({
    attempt_id: input.attemptId,
    student_id: userId,
    class_id: ctx.attempt.class_id,
    kind: "doubt",
    input: input.question,
    // The student's own message is not "already visible" evidence: a guessed value must not unlock a confirmation.
    reply: guard(text, ctx, `${ctx.attempt.problem_text}\n${working}`),
  });
  return { ok: true };
}

export async function revealAnswer(userId: string, attemptId: string) {
  const ctx = await loadOwned(userId, attemptId);
  const allowed =
    ctx.attempt.solved || canReveal({ tries: ctx.attempt.tries, hintsUsed: ctx.attempt.hints_used });
  if (!allowed) {
    return {
      unlocked: false,
      triesLeft: Math.max(0, TRIES_TO_UNLOCK - ctx.attempt.tries),
      hintsLeft: Math.max(0, HINT_LADDER - ctx.attempt.hints_used),
    };
  }
  if (!ctx.attempt.revealed) {
    await supabaseAdmin.from("turns").insert({
      attempt_id: attemptId,
      student_id: userId,
      class_id: ctx.attempt.class_id,
      kind: "reveal",
      reply: ctx.answerText,
    });
    await supabaseAdmin.from("attempts").update({ revealed: true }).eq("id", attemptId);
  }
  return { unlocked: true, triesLeft: 0, hintsLeft: 0 };
}

export async function practice(userId: string, attemptId: string) {
  const ctx = await loadOwned(userId, attemptId);
  const { data: last } = await supabaseAdmin
    .from("turns")
    .select("misconception")
    .eq("attempt_id", attemptId)
    .not("misconception", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const misconception = last?.misconception ?? "concept_gap";
  const made = await solveVerified((retryNote) =>
    ai.makePractice({
      problem: ctx.attempt.problem_text,
      misconception,
      lang: ctx.lang,
      ...(retryNote ? { retryNote } : {}),
    }),
  );
  const id = await saveAttempt(
    userId,
    { problem: made.problem_text, givens: made.givens, subject: ctx.attempt.subject, lang: ctx.lang, practiceFor: misconception },
    made,
  );
  return { attemptId: id };
}
