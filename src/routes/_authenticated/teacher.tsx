import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { misconceptionLabel } from "@/lib/tutor/rules";

export const Route = createFileRoute("/_authenticated/teacher")({
  head: () => ({ meta: [{ title: "Class dashboard — Galti Guru" }, { name: "robots", content: "noindex" }] }),
  component: Teacher,
});

const linesZ = z.array(z.object({ original: z.string(), status: z.string() })).catch([]);

function Teacher() {
  const { userId } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  const roleQ = useQuery({
    queryKey: ["is-teacher"],
    queryFn: async () => {
      const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "teacher" });
      return data === true;
    },
  });

  const classesQ = useQuery({
    queryKey: ["classes"],
    enabled: roleQ.data === true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("classes")
        .select("id, name, join_code")
        .eq("teacher_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const classId = picked ?? classesQ.data?.[0]?.id ?? null;
  const selected = classesQ.data?.find((c) => c.id === classId);

  const statsQ = useQuery({
    queryKey: ["class-stats", classId],
    enabled: !!classId,
    queryFn: async () => {
      if (!classId) return null;
      const [summary, members, recent] = await Promise.all([
        supabase.rpc("class_misconceptions", { _class_id: classId }),
        supabase.from("class_members").select("student_id", { count: "exact", head: true }).eq("class_id", classId),
        supabase
          .from("turns")
          .select("id, student_id, misconception, wrong_line, lines, created_at")
          .eq("class_id", classId)
          .not("misconception", "is", null)
          .order("created_at", { ascending: false })
          .limit(15),
      ]);
      if (summary.error) throw summary.error;
      const ids = [...new Set((recent.data ?? []).map((r) => r.student_id))];
      const { data: people } = ids.length
        ? await supabase.from("profiles").select("id, display_name, grade").in("id", ids)
        : { data: [] };
      return { summary: summary.data, students: members.count ?? 0, recent: recent.data ?? [], people: people ?? [] };
    },
  });

  async function createClass(e: React.FormEvent) {
    e.preventDefault();
    const { data, error } = await supabase.rpc("create_class", { _name: name });
    if (error) {
      toast.error("Could not create the class. Please try again.");
      return;
    }
    setName("");
    setPicked(data.id);
    void queryClient.invalidateQueries({ queryKey: ["classes"] });
  }

  if (roleQ.data === false) {
    return <main className="mx-auto max-w-3xl px-4 py-16 text-center text-muted-foreground">This page is for teachers.</main>;
  }

  const stats = statsQ.data;
  const top = Math.max(1, ...(stats?.summary ?? []).map((s) => s.mistakes));

  return (
    <main className="mx-auto max-w-3xl px-4 pb-20 pt-6">
      <h1 className="text-3xl font-extrabold">Where is my class stuck?</h1>

      <form onSubmit={createClass} className="mt-5 flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New class name, e.g. 10-B Maths" aria-label="New class name" maxLength={80} />
        <Button type="submit" disabled={!name.trim()}>
          Create class
        </Button>
      </form>

      {classesQ.data && classesQ.data.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {classesQ.data.map((c) => (
            <Button key={c.id} size="sm" variant={c.id === classId ? "default" : "outline"} onClick={() => setPicked(c.id)}>
              {c.name}
            </Button>
          ))}
        </div>
      )}

      {classesQ.data?.length === 0 && (
        <p className="mt-10 rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
          Create your first class to get a code your students can join with.
        </p>
      )}

      {selected && (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">Class code — share with students</p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-widest text-primary">{selected.join_code}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">Students joined</p>
              <p className="mt-1 text-3xl font-bold">{stats?.students ?? "–"}</p>
            </div>
          </section>

          <section className="mt-6 rounded-xl border border-border bg-card p-5">
            <h2 className="text-xl font-bold">Misconceptions</h2>
            {stats && stats.summary.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">No mistakes recorded yet. They appear here as students check their working.</p>
            )}
            <ul className="mt-3 grid gap-3">
              {(stats?.summary ?? []).map((s) => (
                <li key={s.misconception}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-semibold">{misconceptionLabel(s.misconception, "en")}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {s.mistakes} mistakes · {s.students} students
                    </span>
                  </div>
                  <div className="mt-1 h-3 rounded-full bg-muted">
                    <div className="h-3 rounded-full bg-mistake" style={{ width: `${(s.mistakes / top) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {stats && stats.recent.length > 0 && (
            <section className="mt-6 rounded-xl border border-border bg-card p-5">
              <h2 className="text-xl font-bold">Latest wrong steps</h2>
              <ul className="mt-3 divide-y divide-border">
                {stats.recent.map((r) => {
                  const person = stats.people.find((p) => p.id === r.student_id);
                  const line = r.wrong_line == null ? undefined : linesZ.parse(r.lines)[r.wrong_line];
                  return (
                    <li key={r.id} className="grid gap-1 py-3">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{person?.display_name || "Student"}</span>
                        {person?.grade && <span className="text-muted-foreground">Class {person.grade}</span>}
                        <span className="rounded-full bg-mistake-soft px-2 py-0.5 text-xs font-semibold text-mistake">
                          {misconceptionLabel(r.misconception ?? "", "en")}
                        </span>
                      </div>
                      {line && <p className="break-words font-mono text-sm text-muted-foreground">Line {(r.wrong_line ?? 0) + 1}: {line.original}</p>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
