import React from "react";
import { useBrandPulse } from "../hooks/useBrandPulse";

/**
 * BrandLoader — the single shared loading surface for Drandee.
 * Uses the official /logo192.png inside .logo-chip at the same 72px baseline
 * as #brand-splash so the opening splash-to-React handoff is seamless.
 */
export default function BrandLoader({ label = "Loading Drandee", size = 72, fullHeight = true }) {
  const { pulseClassName } = useBrandPulse(true);

  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className={"brand-loader flex flex-col items-center justify-center gap-4 " + (fullHeight ? "min-h-[100dvh]" : "py-16")}
      style={{ background: "var(--bg-primary)" }}
    >
      <span
        className={`logo-chip ${pulseClassName}`.trim()}
        style={{ padding: 8, borderRadius: 16 }}
      >
        <img
          src="/logo192.png"
          alt="Drandee"
          width={size}
          height={size}
          style={{ width: size, height: size, display: "block", objectFit: "contain" }}
        />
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
