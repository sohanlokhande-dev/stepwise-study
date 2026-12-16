import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { GraduationCap, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/start")({
  head: () => ({ meta: [{ title: "Welcome — Galti Guru" }, { name: "robots", content: "noindex" }] }),
  beforeLoad: async ({ context }) => {
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", context.userId).limit(1);
    const role = data?.[0]?.role;
    if (role === "teacher") throw redirect({ to: "/teacher" });
    if (role === "student") throw redirect({ to: "/solve" });
  },
  loader: async ({ context }) => {
    const { data } = await supabase.from("profiles").select("display_name").eq("id", context.userId).maybeSingle();
    return { name: data?.display_name ?? "" };
  },
  component: Start,
});

const GRADES = [9, 10, 11, 12];

function Start() {
  const { userId } = Route.useRouteContext();
  const initial = Route.useLoaderData();
  const navigate = useNavigate();
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [name, setName] = useState(initial.name);
  const [grade, setGrade] = useState(10);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const profile = await supabase
      .from("profiles")
      .update({ display_name: name.trim().slice(0, 60), grade: role === "student" ? grade : null })
      .eq("id", userId);
    const chosen = await supabase.rpc("choose_role", { _role: role });
    if (profile.error || chosen.error) {
      setBusy(false);
      toast.error("Could not save. Please try again.");
      return;
    }
    if (role === "student" && code.trim()) {
      const joined = await supabase.rpc("join_class", { _code: code });
      if (joined.error) toast.error("That class code was not found. You can add it later.");
      else toast.success(`Joined ${joined.data}`);
    }
    void navigate({ to: chosen.data === "teacher" ? "/teacher" : "/solve", replace: true });
  }

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-3xl font-extrabold">Welcome!</h1>
      <p className="mt-1 text-muted-foreground">Tell us who you are. You only do this once.</p>
      <form onSubmit={submit} className="mt-6 grid gap-5 rounded-2xl border border-border bg-card p-5">
        <div className="grid grid-cols-2 gap-3">
          {(["student", "teacher"] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={role === r}
              onClick={() => setRole(r)}
              className={`flex flex-col items-center gap-2 rounded-xl border-2 p-4 font-semibold transition-colors ${
                role === r ? "border-primary bg-accent text-accent-foreground" : "border-border hover:bg-muted"
              }`}
            >
              {r === "student" ? <PencilLine className="size-6" /> : <GraduationCap className="size-6" />}
              {r === "student" ? "I'm a student" : "I'm a teacher"}
            </button>
          ))}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        </div>
        {role === "student" && (
          <>
            <div className="grid gap-2">
              <Label>Your class</Label>
              <div className="grid grid-cols-4 gap-2">
                {GRADES.map((g) => (
                  <Button key={g} type="button" variant={grade === g ? "default" : "outline"} onClick={() => setGrade(g)}>
                    {g}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="code">Class code from your teacher (optional)</Label>
              <Input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} placeholder="e.g. A1B2C3" />
            </div>
          </>
        )}
        <Button type="submit" size="lg" disabled={busy || !name.trim()}>
          Continue
        </Button>
      </form>
    </main>
  );
}
