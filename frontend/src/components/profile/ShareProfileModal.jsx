import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { SITE_URL, profileUrl as buildProfileUrl } from "../../config/seo";
import { WAIcon, IGIcon, XIcon, TGIcon } from "../reels/ReelsIcons";
import DrandeeLogo from "../brand/DrandeeLogo";

/* ── QR code with centred brand logo overlay ── */
const QRCode = ({ value, userId, size = 180 }) => {
  const safeSize = Number(size) || 180;
  const qrValue = value || (userId ? buildProfileUrl(userId) : SITE_URL);
  const logoSize = Math.max(8, Math.round(safeSize * 0.16));
  const pad = Math.max(2, Math.round(safeSize * 0.03));
  const radius = Math.max(4, Math.round(safeSize * 0.05));
  return (
    <div
      role="img"
      aria-label="Profile QR Code"
      style={{ position: "relative", width: safeSize, height: safeSize, display: "inline-block" }}
    >
      <QRCodeSVG
        value={qrValue}
        size={safeSize}
        level="H"
        bgColor="#ffffff"
        fgColor="#000000"
        includeMargin={true}
        style={{ display: "block", borderRadius: 14 }}
      />
      <div
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          zIndex: 2,
          background: "var(--bg-primary)",
          padding: pad,
          borderRadius: radius,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "none",
        }}
      >
        <DrandeeLogo
          glow={false}
          className=""
          style={{ width: logoSize, height: logoSize, display: "block", color: "var(--text-primary)" }}
        />
      </div>
    </div>
  );
};

/* ─── ShareProfileModal ─────────────────────────────────── */
const ShareProfileModal = ({ user, onClose }) => {
  const [copied, setCopied] = useState(false);
  const profileUrl = buildProfileUrl(user?.username || user?.id || "user");

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(profileUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
      const el = document.createElement("textarea");
      el.value = profileUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const shareNative = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${user?.name || "Drandee"} on Drandee`,
          text: `Check out my Drandee profile`,
          url: profileUrl,
        });
      } catch { /* user cancelled */ }
    } else {
      copyLink();
    }
  };

  const shareToWhatsApp = () =>
    window.open(`https://wa.me/?text=${encodeURIComponent(`Check out my Drandee profile: ${profileUrl}`)}`, "_blank", "noopener,noreferrer");

  const shareToTwitter = () =>
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(`Find me on @DrandeeApp 🌟 ${profileUrl}`)}`, "_blank", "noopener,noreferrer");

  const shareToTelegram = () =>
    window.open(`https://t.me/share/url?url=${encodeURIComponent(profileUrl)}&text=${encodeURIComponent("Check out my Drandee profile!")}`, "_blank", "noopener,noreferrer");

  const shareToInstagram = () => {
    copyLink();
    window.open("https://www.instagram.com", "_blank", "noopener,noreferrer");
  };

  return (
    <div style={S.backdrop} onClick={onClose}>
      <div style={S.modal} onClick={(e) => e.stopPropagation()}>
        <div style={S.handle} />

        {/* header */}
        <div style={S.header}>
          <span style={S.title}>Share Profile</span>
          <button type="button" style={S.closeBtn} onClick={onClose} aria-label="Close">✕</button>
        </div>

        {/* QR section */}
        <div style={S.qrSection}>
          <div style={S.qrCard}>
            <div style={S.qrGlow} />
            <QRCode value={profileUrl} userId={user?.id || "default"} size={180} />
          </div>
          <p style={S.qrName}>@{user?.username || user?.name || "profile"}</p>
          <p style={S.qrHint}>Scan to visit profile</p>
        </div>

        {/* URL row */}
        <div style={S.urlRow}>
          <span style={S.urlText} title={profileUrl}>{profileUrl}</span>
          <button type="button" style={{ ...S.copyBtn, background: copied ? "rgba(29,158,117,0.2)" : "var(--bg-primary, #121215)", borderColor: copied ? "rgba(29,158,117,0.5)" : "var(--border, #2E2E38)", color: copied ? "#1D9E75" : "var(--text-secondary, rgba(255,255,255,0.6))" }} onClick={copyLink}>
            {copied ? "✓ Copied" : "Copy"}
          </button>
        </div>

        {/* Platform buttons */}
        <div style={S.platformGrid}>
          {[
            { label: "WhatsApp",  color: "#25D366", icon: <WAIcon />, fn: shareToWhatsApp },
            { label: "Instagram", color: "#E4405F", icon: <IGIcon />, fn: shareToInstagram },
            { label: "X",         color: "var(--text-primary, #fff)", icon: <XIcon />, fn: shareToTwitter, monochrome: true },
            { label: "Telegram",  color: "#26A5E4", icon: <TGIcon />, fn: shareToTelegram },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              aria-label={`Share via ${p.label}`}
              style={{
                ...S.platBtn,
                minHeight: 44,
                minWidth: 44,
                background: p.monochrome ? "var(--bg-primary, #121215)" : `${p.color}12`,
                border: p.monochrome ? "1px solid var(--border, #2E2E38)" : `0.5px solid ${p.color}30`,
                color: p.color,
              }}
              onClick={p.fn}
            >
              {p.icon}
              <span style={S.platLabel}>{p.label}</span>
            </button>
          ))}
        </div>

        {/* Native share */}
        {typeof navigator !== "undefined" && navigator.share && (
          <button type="button" style={S.nativeShareBtn} onClick={shareNative}>
            Share via...
          </button>
        )}

        <div style={{ height: 16 }} />
      </div>
    </div>
  );
};

