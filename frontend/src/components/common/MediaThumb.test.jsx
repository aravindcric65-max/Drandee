import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MediaThumb } from "./MediaThumb";
import { resolveMediaUrl, resolveImage } from "../../utils/mediaUrl";

describe("MediaThumb universal fallback chains", () => {
  test("video fallback chain: src -> fallbackSrc -> video 0.1s frame -> brand placeholder with no broken img", () => {
    const pauseSpy = jest.fn();
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      writable: true,
      value: pauseSpy,
    });

    render(
      <MediaThumb
        kind="video"
        src="https://cdn.example.invalid/broken-thumb.jpg"
        fallbackSrc="https://cdn.example.invalid/broken-img.jpg"
        videoSrc="https://cdn.example.invalid/clip.mp4"
        alt="Test clip"
        testId="thumb-box"
      />
    );

    const img1 = screen.getByRole("img", { name: "Test clip" });
    expect(img1).toHaveAttribute("src", "https://cdn.example.invalid/broken-thumb.jpg");
    expect(img1).toHaveAttribute("loading", "lazy");

    // Step 1 fails -> tries fallbackSrc
    fireEvent.error(img1);
    const img2 = screen.getByRole("img", { name: "Test clip" });
    expect(img2).toHaveAttribute("src", "https://cdn.example.invalid/broken-img.jpg");

    // Step 2 fails -> renders <video preload="metadata" muted playsInline> without poster, seeks 0.1s and pauses
    fireEvent.error(img2);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    const vid = screen.getByTestId("media-thumb-video-frame");
    expect(vid).toHaveAttribute("preload", "metadata");
    expect(vid.muted).toBe(true);
    expect(vid.getAttribute("poster")).toBeNull();

    Object.defineProperty(vid, "duration", { configurable: true, value: 12 });
    fireEvent.loadedMetadata(vid);
    expect(vid.currentTime).toBeCloseTo(0.1, 2);
    expect(pauseSpy).toHaveBeenCalled();

    // Step 4: video fails -> brand placeholder (#121215, muted logo glyph, no text, no broken img)
    fireEvent.error(vid);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByTestId("media-thumb-video-frame")).not.toBeInTheDocument();
    const ph = screen.getByTestId("media-thumb-placeholder");
    expect(ph).toHaveStyle({ backgroundColor: "rgb(18, 18, 21)" });
    expect(ph.textContent).toBe("");
  });

  test("avatar fallback renders #1C1C22 circle with #FFFFFF username initial on missing/broken src", () => {
    render(
      <MediaThumb
        kind="avatar"
        src="https://cdn.example.invalid/broken-avatar.jpg"
        username="@kavin_dev"
        alt="kavin avatar"
      />
    );

    fireEvent.error(screen.getByRole("img", { name: "kavin avatar" }));
    const fallback = screen.getByTestId("media-thumb-avatar-fallback");
    expect(fallback).toHaveTextContent("K");
    expect(fallback).toHaveStyle({
      backgroundColor: "rgb(28, 28, 34)",
      color: "rgb(255, 255, 255)",
    });
  });

  test("audio fallback renders note glyph and respects eager loading override", () => {
    const { rerender } = render(
      <MediaThumb kind="audio" src="https://cdn.example.invalid/cover.jpg" alt="Cover" loading="eager" />
    );

    const img = screen.getByRole("img", { name: "Cover" });
    expect(img).toHaveAttribute("loading", "eager");
    fireEvent.error(img);
    expect(screen.getByTestId("media-thumb-audio-fallback")).toBeInTheDocument();

    rerender(<MediaThumb kind="image" src="" fallbackSrc="" alt="Empty image" />);
    expect(screen.getByTestId("media-thumb-placeholder")).toBeInTheDocument();
  });

  test("preserves absolute Supabase Storage https URLs without prefixing API base or origin", () => {
    const supabaseThumbUrl =
      "https://xyzcompany.supabase.co/storage/v1/object/public/drandee-media/thumbs/user-1/media-1.jpg";
    const supabaseVideoUrl =
      "https://xyzcompany.supabase.co/storage/v1/object/public/drandee-media/videos/user-1/media-1.mp4";

    expect(resolveMediaUrl(supabaseThumbUrl)).toBe(supabaseThumbUrl);
    expect(resolveImage(supabaseThumbUrl, 640)).toBe(supabaseThumbUrl);
    expect(resolveMediaUrl(supabaseVideoUrl)).toBe(supabaseVideoUrl);

    const { rerender } = render(
      <MediaThumb
        kind="video"
        src={supabaseThumbUrl}
        videoSrc={supabaseVideoUrl}
        alt="Supabase thumb"
      />
    );
    expect(screen.getByRole("img", { name: "Supabase thumb" })).toHaveAttribute(
      "src",
      supabaseThumbUrl
    );

    rerender(
      <MediaThumb
        kind="video"
        src=""
        fallbackSrc=""
        videoSrc={supabaseVideoUrl}
        alt="Supabase video"
      />
    );
    expect(screen.getByTestId("media-thumb-video-frame")).toHaveAttribute(
      "src",
      supabaseVideoUrl
    );
  });
});
