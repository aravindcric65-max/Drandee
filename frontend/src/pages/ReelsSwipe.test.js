import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Reels, { resetReelsFeedCache } from './Reels';
import { UserContext } from '../context/UserContext';
import { REEL_PRESS_HOLD_PAUSE_MS } from '../utils/reelsGesture';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('../components/Navbar', () => (props) => (
  <nav
    data-testid="navbar"
    data-variant={props?.variant || 'default'}
    data-transparent={String(Boolean(props?.transparent))}
  />
));

jest.mock('../components/reels/VideoPlayer', () => ({
  VideoPlayer: ({ post, isActive, paused }) => (
    <div
      data-testid={`video-player-${post.id}`}
      data-active={String(Boolean(isActive))}
      data-paused={String(Boolean(paused))}
    />
  ),
}));

const sampleFeed = [101, 102, 103].map((id) => ({
  id,
  type: 'video',
  content_type: 'video',
  videoUrl: `https://ik.imagekit.io/drandee/v${id}.mp4`,
  creatorId: id,
  creator: { id, username: `creator_${id}`, displayName: `Creator ${id}`, avatarUrl: '' },
  stats: { respects: 1, comments: 0, shares: 0, saves: 0, views: 10 },
}));

describe('Reels one-gesture-one-reel swipe, press-hold pause, keyboard & wheel', () => {
  let origFetch;

  beforeEach(() => {
    resetReelsFeedCache();
    jest.useFakeTimers();
    origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, posts: sampleFeed, pagination: { hasMore: false } }),
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = origFetch;
  });

  function renderReels(extraContext = {}) {
    return render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [], ...extraContext }}>
          <Reels />
        </UserContext.Provider>
      </MemoryRouter>
    );
  }

  test('does not render velocity indicator badge on reels even when velocity data exists in context', async () => {
    renderReels({
      velocity: { intensity: 'low', score: 1.5, watchVelocity: 1.1, interactionVelocity: 0.4, skipRate: 0.1 },
    });

    await screen.findByTestId('reel-slide-101');
    const nav = screen.getByTestId('navbar');
    expect(nav).toHaveAttribute('data-variant', 'overlay');
    expect(nav).toHaveAttribute('data-transparent', 'true');
    expect(screen.queryByText(/^low$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Velocity Stats/i)).not.toBeInTheDocument();
  });

  test('keyboard ArrowDown/ArrowUp moves strictly one reel with cooldown, press-and-hold pauses & release resumes', async () => {
    renderReels();

    const v1 = await screen.findByTestId('video-player-101');
    expect(v1).toHaveAttribute('data-active', 'true');

    // Rapid double wheel triggers cooldown so only 1 reel advances
    const viewport = screen.getByTestId('reels-viewport');
    fireEvent.wheel(viewport, { deltaY: 120 });
    fireEvent.wheel(viewport, { deltaY: 120 });

    await waitFor(() => {
      expect(screen.getByTestId('video-player-102')).toHaveAttribute('data-active', 'true');
    });
    expect(screen.getByTestId('video-player-103')).toHaveAttribute('data-active', 'false');

    // Advance past lock and use ArrowUp to go back 1 reel
    act(() => { jest.advanceTimersByTime(500); });
    fireEvent.keyDown(window, { key: 'ArrowUp' });

    await waitFor(() => {
      expect(screen.getByTestId('video-player-101')).toHaveAttribute('data-active', 'true');
    });

    // Press and hold pauses active reel; release resumes it
    fireEvent.pointerDown(viewport, { pointerId: 1, clientX: 200, clientY: 400, button: 0 });
    act(() => { jest.advanceTimersByTime(REEL_PRESS_HOLD_PAUSE_MS + 20); });
    expect(screen.getByTestId('video-player-101')).toHaveAttribute('data-paused', 'true');

    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 200, clientY: 400 });
    expect(screen.getByTestId('video-player-101')).toHaveAttribute('data-paused', 'false');
  });

  test('tap hitbox uses card bounds minus right rail width and centers pause indicator on active reel', async () => {
    renderReels();

    const slides = await screen.findAllByTestId('reel-slide-101');
    const slide = slides[0];
    const rail = screen.getAllByTestId('reels-right-action-bar')[0];
    slide.getBoundingClientRect = () => ({ left: 0, top: 0, width: 375, height: 748, right: 375, bottom: 748 });
    rail.getBoundingClientRect = () => ({ left: 303, top: 420, width: 72, height: 280, right: 375, bottom: 700 });

    const viewport = screen.getByTestId('reels-viewport');
    // Tapping over right rail column (x = 340 > 303) must NOT toggle pause
    fireEvent.click(viewport, { clientX: 340, clientY: 200 });
    act(() => { jest.advanceTimersByTime(260); });
    expect(screen.getAllByTestId('video-player-101')[0]).toHaveAttribute('data-paused', 'false');
    expect(screen.queryByTestId('reels-pause-indicator')).not.toBeInTheDocument();

    // Tapping centered in video area (x = 187 < 303) toggles pause and renders centred indicator
    fireEvent.click(viewport, { clientX: 187, clientY: 374 });
    act(() => { jest.advanceTimersByTime(260); });
    expect(screen.getAllByTestId('video-player-101')[0]).toHaveAttribute('data-paused', 'true');
    expect(screen.getAllByTestId('reels-pause-indicator')[0]).toBeInTheDocument();
  });

  test('filters out landscape and square videos from Reels feed by orientation', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        posts: [
          {
            id: 201,
            type: 'reel',
            content_type: 'video',
            width: 720,
            height: 1280,
            videoUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/portrait.mp4',
            creator: { id: 1, username: 'p_user' },
          },
          {
            id: 202,
            type: 'video',
            content_type: 'video',
            width: 1920,
            height: 1080,
            videoUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/landscape.mp4',
            creator: { id: 2, username: 'l_user' },
          },
          {
            id: 203,
            type: 'video',
            content_type: 'video',
            width: 1080,
            height: 1080,
            videoUrl: 'https://proj.supabase.co/storage/v1/object/public/drandee-media/square.mp4',
            creator: { id: 3, username: 's_user' },
          },
        ],
        pagination: { hasMore: false },
      }),
    });

    renderReels();
    await screen.findByTestId('reel-slide-201');
    expect(screen.queryByTestId('reel-slide-202')).not.toBeInTheDocument();
    expect(screen.queryByTestId('reel-slide-203')).not.toBeInTheDocument();
  });
});