const S = {
  backdrop: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 1300, display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(8px)", padding: "16px" },
  modal: { width: "100%", maxWidth: 400, background: "var(--bg-elevated, #1C1C22)", border: "1px solid var(--border, #2E2E38)", borderRadius: 24, maxHeight: "90vh", overflowY: "auto", WebkitOverflowScrolling: "touch" },
  handle: { width: 36, height: 4, background: "var(--border, #2E2E38)", borderRadius: 2, margin: "10px auto 0" },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px 0" },
  title: { fontSize: "16px", fontWeight: "700", color: "var(--text-primary, #fff)" },
  closeBtn: { background: "none", border: "none", color: "var(--text-muted, rgba(255,255,255,0.4))", fontSize: "16px", cursor: "pointer", width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center" },
  qrSection: { display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 20px 16px" },
  qrCard: { position: "relative", padding: 16, background: "var(--bg-primary, #121215)", border: "1px solid var(--border, #2E2E38)", borderRadius: 20, marginBottom: 12 },
  qrGlow: { position: "absolute", inset: -10, borderRadius: 30, background: "radial-gradient(ellipse at center, rgba(255,7,58,0.18) 0%, transparent 70%)", pointerEvents: "none" },
  qrName: { fontSize: "15px", fontWeight: "700", color: "var(--text-primary, #fff)", marginBottom: 4 },
  qrHint: { fontSize: "12px", color: "var(--text-muted, rgba(255,255,255,0.35))" },
  urlRow: { display: "flex", alignItems: "center", margin: "0 16px 16px", background: "var(--bg-primary, #121215)", border: "1px solid var(--border, #2E2E38)", borderRadius: 12, padding: "10px 12px", gap: 10 },
  urlText: { flex: 1, fontSize: "12px", color: "var(--text-muted, rgba(255,255,255,0.5))", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  copyBtn: { flexShrink: 0, padding: "6px 14px", borderRadius: 20, border: "1px solid", fontSize: "12px", fontWeight: "600", cursor: "pointer" },
  platformGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, margin: "0 16px 14px" },
  platBtn: { display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "14px 10px", borderRadius: 14, cursor: "pointer", transition: "transform 0.15s" },
  platLabel: { fontSize: "12px", fontWeight: "600" },
  nativeShareBtn: { width: "calc(100% - 32px)", margin: "0 16px", height: 46, background: "var(--bg-primary, #121215)", border: "1px solid var(--border, #2E2E38)", borderRadius: 14, color: "var(--text-primary, #fff)", fontSize: "14px", fontWeight: "600", cursor: "pointer" },
};

export default ShareProfileModal;
