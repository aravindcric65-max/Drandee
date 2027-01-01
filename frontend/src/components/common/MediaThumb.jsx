import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music } from "lucide-react";
import {
  isMediaFailed,
  markMediaFailed,
  isImageKitUrl,
  ikTransform,
  resolveImage,
  resolveMediaUrl,
} from "../../utils/mediaUrl";
import DrandeeLogo from "../brand/DrandeeLogo";
import "./MediaThumb.css";

function isVideoFileUrl(url) {
  return Boolean(url && /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(url));
}

function normalizeImageCandidate(raw) {
  const resolved = resolveMediaUrl(raw);
  if (!resolved || isVideoFileUrl(resolved) || isMediaFailed(resolved)) return null;
  return resolveImage(resolved, 640) || resolved;
}

function normalizeVideoCandidate(raw) {
  const resolved = resolveMediaUrl(raw);
  if (!resolved || isMediaFailed(resolved)) return null;
  return resolved;
}

/**
 * MediaThumb — universal thumbnail component with deterministic fallback chain:
 *   1. src -> 2. fallbackSrc -> 3. videoSrc (first frame seek at 0.1s) -> 4. brand placeholder.
 * Never leaves a broken-image icon in the DOM.
 */
export const MediaThumb = React.memo(({
  src,
  fallbackSrc,
  videoSrc,
  kind = "post",
  alt = "",
  className = "",
  username = "",
  loading = "lazy",
  width,
  height,
  sizes = "(max-width: 640px) 34vw, 220px",
  style = {},
  audioIcon = null,
  testId,
}) => {
  const normalizedSrc = useMemo(() => normalizeImageCandidate(src), [src]);
  const normalizedFallback = useMemo(() => {
    const cand = normalizeImageCandidate(fallbackSrc);
    return cand && cand !== normalizedSrc ? cand : null;
  }, [fallbackSrc, normalizedSrc]);
  const normalizedVideo = useMemo(() => normalizeVideoCandidate(videoSrc), [videoSrc]);

  const computeInitialStage = useCallback(() => {
    if (normalizedSrc) return "src";
    if (normalizedFallback) return "fallback";
    if (normalizedVideo && kind !== "avatar" && kind !== "audio") return "video";
    return "placeholder";
  }, [normalizedSrc, normalizedFallback, normalizedVideo, kind]);

  const [stage, setStage] = useState(computeInitialStage);
  const [loaded, setLoaded] = useState(false);
  const imgElRef = useRef(null);
  const videoElRef = useRef(null);

  useEffect(() => {
    const next = computeInitialStage();
    setStage(next);
    if (next === "placeholder") {
      setLoaded(true);
      return;
    }
    const img = imgElRef.current;
    if (
      (next === "src" || next === "fallback") &&
      img &&
      img.complete &&
      img.naturalWidth > 0
    ) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [computeInitialStage]);

  const activeImgSrc =
    stage === "src" ? normalizedSrc : stage === "fallback" ? normalizedFallback : null;

  const rawImgSrc = useMemo(() => {
    const candidate = stage === "src" ? src : stage === "fallback" ? fallbackSrc : null;
    return candidate ? resolveMediaUrl(candidate) : null;
  }, [stage, src, fallbackSrc]);
  const activeImgSrcSet = useMemo(() => {
    if (!rawImgSrc || !isImageKitUrl(rawImgSrc)) return undefined;
    const w320 = ikTransform(rawImgSrc, 320);
    const w640 = ikTransform(rawImgSrc, 640);
    if (!w320 || !w640 || w320 === w640) return undefined;
    return `${w320} 320w, ${w640} 640w`;
  }, [rawImgSrc]);

  const handleImgLoad = useCallback(() => {
    setLoaded(true);
  }, []);

  const handleImgError = useCallback(() => {
    if (activeImgSrc) markMediaFailed(activeImgSrc);
    if (stage === "src" && normalizedFallback) {
      setStage("fallback");
      setLoaded(false);
      return;
    }
    if (normalizedVideo && kind !== "avatar" && kind !== "audio") {
      setStage("video");
      setLoaded(false);
      return;
    }
    setStage("placeholder");
    setLoaded(true);
  }, [activeImgSrc, stage, normalizedFallback, normalizedVideo, kind]);

  const handleVideoLoadedMetadata = useCallback((e) => {
    const el = e.currentTarget;
    try {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.min(0.1, el.duration * 0.1);
      } else {
        el.currentTime = 0.1;
      }
      el.pause?.();
    } catch {
      /* ignore seek restrictions */
    }
  }, []);

  const handleVideoFrameReady = useCallback((e) => {
    try {
      e.currentTarget?.pause?.();
    } catch {
      /* ignore pause error */
    }
    setLoaded(true);
  }, []);

  const handleVideoError = useCallback(() => {
    if (normalizedVideo) markMediaFailed(normalizedVideo);
    setStage("placeholder");
    setLoaded(true);
  }, [normalizedVideo]);

  const kindClass = `media-thumb--${kind}`;
  const cleanInitial = useMemo(() => {
    const raw = String(username || alt || "").replace(/^@+/, "").trim();
    return raw ? raw.charAt(0).toUpperCase() : "U";
  }, [username, alt]);

  const renderPlaceholder = () => {
    if (kind === "avatar") {
      const avatarAria = alt || (username ? `${username} avatar` : "User avatar");
      return (
        <span
          role="img"
          aria-label={avatarAria}
          data-testid="media-thumb-avatar-fallback"
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#1C1C22",
            color: "#FFFFFF",
            fontWeight: 700,
            fontSize: "15px",
            lineHeight: 1,
            borderRadius: "9999px",
            userSelect: "none",
          }}
        >
          {cleanInitial}
        </span>
      );
    }

    if (kind === "audio") {
      return (
        <span
          data-testid="media-thumb-audio-fallback"
          aria-hidden="true"
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "inherit",
            color: "#9CA3AF",
          }}
        >
          {audioIcon || <Music size={18} strokeWidth={1.75} aria-hidden="true" />}
        </span>
      );
    }

    return (
      <span
        data-testid="media-thumb-placeholder"
        aria-hidden="true"
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#121215",
        }}
      >
        <DrandeeLogo
          className="w-7 h-7"
          glow={false}
          style={{
            width: 28,
            height: 28,
            color: "#9CA3AF",
            opacity: 0.4,
            filter: "grayscale(1)",
          }}
        />
      </span>
    );
  };

  return (
    <span
      data-testid={testId}
      className={`media-thumb ${kindClass} ${className}`.trim()}
      style={style}
    >
      {stage !== "placeholder" && !loaded && (
        <span className="media-thumb-shimmer" aria-hidden="true" />
      )}

      {(stage === "src" || stage === "fallback") && activeImgSrc && (
        <img
          ref={imgElRef}
          src={activeImgSrc}
          srcSet={activeImgSrcSet}
          sizes={activeImgSrcSet ? sizes : undefined}
          alt={alt}
          width={width}
          height={height}
          loading={loading}
          decoding="async"
          onLoad={handleImgLoad}
          onError={handleImgError}
          className="media-thumb-img"
        />
      )}

      {stage === "video" && normalizedVideo && (
        <video
          ref={videoElRef}
          src={normalizedVideo}
          preload="metadata"
          muted
          playsInline
          aria-label={alt || "Video frame preview"}
          data-testid="media-thumb-video-frame"
          onLoadedMetadata={handleVideoLoadedMetadata}
          onSeeked={handleVideoFrameReady}
          onLoadedData={handleVideoFrameReady}
          onError={handleVideoError}
          className="media-thumb-video"
        />
      )}

      {stage === "placeholder" && renderPlaceholder()}
    </span>
  );
});

export default MediaThumb;
