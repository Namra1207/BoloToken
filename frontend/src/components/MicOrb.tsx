// The voice orb (idle / listening / processing / speaking) and the waveform canvas that
// reacts to REAL microphone input via the level meter in voice/asr.ts.

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Loader2, Mic, Square, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type OrbState = "idle" | "listening" | "processing" | "speaking";

export function MicOrb({
  state,
  onClick,
  disabled,
}: {
  state: OrbState;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const reduce = useReducedMotion();
  const active = state === "listening";
  const speak = state === "speaking";

  return (
    <button
      type="button"
      data-testid="mic-orb"
      data-state={state}
      onClick={onClick}
      disabled={disabled}
      aria-label={active ? "Stop recording" : "Start recording"}
      className={cn(
        "relative flex h-24 w-24 items-center justify-center rounded-full text-white transition-colors",
        "shadow-[0_14px_40px_rgba(8,175,160,0.35)] outline-none",
        active
          ? "bg-gradient-to-tr from-[#08AFA0] to-[#08AD59]"
          : speak
            ? "bg-gradient-to-tr from-[#08AD59] to-[#123B78]"
            : "bg-gradient-to-tr from-[#123B78] via-[#08AFA0] to-[#08AD59]",
        disabled && "opacity-60",
      )}
    >
      {active && !reduce && (
        <>
          <motion.span
            className="absolute inset-0 rounded-full bg-[#08AFA0]/40"
            animate={{ scale: [1, 1.45], opacity: [0.55, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
          />
          <motion.span
            className="absolute inset-0 rounded-full bg-[#08AFA0]/30"
            animate={{ scale: [1, 1.8], opacity: [0.35, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut", delay: 0.45 }}
          />
        </>
      )}
      {state === "processing" ? (
        <Loader2 className="h-9 w-9 animate-spin" strokeWidth={2.4} />
      ) : active ? (
        <Square className="h-8 w-8 fill-white" />
      ) : speak ? (
        <span className="flex items-end gap-1">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="w-1.5 rounded-full bg-white"
              animate={{ height: [8, 26, 8] }}
              transition={{ duration: 0.7, repeat: Infinity, delay: i * 0.14, ease: "easeInOut" }}
            />
          ))}
        </span>
      ) : (
        <Mic className="h-9 w-9" strokeWidth={2.2} />
      )}
      {speak && (
        <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-medium text-[#505F79]">
          <Volume2 className="mr-1 inline h-3.5 w-3.5" />
        </span>
      )}
    </button>
  );
}

export function Waveform({ getBands, active }: { getBands: () => number[] | null; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bandsRef = useRef(getBands);
  bandsRef.current = getBands;

  useEffect(() => {
    let raf = 0;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bands = bandsRef.current();
      const n = 24;
      const barW = w / n * 0.55;
      const gap = w / n * 0.45;
      for (let i = 0; i < n; i++) {
        const raw = bands?.[i] ?? 0;
        const level = active ? Math.max(0.06, raw) : 0.05;
        const barH = level * (h - 8);
        const x = i * (barW + gap) + gap / 2;
        const grad = ctx.createLinearGradient(0, h / 2 - barH / 2, 0, h / 2 + barH / 2);
        grad.addColorStop(0, "#08AFA0");
        grad.addColorStop(1, "#123B78");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, h / 2 - barH / 2, barW, barH, barW / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="mic-waveform"
      width={360}
      height={64}
      className="h-16 w-full max-w-md rounded-2xl bg-[#092957]/5"
    />
  );
}
