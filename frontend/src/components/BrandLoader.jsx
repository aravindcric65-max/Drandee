import React from "react";
import DrandeeLogo from "./brand/DrandeeLogo";

/**
 * BrandLoader — the single shared loading surface for Drandee.
 * Uses the official DrandeeLogo D mark; glow is dark-mode/size-gated by the
 * logo component itself. Animation respects prefers-reduced-motion.
 * Colors come only from existing CSS variables.
 */
export default function BrandLoader({ label = "Loading Drandee", size = 64, fullHeight = true }) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className={"brand-loader flex flex-col items-center justify-center gap-4 " + (fullHeight ? "min-h-[100dvh]" : "py-16")}
      style={{ background: "var(--bg-primary)" }}
    >
      <span className="logo-chip logo-chip-lg brand-loader-mark">
        <DrandeeLogo style={{ width: size, height: size }} />
      </span>
      <span
        aria-hidden="true"
        className="brand-loader-bar"
        style={{
          width: 96,
          height: 3,
          borderRadius: 999,
          background: "var(--border)",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <span
          className="brand-loader-bar-fill"
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 999,
            background: "var(--primary)",
          }}
        />
      </span>
      <span className="sr-only">{label}</span>
    </div>
  );
}
