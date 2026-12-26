import React from "react";
import { SoundStateIcon } from "./ReelsIcons";

export const SoundPill = ({ visible, onTap }) => {
  if (!visible) return null;

  return (
    <button
      type="button"
      data-testid="reels-sound-pill"
      aria-label="Tap for sound"
      onClick={(e) => {
        e.stopPropagation();
        onTap?.();
      }}
      style={{
        position: "absolute",
        top: "max(62px, calc(env(safe-area-inset-top, 12px) + 50px))",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 65,
        minWidth: 44,
        minHeight: 44,
        padding: "8px 14px",
        borderRadius: 999,
        background: "rgba(0, 0, 0, 0.55)",
        backgroundImage: "none",
        color: "#FFFFFF",
        border: "1px solid rgba(255, 255, 255, 0.16)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        cursor: "pointer",
        boxShadow: "none",
        whiteSpace: "nowrap",
      }}
    >
      <SoundStateIcon muted={true} size={16} />
      <span>Tap for sound</span>
    </button>
  );
};

export default SoundPill;
