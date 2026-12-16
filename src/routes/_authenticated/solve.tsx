import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Camera, Check, Lightbulb, Loader2, Lock, LockOpen, Plus, Send, Target, X } from "lucide-react";
import { MicButton } from "@/components/MicButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { fileToDataUrl } from "@/lib/image";
import {
  askDoubtFn,
  getHintFn,
  practiceFn,
  readProblemFn,
  revealAnswerFn,
  startAttemptFn,
  submitWorkingFn,
} from "@/lib/tutor.functions";
import { strings } from "@/lib/tutor/i18n";
import { canReveal, HINT_LADDER, misconceptionLabel, TRIES_TO_UNLOCK, type Lang } from "@/lib/tutor/rules";

export const Route = createFileRoute("/_authenticated/solve")({
  head: () => ({ meta: [{ title: "Solve — Galti Guru" }, { name: "robots", content: "noindex" }] }),
  component: Solve,
});

type Given = { label: string; symbol: string; value: number; unit: string };
type Draft = { subject: "math" | "physics"; problem: string; givens: Given[]; working: string };
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const linesZ = z.array(z.object({ original: z.string(), status: z.string() })).catch([]);
const givensZ = z
  .array(z.object({ label: z.string(), symbol: z.string(), value: z.number(), unit: z.string() }))
  .catch([]);

function PhotoButton({ label, onPick }: { label: string; onPick: (dataUrl: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            onPick(await fileToDataUrl(file));
          } catch {
            toast.error("Could not open that photo. Try another one.");
          }
        }}
      />
      <Button type="button" variant="outline" onClick={() => input.current?.click()}>
        <Camera />
        {label}
      </Button>
    </>
  );
}

