import React from "react";
import { ChevronDown } from "lucide-react";

export default function SpotlightHero({ onDiscoverClick, onNotifyClick }) {
  return (
    <section className="spotlight-section animate-slide-in" aria-labelledby="hero-heading" style={{ justifyContent: 'center', padding: 'calc(64px + env(safe-area-inset-top)) 20px calc(64px + env(safe-area-inset-bottom))', textAlign: 'center' }}>
      <div style={styles.badge}>
        <span style={styles.badgeDot} aria-hidden="true" />
        <span style={styles.badgeText}>Coming Soon</span>
      </div>
      
      <h1 id="hero-heading" style={styles.heroTitle}>
        SPOT<span style={styles.heroAccent}>LIGHT</span>
      </h1>
      
      <p style={styles.heroTagline}>Talent deserves to be discovered.</p>
      <p style={styles.heroSub}>Something new is coming to Drandee.</p>
      
      <div style={styles.heroCtas}>
        <button 
          type="button"
          style={styles.btnPrimary} 
          onClick={onDiscoverClick} 
          aria-label="Discover what's coming"
        >
          Discover What's Coming <span aria-hidden="true">↓</span>
        </button>
        <button 
          type="button"
          style={styles.btnSecondary} 
          onClick={onNotifyClick} 
          aria-label="Keep me posted"
        >
          Keep Me Posted
        </button>
      </div>

      {/* Swipe Up Hint */}
      <div className="swipe-hint">
        <span>Swipe Up</span>
        <ChevronDown size={24} className="animate-bounce-subtle" />
      </div>
    </section>
  );
}

const styles = {
  hero: {
    position: "relative",
    zIndex: 2,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "85vh",
    textAlign: "center",
    padding: "0 24px",
    marginTop: "60px",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    background: "color-mix(in srgb, var(--primary) 12%, transparent)",
    border: "1px solid color-mix(in srgb, var(--primary) 28%, transparent)",
    padding: "6px 16px",
    borderRadius: "100px",
    marginBottom: "32px",
  },
  badgeDot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    background: "var(--primary)",
    boxShadow: "0 0 12px var(--primary)",
    animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
  },
  badgeText: {
    color: "var(--text-link, var(--primary))",
    fontSize: "13px",
    fontWeight: "700",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
  },
  heroTitle: {
    fontSize: "clamp(42px, 12vw, 120px)",
    fontWeight: "900",
    lineHeight: "1",
    letterSpacing: "-0.04em",
    color: "var(--text-primary)",
    margin: "0 0 24px 0",
  },
  heroAccent: {
    background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    backgroundClip: "text",
  },
  heroTagline: {
    fontSize: "clamp(20px, 4vw, 32px)",
    fontWeight: "600",
    color: "var(--text-primary)",
    margin: "0 0 12px 0",
    letterSpacing: "-0.02em",
  },
  heroSub: {
    fontSize: "clamp(16px, 3vw, 20px)",
    color: "var(--text-muted)",
    fontWeight: "400",
    maxWidth: "500px",
    margin: "0 0 40px 0",
  },
  heroCtas: {
    display: "flex",
    gap: "16px",
    flexWrap: "wrap",
    justifyContent: "center",
  },
  btnPrimary: {
    background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%)",
    color: "#fff",
    border: "none",
    padding: "16px 32px",
    borderRadius: "100px",
    fontSize: "16px",
    fontWeight: "700",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "12px",
    boxShadow: "0 8px 32px color-mix(in srgb, var(--primary) 30%, transparent)",
    transition: "transform 0.2s ease, box-shadow 0.2s ease",
  },
  btnSecondary: {
    background: "var(--bg-elevated, var(--bg-secondary))",
    color: "var(--text-primary)",
    border: "1px solid var(--border)",
    padding: "16px 36px",
    borderRadius: "100px",
    fontSize: "15px",
    fontWeight: "600",
    cursor: "pointer",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
};
