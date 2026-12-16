import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, MessageCircleQuestion, SearchCheck, Users } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";

const description =
  "Photograph your maths or physics problem and your working. Galti Guru finds the exact line that went wrong and guides you with hints, in English or Hindi.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Galti Guru — find the wrong step, not just the answer" },
      { name: "description", content: description },
      { property: "og:title", content: "Galti Guru — find the wrong step, not just the answer" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const steps = [
  { icon: Camera, title: "Show your work", text: "Photo, voice or typing. Class 9–12 and JEE maths and physics." },
  { icon: SearchCheck, title: "We find the line", text: "Every step is checked with real maths, not a guess." },
  { icon: MessageCircleQuestion, title: "Hints, not answers", text: "Three hints and three tries before the answer opens." },
  { icon: Users, title: "Teachers see patterns", text: "Class mistakes grouped into misconceptions with counts." },
];

function Index() {
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <Logo />
        <Button asChild variant="outline">
          <Link to="/start">Sign in</Link>
        </Button>
      </header>

      <main className="mx-auto grid max-w-5xl gap-10 px-5 pb-20 pt-6 md:grid-cols-[1.1fr_1fr] md:items-center md:pt-14">
        <div>
          <p className="mb-3 inline-block rounded-full bg-mistake-soft px-3 py-1 text-sm font-semibold text-mistake">
            गलती ढूँढो, उत्तर नहीं
          </p>
          <h1 className="text-4xl font-extrabold leading-[1.05] text-foreground sm:text-6xl">
            A good tutor finds <span className="text-mistake">line 3</span>.
          </h1>
          <p className="mt-5 max-w-md text-lg text-muted-foreground">
            Other apps print the answer. Galti Guru shows you the exact step where you slipped, tells you why, and
            lets you fix it yourself.
          </p>
          <Button asChild size="lg" className="mt-7 h-12 px-7 text-base">
            <Link to="/start">Start solving</Link>
          </Button>
        </div>

        <div className="paper rounded-2xl border border-border py-4 pl-12 pr-5 font-mono text-[15px] leading-8 shadow-lg">
          <p className="text-muted-foreground">x² − 3x − 4 = 0</p>
          <p>x² − 4x + x − 4 = 0 <span className="text-correct">✓</span></p>
          <p className="-ml-2 rounded-md bg-mistake-soft pl-2 font-semibold text-mistake">
            x(x − 4) − 1(x − 4) = 0 <span>✗</span>
          </p>
          <p className="text-muted-foreground">(x − 4)(x − 1) = 0</p>
          <p className="mt-2 font-sans text-sm leading-6 text-foreground">
            “Look at +x − 4 again. What sign should the bracket get?”
          </p>
        </div>
      </main>

      <section className="mx-auto grid max-w-5xl gap-4 px-5 pb-20 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <div key={s.title} className="rounded-xl border border-border bg-card p-5">
            <s.icon className="size-6 text-primary" />
            <h2 className="mt-3 text-lg font-bold">{s.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
