import React from "react";
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import DrandeeLogo from "../brand/DrandeeLogo";
import DrandeeWordmark from "../brand/DrandeeWordmark";

export default function SpotlightHeader() {
  const navigate = useNavigate();
  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/', { replace: true });
  };

  return (
    <header className="spotlight-header">
      {/* Ambient background orbs */}
      <div style={styles.orb1} aria-hidden="true" />
      <div style={styles.orb2} aria-hidden="true" />
      
      {/* Grid overlay */}
      <div style={styles.gridOverlay} aria-hidden="true" />
      
      <div style={styles.content}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <button
            onClick={handleBack}
            aria-label="Go back"
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: 8,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              minWidth: 44, minHeight: 44, borderRadius: 12, flexShrink: 0,
              color: 'var(--text-primary)',
            }}
          >
            <ArrowLeft size={22} />
          </button>
          <div style={styles.logoGroup}>
            <span className="brand-logo-badge">
              <DrandeeLogo className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" style={{ color: "var(--text-primary)" }} />
            </span>
            <DrandeeWordmark className="text-base sm:text-xl" showGradient={false} />
          </div>
        </div>
        
        <h1 className="spotlight-header-title">
          SPOT<span style={styles.accent}>LIGHT</span>
        </h1>
        
        {/* Empty div for flex balance — reserves right space for section counter */}
        <div className="spotlight-header-spacer" />
      </div>
    </header>
  );
}

const styles = {
  content: { 
    display: "flex", 
    alignItems: "center", 
    justifyContent: "space-between",
    gap: "8px",
    maxWidth: "1200px",
    margin: "0 auto"
  },
  logoGroup: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 },
  accent: {
    color: "var(--primary)"
  },
  orb1: {
    position: "fixed", top: "-20%", left: "50%", transform: "translateX(-50%)",
    width: "100vw", height: "60vh",
    background: "radial-gradient(ellipse at center, color-mix(in srgb, var(--primary) 12%, transparent) 0%, transparent 70%)",
    pointerEvents: "none", zIndex: 0,
  },
  orb2: {
    position: "fixed", bottom: "-20%", right: "-10%",
    width: "70vw", height: "60vh",
    background: "radial-gradient(ellipse at center, color-mix(in srgb, var(--primary-dark) 10%, transparent) 0%, transparent 70%)",
    pointerEvents: "none", zIndex: 0,
  },
  gridOverlay: {
    position: "fixed", inset: 0, backgroundSize: "40px 40px",
    backgroundImage: "linear-gradient(to right, rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.02) 1px, transparent 1px)",
    pointerEvents: "none", zIndex: 1,
  }
};
