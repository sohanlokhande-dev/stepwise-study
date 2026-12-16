import { Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVoice } from "@/hooks/use-voice";

export function MicButton({ onText, speak, stop }: { onText: (t: string) => void; speak: string; stop: string }) {
  const { state, toggle } = useVoice(onText);
  return (
    <Button
      type="button"
      variant={state === "recording" ? "destructive" : "outline"}
      onClick={toggle}
      disabled={state === "busy"}
    >
      {state === "busy" ? <Loader2 className="animate-spin" /> : state === "recording" ? <Square /> : <Mic />}
      {state === "recording" ? stop : speak}
    </Button>
  );
}