function Solve() {
  const { userId } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const [lang, setLang] = useState<Lang>("en");
  const t = strings[lang];

  // null = resume the latest open question, "new" = blank start
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [working, setWorking] = useState("");
  const [workingPhoto, setWorkingPhoto] = useState<string | null>(null);
  const [doubt, setDoubt] = useState("");
  const [code, setCode] = useState("");

  const readProblem = useServerFn(readProblemFn);
  const startAttempt = useServerFn(startAttemptFn);
  const submitWorking = useServerFn(submitWorkingFn);
  const getHint = useServerFn(getHintFn);
  const askDoubt = useServerFn(askDoubtFn);
  const revealAnswer = useServerFn(revealAnswerFn);
  const practice = useServerFn(practiceFn);

  const attemptQ = useQuery({
    queryKey: ["attempt", attemptId ?? "latest"],
    enabled: attemptId !== "new",
    queryFn: async () => {
      const base = supabase.from("attempts").select("*");
      const { data: attempt } = attemptId
        ? await base.eq("id", attemptId).maybeSingle()
        : await base
            .eq("student_id", userId)
            .eq("solved", false)
            .eq("revealed", false)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
      if (!attempt) return null;
      const { data: turns } = await supabase
        .from("turns")
        .select("*")
        .eq("attempt_id", attempt.id)
        .order("created_at")
        .limit(200);
      return { attempt, turns: turns ?? [] };
    },
  });

  const classQ = useQuery({
    queryKey: ["my-class"],
    queryFn: async () => {
      const { data } = await supabase.from("class_members").select("classes(name)").eq("student_id", userId).maybeSingle();
      return data?.classes?.name ?? null;
    },
  });

  // One mutation for every tutor action: shows one spinner, toasts the error, refreshes the conversation.
  const action = useMutation({
    mutationFn: (v: { name: string; job: () => Promise<void> }) => v.job(),
    onError: () => toast.error("Something went wrong. Please try again."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["attempt"] }),
  });
  function act<T>(job: { name: string; run: () => Promise<Result<T>>; done?: (data: T) => void }) {
    action.mutate({
      name: job.name,
      job: async () => {
        const result = await job.run();
        if (!result.ok) toast.error(result.error);
        else job.done?.(result.data);
      },
    });
  }
  const busy = action.isPending ? action.variables?.name : null;

  const current = attemptId === "new" ? null : (attemptQ.data ?? null);

  function reset() {
    setAttemptId("new");
    setText("");
    setPhoto(null);
    setDraft(null);
    setWorking("");
    setWorkingPhoto(null);
    setDoubt("");
  }

  async function joinClass() {
    const { data, error } = await supabase.rpc("join_class", { _code: code });
    if (error) {
      toast.error("That class code was not found.");
      return;
    }
    toast.success(`Joined ${data}`);
    setCode("");
    void queryClient.invalidateQueries({ queryKey: ["my-class"] });
  }

  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          {classQ.data ? (
            <span className="rounded-full bg-accent px-3 py-1 font-medium text-accent-foreground">
              {t.yourClass}: {classQ.data}
            </span>
          ) : (
            <>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder={t.classCode}
                aria-label={t.classCode}
                maxLength={6}
                className="h-9 w-32"
              />
              <Button size="sm" variant="outline" onClick={joinClass} disabled={code.length < 4}>
                {t.joinClass}
              </Button>
            </>
          )}
        </div>
        <div className="flex rounded-full border border-border bg-card p-0.5" role="group" aria-label="Language">
          {(["en", "hi"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${
                lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              {l === "en" ? "English" : "हिन्दी"}
            </button>
          ))}
        </div>
      </div>

      {attemptQ.isLoading && attemptId !== "new" ? (
        <div className="flex justify-center py-20">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : current ? (
        Workspace()
      ) : draft ? (
        Confirm()
      ) : (
        Ask()
      )}
    </main>
  );

  // ---------- Step 1: ask ----------
  function Ask() {
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <h1 className="text-2xl font-extrabold">{t.askTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.askHelp}</p>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.problemPlaceholder}
          rows={4}
          className="mt-4 text-base"
        />
        {photo && (
          <div className="mt-3 flex items-center gap-3">
            <img src={photo} alt={t.photoAdded} className="h-20 rounded-lg border border-border object-cover" />
            <Button variant="ghost" size="sm" onClick={() => setPhoto(null)}>
              <X /> {t.photoAdded}
            </Button>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <PhotoButton label={t.photo} onPick={setPhoto} />
          <MicButton speak={t.speak} stop={t.stop} onText={(spoken) => setText((old) => (old ? `${old} ${spoken}` : spoken))} />
          <Button
            className="ml-auto"
            disabled={!!busy || (!text.trim() && !photo)}
            onClick={() =>
              act({
                name: "read",
                run: () => readProblem({ data: { ...(text.trim() ? { text } : {}), ...(photo ? { image: photo } : {}) } }),
                done: (read) =>
                  setDraft({ subject: read.subject, problem: read.problem_text, givens: read.givens, working: read.working_text }),
              })
            }
          >
            {busy === "read" && <Loader2 className="animate-spin" />}
            {t.read}
          </Button>
        </div>
      </section>
    );
  }

  // ---------- Step 2: confirm what was read ----------
  function Confirm() {
    if (!draft) return null;
    return (
      <section className="rounded-2xl border border-border bg-card p-5">
        <h1 className="text-2xl font-extrabold">{t.confirmTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.confirmHelp}</p>
        <Textarea
          value={draft.problem}
          onChange={(e) => setDraft({ ...draft, problem: e.target.value })}
          rows={4}
          aria-label={t.question}
          className="mt-4 text-base"
        />
        <h2 className="mt-5 text-base font-bold">{t.values}</h2>
        {draft.givens.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{t.noValues}</p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {draft.givens.map((g, i) => (
              <li key={g.symbol + i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <span className="min-w-0 truncate text-sm">
                  {g.label} <span className="font-mono text-muted-foreground">({g.symbol})</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Input
                    type="number"
                    step="any"
                    aria-label={g.label}
                    value={Number.isFinite(g.value) ? g.value : ""}
                    onChange={(e) => {
                      const givens = draft.givens.map((old, j) => (j === i ? { ...old, value: e.target.valueAsNumber } : old));
                      setDraft({ ...draft, givens });
                    }}
                    className="h-9 w-28 font-mono"
                  />
                  <span className="w-12 text-sm text-muted-foreground">{g.unit}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={() => setDraft(null)} disabled={!!busy}>
            {t.back}
          </Button>
          <Button
            disabled={!!busy || draft.problem.trim().length < 3 || draft.givens.some((g) => !Number.isFinite(g.value))}
            onClick={() =>
              act({
                name: "start",
                run: () => startAttempt({ data: { problem: draft.problem, givens: draft.givens, subject: draft.subject, lang } }),
                done: ({ attemptId: id }) => {
                  setWorking(draft.working);
                  setAttemptId(id);
                  setDraft(null);
                },
              })
            }
          >
            {busy === "start" ? <Loader2 className="animate-spin" /> : <Check />}
            {t.confirm}
          </Button>
        </div>
      </section>
    );
  }

  // ---------- Step 3: work on it with the tutor ----------
  function Workspace() {
    if (!current) return null;
    const { attempt, turns } = current;
    const id = attempt.id;
    const done = attempt.solved || attempt.revealed;
    const unlocked = attempt.solved || canReveal({ tries: attempt.tries, hintsUsed: attempt.hints_used });
    const hasMistake = turns.some((turn) => turn.misconception);
    const givens = givensZ.parse(attempt.givens);

    return (
      <div className="grid gap-4">
        <section className="paper rounded-2xl border border-border py-4 pl-12 pr-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg font-bold">{attempt.practice_for ? t.practiceTag : t.question}</h1>
            <div className="flex gap-2 text-xs font-semibold">
              <span className="rounded-full bg-accent px-2.5 py-1 text-accent-foreground">
                {t.tries} {Math.min(attempt.tries, TRIES_TO_UNLOCK)}/{TRIES_TO_UNLOCK}
              </span>
              <span className="rounded-full bg-accent px-2.5 py-1 text-accent-foreground">
                {t.hints} {attempt.hints_used}/{HINT_LADDER}
              </span>
            </div>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-base leading-8">{attempt.problem_text}</p>
          {givens.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {givens.map((g) => (
                <span key={g.symbol} className="rounded-md bg-card px-2 py-0.5 font-mono text-sm ring-1 ring-border">
                  {g.symbol} = {g.value} {g.unit}
                </span>
              ))}
            </div>
          )}
        </section>

        {turns.map((turn) => {
          const lines = linesZ.parse(turn.lines);
          return (
            <article key={turn.id} className="grid gap-2">
              {turn.kind === "try" && (
                <ol className="rounded-xl border border-border bg-card p-3 font-mono text-sm">
                  {lines.map((line, i) => {
                    const wrong = turn.wrong_line === i;
                    return (
                      <li
                        key={i}
                        className={`grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-2 rounded-md px-2 py-1 ${
                          wrong ? "bg-mistake-soft font-semibold text-mistake" : ""
                        }`}
                      >
                        <span className="text-muted-foreground">{i + 1}.</span>
                        <span className="min-w-0 break-words">{line.original}</span>
                        <span className="shrink-0 font-sans text-xs">
                          {wrong ? (
                            <span className="inline-flex items-center gap-1">
                              <X className="size-4" /> {t.firstMistake}
                            </span>
                          ) : line.status === "ok" ? (
                            <Check className="size-4 text-correct" aria-label="ok" />
                          ) : line.status === "wrong" ? (
                            <X className="size-4 text-muted-foreground" aria-label="wrong" />
                          ) : (
                            <span className="text-muted-foreground">{t.notChecked}</span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {turn.kind === "doubt" && (
                <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-primary-foreground">
                  {turn.input}
                </p>
              )}
              <div
                className={`max-w-[92%] rounded-2xl rounded-bl-sm border px-4 py-3 ${
                  turn.kind === "reveal" ? "border-correct bg-correct-soft" : "border-border bg-card"
                }`}
              >
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {turn.kind === "hint" ? `${t.hintLabel} ${turn.input}/${HINT_LADDER}` : turn.kind === "reveal" ? t.answer : t.guru}
                  {turn.misconception && (
                    <span className="ml-2 rounded-full bg-mistake-soft px-2 py-0.5 normal-case text-mistake">
                      {misconceptionLabel(turn.misconception, lang)}
                    </span>
                  )}
                </p>
                <p className="whitespace-pre-wrap leading-relaxed">{turn.reply}</p>
              </div>
            </article>
          );
        })}

        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t.thinking}
          </p>
        )}

        {!done && (
          <section className="rounded-2xl border border-border bg-card p-4">
            <label htmlFor="working" className="text-sm font-bold">
              {t.workingLabel}
            </label>
            <Textarea
              id="working"
              value={working}
              onChange={(e) => setWorking(e.target.value)}
              placeholder={t.workingPlaceholder}
              rows={5}
              className="mt-2 font-mono text-base"
            />
            {workingPhoto && (
              <div className="mt-2 flex items-center gap-3">
                <img src={workingPhoto} alt={t.photoAdded} className="h-16 rounded-lg border border-border object-cover" />
                <Button variant="ghost" size="sm" onClick={() => setWorkingPhoto(null)}>
                  <X /> {t.photoAdded}
                </Button>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <PhotoButton label={t.workingPhoto} onPick={setWorkingPhoto} />
              <MicButton speak={t.speak} stop={t.stop} onText={(spoken) => setWorking((old) => (old ? `${old}\n${spoken}` : spoken))} />
              <Button
                className="ml-auto"
                disabled={!!busy || (!working.trim() && !workingPhoto)}
                onClick={() =>
                  act({
                    name: "check",
                    run: () =>
                      submitWorking({
                        data: { attemptId: id, ...(working.trim() ? { text: working } : {}), ...(workingPhoto ? { image: workingPhoto } : {}) },
                      }),
                    done: () => setWorkingPhoto(null),
                  })
                }
              >
                <Check />
                {t.check}
              </Button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                disabled={!!busy || attempt.hints_used >= HINT_LADDER}
                onClick={() => act({ name: "hint", run: () => getHint({ data: { attemptId: id } }) })}
              >
                <Lightbulb />
                {t.hint} {Math.min(attempt.hints_used + 1, HINT_LADDER)}/{HINT_LADDER}
              </Button>
              <Button
                variant={unlocked ? "default" : "outline"}
                disabled={!!busy}
                onClick={() =>
                  act({
                    name: "reveal",
                    run: () => revealAnswer({ data: { attemptId: id } }),
                    done: (r) => {
                      if (!r.unlocked) toast.info(`${t.locked} · ${r.triesLeft} ${t.triesLeft}`);
                    },
                  })
                }
              >
                {unlocked ? <LockOpen /> : <Lock />}
                {t.showAnswer}
              </Button>
              {!unlocked && <span className="text-xs text-muted-foreground">{t.locked}</span>}
            </div>

            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!doubt.trim()) return;
                act({
                  name: "doubt",
                  run: () => askDoubt({ data: { attemptId: id, question: doubt } }),
                  done: () => setDoubt(""),
                });
              }}
            >
              <Input
                value={doubt}
                onChange={(e) => setDoubt(e.target.value)}
                placeholder={t.doubtPlaceholder}
                aria-label={t.doubt}
                maxLength={1000}
              />
              <MicButton speak={t.speak} stop={t.stop} onText={(spoken) => setDoubt(spoken.slice(0, 1000))} />
              <Button type="submit" variant="secondary" disabled={!!busy || !doubt.trim()} aria-label={t.send}>
                <Send />
              </Button>
            </form>
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          {hasMistake && (
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                act({
                  name: "practice",
                  run: () => practice({ data: { attemptId: id } }),
                  done: ({ attemptId: next }) => {
                    setWorking("");
                    setAttemptId(next);
                  },
                })
              }
            >
              <Target />
              {t.practice}
            </Button>
          )}
          <Button variant="outline" onClick={reset} disabled={!!busy}>
            <Plus />
            {t.newQuestion}
          </Button>
        </div>
      </div>
    );
  }
}
