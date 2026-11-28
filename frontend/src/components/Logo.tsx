// BoloToken brand mark: speech bubble + sound-wave bars + token node with medical cross.
// The bars animate (CSS-free, motion-driven) and the glow ring pulses; reduced-motion safe.

import { motion, useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { Branding } from "@/lib/types";

/** Admin-uploaded logo (Settings → Logo); falls back to the BoloToken mark. */
export function useBranding() {
  return useQuery({ queryKey: ["branding"], queryFn: () => apiGet<Branding>("/display/branding"), staleTime: 60_000 });
}
import { cn } from "@/lib/utils";

export function LogoMark({ size = 48, animated = true }: { size?: number; animated?: boolean }) {
  const reduce = useReducedMotion();
  const animate = animated && !reduce;
  const { data: brand } = useBranding();
  if (brand?.logo_data) {
    return (
      <span className="relative inline-flex overflow-hidden rounded-[28%] bg-white" style={{ width: size, height: size }}>
        <img src={brand.logo_data} alt={`${brand.name} logo`} className="h-full w-full object-contain" data-testid="custom-logo" />
      </span>
    );
  }
  const bars = [
    { x: 13.5, delay: 0 },
    { x: 19, delay: 0.18 },
    { x: 24.5, delay: 0.36 },
  ];
  return (
    <span className="relative inline-flex" style={{ width: size, height: size }}>
      {animate && (
        <motion.span
          className="absolute inset-0 rounded-[30%]"
          style={{ background: "rgba(8,175,160,0.35)" }}
          animate={{ scale: [1, 1.35, 1], opacity: [0.5, 0, 0.5] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        />
      )}
      <svg
        viewBox="0 0 40 40"
        width={size}
        height={size}
        role="img"
        aria-label="BoloToken logo"
        className="relative"
      >
        <defs>
          <linearGradient id="bt-bubble" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#123B78" />
            <stop offset="100%" stopColor="#092957" />
          </linearGradient>
        </defs>
        {/* speech bubble with tail */}
        <path
          d="M20 3C11.2 3 4 9.3 4 17.1c0 7.8 7.2 14.1 16 14.1 1.2 0 2.4-.1 3.5-.3L31 36l-1-6.2c3.7-2.6 6-6.5 6-10.7C36 9.3 28.8 3 20 3Z"
          fill="url(#bt-bubble)"
        />
        {/* sound-wave bars */}
        {bars.map((b, i) => (
          <motion.rect
            key={i}
            x={b.x}
            width="3.6"
            height="11"
            y="12.5"
            rx="1.8"
            fill="#08AFA0"
            style={{ transformBox: "fill-box", transformOrigin: "center" }}
            animate={animate ? { scaleY: [0.65, 1.35, 0.65] } : { scaleY: 1 }}
            transition={animate ? { duration: 1.1, repeat: Infinity, delay: b.delay, ease: "easeInOut" } : { duration: 0 }}
          />
        ))}
        {/* token node with medical cross */}
        <circle cx="29.5" cy="27.5" r="7.5" fill="#08AD59" stroke="#FFFFFF" strokeWidth="1.6" />
        <path d="M29.5 23.6v7.8M25.6 27.5h7.8" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Logo({
  variant = "full",
  tone = "dark",
  size = 44,
}: {
  variant?: "mark" | "full";
  tone?: "dark" | "light";
  size?: number;
}) {
  const word = tone === "dark" ? "text-[#092957]" : "text-white";
  const tag = tone === "dark" ? "text-[#505F79]" : "text-[#B3D1F2]";
  if (variant === "mark") return <LogoMark size={size} />;
  return (
    <span className="inline-flex items-center gap-3">
      <LogoMark size={size} />
      <span className="leading-tight text-left">
        <span className={cn("block font-heading font-bold tracking-tight text-xl", word)}>
          Bolo<span className="text-[#08AFA0]">Token</span>
        </span>
        <span className={cn("block text-[11px] font-medium tracking-wide", tag)}>
          The Queue That Speaks Your Language
        </span>
      </span>
    </span>
  );
}
