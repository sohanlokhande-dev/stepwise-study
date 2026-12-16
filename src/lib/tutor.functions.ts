import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import * as ai from "./tutor/ai.server";
import * as service from "./tutor/service.server";

const image = z.string().startsWith("data:image/").max(6_000_000).optional();
const lang = z.enum(["en", "hi"]);
const id = z.string().uuid();
const given = z.object({
  label: z.string().max(120),
  symbol: z.string().max(24),
  value: z.number().finite(),
  unit: z.string().max(24),
});
const clean = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as {
    [K in keyof T]?: NonNullable<T[K]>;
  };

export const readProblemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ text: z.string().max(4000).optional(), image }).parse(d))
  .handler(({ data }) =>
    service.safe(async () => {
      if (!data.text?.trim() && !data.image) throw new service.UserError("Add a photo, type or speak your question first.");
      const read = await ai.readProblem(clean({ text: data.text, image: data.image }));
      if (!read.is_problem) throw new service.UserError("I could not find a maths or physics question there. Try again.");
      return read;
    }),
  );

export const startAttemptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        problem: z.string().min(3).max(4000),
        givens: z.array(given).max(30),
        subject: z.enum(["math", "physics"]),
        lang,
      })
      .parse(d),
  )
  .handler(({ data, context }) => service.safe(() => service.startAttempt(context.userId, data)));

export const submitWorkingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ attemptId: id, text: z.string().max(4000).optional(), image }).parse(d))
  .handler(({ data, context }) =>
    service.safe(async () => {
      if (!data.text?.trim() && !data.image) throw new service.UserError("Write, speak or photograph your working first.");
      return service.submitWorking(context.userId, { attemptId: data.attemptId, ...clean({ text: data.text, image: data.image }) });
    }),
  );

export const getHintFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ attemptId: id }).parse(d))
  .handler(({ data, context }) => service.safe(() => service.getHint(context.userId, data.attemptId)));

export const askDoubtFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ attemptId: id, question: z.string().min(1).max(1000) }).parse(d))
  .handler(({ data, context }) => service.safe(() => service.askDoubt(context.userId, data)));

export const revealAnswerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ attemptId: id }).parse(d))
  .handler(({ data, context }) => service.safe(() => service.revealAnswer(context.userId, data.attemptId)));

export const practiceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ attemptId: id }).parse(d))
  .handler(({ data, context }) => service.safe(() => service.practice(context.userId, data.attemptId)));

export const transcribeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ audio: z.string().min(100).max(8_000_000), mime: z.string().max(60) }).parse(d))
  .handler(({ data }) =>
    service.safe(async () => {
      const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0));
      if (bytes.length < 1024) throw new service.UserError("That recording was too short. Please record again.");
      const text = await ai.transcribeVoice(new File([bytes], "voice.webm", { type: data.mime || "audio/webm" }));
      return { text };
    }),
  );
