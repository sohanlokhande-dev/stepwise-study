import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { transcribeFn } from "@/lib/tutor.functions";

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Record from the microphone and hand back the spoken text. */
export function useVoice(onText: (text: string) => void) {
  const [state, setState] = useState<"idle" | "recording" | "busy">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const transcribe = useServerFn(transcribeFn);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 1024) {
          setState("idle");
          toast.error("That was too short. Hold on a little longer and try again.");
          return;
        }
        setState("busy");
        try {
          const result = await transcribe({ data: { audio: await toBase64(blob), mime: blob.type } });
          if (result.ok) onText(result.data.text);
          else toast.error(result.error);
        } catch {
          toast.error("Could not understand the recording. Please try again.");
        } finally {
          setState("idle");
        }
      };
      recorder.current = rec;
      rec.start();
      setState("recording");
    } catch {
      toast.error("Microphone is not available. Allow microphone access and try again.");
    }
  }

  function toggle() {
    if (state === "recording") recorder.current?.stop();
    else if (state === "idle") void start();
  }

  return { state, toggle };
}
