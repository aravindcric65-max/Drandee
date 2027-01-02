import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getPostThumbSources } from './media';
import {
  resolveMediaUrl,
  isSignedMediaUrlExpired,
  markMediaFailed,
  isMediaFailed,
  clearMediaFailed,
} from './mediaUrl';
import { upsertCachedPost, getCachedPost, overlayCachedPost } from './engagementSync';
import { MediaThumb } from '../components/common/MediaThumb';
import { SafeImage } from '../components/common/SafeImage';
import { VideoPlayer } from '../components/reels/VideoPlayer';
import { SettingsContext } from '../context/SettingsContext';

describe('getPostThumbSources universal video thumbnail helper', () => {
  test('never falls back to creator avatar or profile_pic on video posts without thumbnails', () => {
    const videoOnlyPost = {
      id: 42,
      type: 'video',
      videoUrl: 'https://cdn.example.invalid/video.mp4',
      thumbnailUrl: null,
      thumbnail_url: null,
      creatorAvatarUrl: 'https://cdn.example.invalid/avatar-secret.jpg',
      profile_pic: 'https://cdn.example.invalid/avatar-snake.jpg',
      creator: {
        id: 7,
        username: 'creator_one',
        avatarUrl: 'https://cdn.example.invalid/creator-avatar.jpg',
        profilePic: 'https://cdn.example.invalid/creator-pic.jpg',
      },
    };

    const resolved = getPostThumbSources(videoOnlyPost);
    expect(resolved).toEqual({
      src: null,
      fallbackSrc: null,
      videoSrc: 'https://cdn.example.invalid/video.mp4',
    });

    render(
      <MediaThumb
        kind="post"
        src={resolved.src}
        fallbackSrc={resolved.fallbackSrc}
        videoSrc={resolved.videoSrc}
        alt=""
      />
    );

    const imgs = screen.queryAllByRole('img');
    expect(imgs).toHaveLength(0);
    const frameVid = screen.getByTestId('media-thumb-video-frame');
    expect(frameVid).toHaveAttribute('src', 'https://cdn.example.invalid/video.mp4');
    expect(frameVid).toHaveAttribute('preload', 'metadata');
  });

  test('resolves snake_case thumbnail_url, ignores .mp4 strings in image fields, and extracts secondary fallback', () => {
    const post = {
      id: 99,
      thumbnail_url: 'https://via.placeholder.com/640x360.jpg',
      image_url: 'https://cdn.example.invalid/poster-fallback.jpg',
      media_url: 'https://cdn.example.invalid/main.mp4',
      creator: { avatarUrl: 'https://cdn.example.invalid/avatar.jpg' },
    };

    expect(getPostThumbSources(post)).toEqual({
      src: 'https://placehold.co/640x360.jpg',
      fallbackSrc: 'https://cdn.example.invalid/poster-fallback.jpg',
      videoSrc: 'https://cdn.example.invalid/main.mp4',
    });
  });
});

function makeTestJwt(expSec) {
  const hdr = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const pay = btoa(JSON.stringify({ exp: expSec }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${hdr}.${pay}.sig`;
}

describe('Durable signed URL resolution, TTL cache, and single-retry fallback UI', () => {
  const origFetch = global.fetch;

  afterEach(() => {
    global.fetch = origFetch;
    jest.clearAllMocks();
  });

  test('detects expired signed URLs, preserves permanent public URLs, and expires failed-URL cache entries', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredSigned = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/a.jpg?token=${makeTestJwt(nowSec - 60)}`;
    const freshSigned = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/a.jpg?token=${makeTestJwt(nowSec + 3600)}`;
    const publicWithToken = `https://proj.supabase.co/storage/v1/object/public/drandee_media/a.jpg?token=${makeTestJwt(nowSec - 10)}`;

    expect(isSignedMediaUrlExpired(expiredSigned)).toBe(true);
    expect(isSignedMediaUrlExpired(freshSigned)).toBe(false);
    expect(resolveMediaUrl(expiredSigned, { allowExpired: false })).toBeNull();
    expect(resolveMediaUrl(freshSigned, { allowExpired: false })).toBe(freshSigned);
    expect(resolveMediaUrl(publicWithToken, { allowExpired: false })).toBe(
      'https://proj.supabase.co/storage/v1/object/public/drandee_media/a.jpg'
    );

    const testUrl = 'https://cdn.example.invalid/transient-fail.jpg';
    markMediaFailed(testUrl, 5000);
    expect(isMediaFailed(testUrl)).toBe(true);
    clearMediaFailed(testUrl);
    expect(isMediaFailed(testUrl)).toBe(false);
  });

  test('engagementSync ignores cached posts containing expired signed URLs', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredUrl = `https://proj.supabase.co/storage/v1/object/sign/drandee_media/stale.mp4?token=${makeTestJwt(nowSec - 60)}`;
    const freshUrl = 'https://proj.supabase.co/storage/v1/object/public/drandee_media/fresh.mp4';

    upsertCachedPost({ id: 4041, videoUrl: expiredUrl, stats: { respects: 2 } });
    expect(getCachedPost(4041)).toBeNull();

    const overlaid = overlayCachedPost({ id: 4041, videoUrl: freshUrl });
    expect(overlaid.videoUrl).toBe(freshUrl);
  });

  test('SafeImage retries once via /api/posts/:id on error and shows neutral placeholder if retry fails (no loop)', async () => {
    const brokenUrl = 'https://cdn.example.invalid/broken-1.jpg';
    const recoveredUrl = 'https://cdn.example.invalid/recovered-1.jpg';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        post: { id: 8801, imageUrl: recoveredUrl },
      }),
    });

    render(<SafeImage postId={8801} src={brokenUrl} alt="Recovered photo" />);
    const img = screen.getByRole('img', { name: 'Recovered photo' });
    expect(img).toHaveAttribute('src', brokenUrl);

    // First failure shows neutral fallback immediately and fires 1 refresh request
    fireEvent.error(img);
    expect(screen.getByLabelText('Media not available')).toBeInTheDocument();

    // Fresh URL arrives -> retries once with recovered URL
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Recovered photo' })).toHaveAttribute('src', recoveredUrl);
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Second failure stops permanently at neutral placeholder (never re-fetches / loops)
    fireEvent.error(screen.getByRole('img', { name: 'Recovered photo' }));
    expect(screen.getByLabelText('Media not available')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('VideoPlayer replaces dead player with neutral poster/placeholder on error and recovers once from fresh post URL', async () => {
    const staleVideo = 'https://cdn.example.invalid/stale-reel.mp4';
    const freshVideo = 'https://cdn.example.invalid/fresh-reel.mp4';
    const thumb = 'https://cdn.example.invalid/reel-poster.jpg';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        post: { id: 8802, videoUrl: freshVideo, thumbnailUrl: thumb },
      }),
    });

    render(
      <SettingsContext.Provider value={{ preferences: { autoplayVideos: false, dataSaverMode: false } }}>
        <VideoPlayer
          post={{
            id: 8802,
            caption: 'Reel clip',
            videoUrl: staleVideo,
            thumbnailUrl: thumb,
          }}
          isActive={false}
          paused={true}
        />
      </SettingsContext.Provider>
    );

    const videoEl = screen.getByLabelText('Reel clip');
    fireEvent.error(videoEl);

    // Dead video element removed, neutral placeholder rendered
    expect(screen.getByTestId('media-unavailable-tile')).toBeInTheDocument();
    expect(screen.queryByLabelText('Reel clip')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByLabelText('Reel clip')).toHaveAttribute('src', freshVideo);
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
