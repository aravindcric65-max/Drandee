import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home, { selectUpNextPosts } from './Home';
import { UserContext } from '../context/UserContext';
import { SettingsContext } from '../context/SettingsContext';
import { trackEvent } from '../utils/analytics';

jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));
jest.mock('../components/Navbar', () => () => <nav data-testid="navbar" />);
jest.mock('../components/profile/ProfileContentViewer', () => ({
  ProfileContentViewer: ({ selectedPostId }) => (
    <div data-testid="profile-content-viewer" data-post-id={String(selectedPostId)} />
  ),
}));
jest.mock('../components/home/PostActions', () => ({
  PostActions: ({ post, onRespect, onComment }) => (
    <div data-testid={`post-actions-${post.id}`}>
      <button type="button" onClick={() => onRespect?.(post.id)}>
        Action Respect
      </button>
      <button type="button" onClick={() => onComment?.(post.id)}>
        Action Comment
      </button>
    </div>
  ),
}));

const samplePosts = [
  {
    id: 101,
    type: 'video',
    aspectRatio: '16:9',
    caption: 'Landscape skatepark session',
    videoUrl: 'https://cdn.example.invalid/101.mp4',
    thumbnailUrl: 'https://cdn.example.invalid/101.jpg',
    durationMs: 100000,
    creatorId: 11,
    creator: { id: 11, username: 'alice', displayName: 'Alice' },
    stats: { respects: 42, comments: 4, shares: 1, views: 500 },
  },
  {
    id: 102,
    type: 'video',
    aspectRatio: '9:16',
    caption: 'Portrait reel clip',
    videoUrl: 'https://cdn.example.invalid/102.mp4',
    thumbnailUrl: 'https://cdn.example.invalid/102.jpg',
    durationMs: 45000,
    creatorId: 12,
    creator: { id: 12, username: 'bob', displayName: 'Bob' },
    stats: { respects: 19, comments: 2, shares: 0, views: 210 },
  },
  {
    id: 103,
    type: 'image',
    aspectRatio: '1.85',
    caption: 'Up next wide shot',
    imageUrl: 'https://cdn.example.invalid/103.jpg',
    creatorId: 13,
    creator: { id: 13, username: 'charlie', displayName: 'Charlie' },
    stats: { respects: 88, comments: 5, shares: 3, views: 900 },
  },
  {
    id: 104,
    type: 'video',
    aspectRatio: '1.85:1',
    caption: 'Ultra wide night ride',
    videoUrl: 'https://cdn.example.invalid/104.mp4',
    thumbnailUrl: 'https://cdn.example.invalid/104.jpg',
    duration: 135,
    creatorId: 14,
    creator: { id: 14, username: 'diana', displayName: 'Diana' },
    stats: { respects: 61, comments: 1, shares: 2, views: 340 },
  },
];

describe('T3 Home Feed Theatre integration & T4 UpNextRail', () => {
  let origFetch;
  let origIntersectionObserver;
  let origMatchMedia;
  let origPlay;
  let origPause;
  let playMock;
  let pauseMock;

  beforeEach(() => {
    jest.useFakeTimers();
    origFetch = global.fetch;
    origIntersectionObserver = window.IntersectionObserver;
    origMatchMedia = window.matchMedia;
    origPlay = HTMLMediaElement.prototype.play;
    origPause = HTMLMediaElement.prototype.pause;
    playMock = jest.fn().mockResolvedValue(undefined);
    pauseMock = jest.fn();
    HTMLMediaElement.prototype.play = playMock;
    HTMLMediaElement.prototype.pause = pauseMock;

    window.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };

    window.matchMedia = jest.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));

    trackEvent.mockReset();

    global.fetch = jest.fn(async (url) => {
      const s = String(url);
      if (s.includes('/api/home/feed')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { mode: 'for_you', hasMore: false, nextCursor: null, items: samplePosts },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = origFetch;
    window.IntersectionObserver = origIntersectionObserver;
    window.matchMedia = origMatchMedia;
    HTMLMediaElement.prototype.play = origPlay;
    HTMLMediaElement.prototype.pause = origPause;
  });

  function renderHome(userOverrides = {}) {
    const giveRespect = jest.fn();
    const savePost = jest.fn();
    const markWatched = jest.fn();
    const utils = render(
      <MemoryRouter>
        <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
          <UserContext.Provider
            value={{
              user: { id: 1, following: [], savedPosts: [], city: 'Chennai', state: 'TN', ...userOverrides },
              giveRespect,
              savePost,
              incrementShare: jest.fn(),
              muteCreator: jest.fn(),
              updateUser: jest.fn(),
              markWatched,
            }}
          >
            <Home />
          </UserContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>
    );
    return { ...utils, giveRespect, savePost, markWatched };
  }

  test('landscape (>=1.5) opens theatre on single tap, hides single-source Quality chip, double-tap respects without opening theatre, and rail/caption taps stay in feed', async () => {
    const { giveRespect, markWatched } = renderHome();

    const landscapeBox = await screen.findByTestId('video-container-101');
    const portraitBox = screen.getByTestId('video-container-102');

    // Hint renders ONLY on theatre-eligible (>= 1.5) landscape video
    expect(within(landscapeBox).getByTestId('video-theatre-hint')).toHaveTextContent('Tap for theatre');
    expect(within(portraitBox).queryByTestId('video-theatre-hint')).not.toBeInTheDocument();

    // Tapping caption/action rail must NOT open theatre
    fireEvent.click(screen.getByText('Landscape skatepark session'));
    fireEvent.click(within(screen.getAllByTestId('post-actions-101')[0]).getByRole('button', { name: 'Action Respect' }));
    act(() => { jest.advanceTimersByTime(300); });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(giveRespect).toHaveBeenCalledWith(101);
    giveRespect.mockClear();

    // Double-tap triggers Respect without opening theatre
    fireEvent.click(landscapeBox);
    fireEvent.doubleClick(landscapeBox);
    act(() => { jest.advanceTimersByTime(300); });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(giveRespect).toHaveBeenCalledWith(101, true);

    // Portrait tap still uses ProfileContentViewer, never TheatreMode
    fireEvent.click(portraitBox);
    await act(async () => { jest.advanceTimersByTime(260); });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(await screen.findByTestId('profile-content-viewer')).toHaveAttribute('data-post-id', '102');

    // Scroll feed and confirm single tap on landscape opens TheatreMode with hidden single-source Quality chip
    const scroller = screen.getByTestId('feed-scroll-container');
    scroller.scrollTop = 420;
    const feedVid101 = within(landscapeBox).getByLabelText('Landscape skatepark session');
    Object.defineProperty(feedVid101, 'paused', { configurable: true, get: () => false });

    playMock.mockClear();
    fireEvent.click(landscapeBox);
    act(() => { jest.advanceTimersByTime(260); });

    const theatreOverlay = screen.getByTestId('theatre-mode-overlay');
    expect(theatreOverlay).toBeInTheDocument();
    expect(screen.queryByTestId('theatre-quality-chip')).not.toBeInTheDocument();
    expect(markWatched).toHaveBeenCalledWith(101, 'home_theatre');
    expect(trackEvent).toHaveBeenCalledWith('video_view', { surface: 'theatre', content_type: 'video' });

    // Exiting theatre via Escape stops theatre video, restores scrollTop=420, resumes playing feed video, and restores focus
    playMock.mockClear();
    fireEvent.keyDown(document, { key: 'Escape' });
    act(() => { jest.advanceTimersByTime(200); });

    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(scroller.scrollTop).toBe(420);
    expect(playMock).toHaveBeenCalled();
  });

  test('UpNextRail appears on control reveal & at 92% progress even when controls hide, and switches items cleanly inside Theatre', async () => {
    renderHome({ id: 2 });

    const landscapeBox = await screen.findByTestId('video-container-101');
    fireEvent.click(landscapeBox);
    act(() => { jest.advanceTimersByTime(260); });

    // Initially controls visible -> UpNextRail shows next items (102, 103, 104; never 101)
    const rail = screen.getByTestId('up-next-rail');
    expect(within(rail).queryByTestId('up-next-card-101')).not.toBeInTheDocument();
    expect(within(rail).getByTestId('up-next-card-102')).toBeInTheDocument();
    expect(within(rail).getByTestId('up-next-card-103')).toBeInTheDocument();
    expect(within(rail).getByTestId('up-next-card-104')).toBeInTheDocument();

    // After 3000ms controls auto-hide -> UpNextRail hides until >= 92%
    act(() => { jest.advanceTimersByTime(3100); });
    expect(screen.getByTestId('theatre-controls-chrome')).toHaveAttribute('data-visible', 'false');
    expect(screen.queryByTestId('up-next-rail')).not.toBeInTheDocument();

    // Advance theatre video to 93% (93s / 100s) -> UpNextRail auto-appears even while controls are hidden
    const tVideo = screen.getByTestId('theatre-player-video');
    Object.defineProperty(tVideo, 'duration', { configurable: true, get: () => 100 });
    Object.defineProperty(tVideo, 'currentTime', { configurable: true, get: () => 93, set: () => {} });
    fireEvent.timeUpdate(tVideo);

    const railAtEnd = screen.getByTestId('up-next-rail');
    expect(railAtEnd).toBeInTheDocument();

    // Tap UpNext card 104 -> stays inside open Theatre overlay and switches video cleanly
    fireEvent.click(screen.getByTestId('up-next-card-104'));
    expect(screen.getByTestId('theatre-mode-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('theatre-title')).toHaveTextContent('Ultra wide night ride');
    // Already watched posts (101, 104) are excluded from UpNext
    expect(screen.queryByTestId('up-next-card-101')).not.toBeInTheDocument();
    expect(screen.queryByTestId('up-next-card-104')).not.toBeInTheDocument();
  });

  test('T5a/T5c fires open, close (watchedSeconds + completionPct + exitMethod), quality_change, speed_change, and upnext_tap events, and yields 3+1+1+1 up-next composition', async () => {
    const t5Posts = [
      {
        id: 201,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Active cinema video',
        videoUrl: 'https://cdn.example.invalid/201.mp4',
        qualities: [
          { label: '1080p', src: 'https://cdn.example.invalid/201-1080.mp4' },
          { label: '720p', src: 'https://cdn.example.invalid/201-720.mp4' },
        ],
        thumbnailUrl: 'https://cdn.example.invalid/201.jpg',
        duration: 100,
        tags: ['cinema'],
        creatorId: 50,
        creator: { id: 50, username: 'director', displayName: 'Director' },
        finalScore: 0.9,
        stats: { respects: 100 },
      },
      {
        id: 202,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Same creator pick 1',
        videoUrl: 'https://cdn.example.invalid/202.mp4',
        tags: ['cinema'],
        creatorId: 50,
        creator: { id: 50, username: 'director', displayName: 'Director' },
        finalScore: 0.95,
        stats: { respects: 90 },
      },
      {
        id: 203,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Same tag high score',
        videoUrl: 'https://cdn.example.invalid/203.mp4',
        tags: ['cinema'],
        creatorId: 51,
        creator: { id: 51, username: 'editor', displayName: 'Editor' },
        finalScore: 0.88,
        stats: { respects: 80 },
      },
      {
        id: 204,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Same tag runner up',
        videoUrl: 'https://cdn.example.invalid/204.mp4',
        tags: ['cinema'],
        creatorId: 52,
        creator: { id: 52, username: 'gaffer', displayName: 'Gaffer' },
        finalScore: 0.82,
        stats: { respects: 70 },
      },
      {
        id: 205,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Adjacent watched niche music',
        videoUrl: 'https://cdn.example.invalid/205.mp4',
        tags: ['music'],
        creatorId: 53,
        creator: { id: 53, username: 'composer', displayName: 'Composer' },
        finalScore: 0.86,
        stats: { respects: 60 },
      },
      {
        id: 206,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Same creator slot 5',
        videoUrl: 'https://cdn.example.invalid/206.mp4',
        tags: ['cinema'],
        creatorId: 50,
        creator: { id: 50, username: 'director', displayName: 'Director' },
        finalScore: 0.78,
        stats: { respects: 50 },
      },
      {
        id: 207,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Surprise untouched creator sports',
        videoUrl: 'https://cdn.example.invalid/207.mp4',
        tags: ['sports'],
        creatorId: 99,
        creator: { id: 99, username: 'surfer', displayName: 'Surfer' },
        finalScore: 0.7,
        stats: { respects: 40 },
      },
      {
        id: 208,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Blocked creator post',
        videoUrl: 'https://cdn.example.invalid/208.mp4',
        tags: ['cinema'],
        creatorId: 666,
        creator: { id: 666, username: 'blocked', displayName: 'Blocked' },
        finalScore: 0.99,
        stats: { respects: 999 },
      },
      {
        id: 209,
        type: 'video',
        aspectRatio: '16:9',
        caption: 'Muted creator post',
        videoUrl: 'https://cdn.example.invalid/209.mp4',
        tags: ['cinema'],
        creatorId: 777,
        creator: { id: 777, username: 'muted', displayName: 'Muted' },
        finalScore: 0.99,
        stats: { respects: 999 },
      },
    ];

    // Pure selector verification: exact 3+1+1+1 order & exclusions
    const selected = selectUpNextPosts({
      activePost: t5Posts[0],
      candidatePosts: t5Posts,
      watchedTheatreIds: [],
      watchedTags: ['music'],
      watchedCreators: ['50', '53'],
      shownPostIds: [],
      blockedCreatorIds: ['666'],
      mutedCreatorIds: ['777'],
    });
    expect(selected.map((p) => p.id)).toEqual([202, 203, 204, 205, 206, 207]);

    // Watched posts and thin-pool fallback (>=3 items, relaxes surprise then adjacent)
    const thinSelected = selectUpNextPosts({
      activePost: t5Posts[0],
      candidatePosts: [t5Posts[0], t5Posts[1], t5Posts[2], t5Posts[5]],
      watchedTheatreIds: [],
      watchedTags: [],
      watchedCreators: ['50'],
    });
    expect(thinSelected.length).toBe(3);

    // Full Home component telemetry wiring check
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes('/api/home/feed')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { mode: 'for_you', hasMore: false, nextCursor: null, items: t5Posts },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderHome({ blockedUsers: [666], mutedCreators: [777] });

    const box201 = await screen.findByTestId('video-container-201');
    fireEvent.click(box201);
    act(() => { jest.advanceTimersByTime(260); });

    const theatreCalls = () =>
      global.fetch.mock.calls
        .filter(([u]) => String(u).includes('/api/theatre/event'))
        .map(([, opts]) => ({ opts, body: JSON.parse(opts.body) }));

    const openEv = theatreCalls().find((c) => c.body.event === 'open');
    expect(openEv).toBeTruthy();
    expect(openEv.opts.keepalive).toBe(true);
    expect(openEv.body.postId).toBe(201);

    // Change quality + speed inside controls -> quality_change & speed_change fire
    fireEvent.click(screen.getByTestId('theatre-quality-chip'));
    fireEvent.click(screen.getByTestId('theatre-quality-opt-720p'));
    fireEvent.click(screen.getByTestId('theatre-speed-chip'));
    fireEvent.click(screen.getByTestId('theatre-speed-opt-1.5'));

    const qEv = theatreCalls().find((c) => c.body.event === 'quality_change');
    const sEv = theatreCalls().find((c) => c.body.event === 'speed_change');
    expect(qEv?.body.meta.quality_to).toBe('720p');
    expect(sEv?.body.meta.speed_rate).toBe(1.5);

    // Tap UpNext card -> fires close (upnext), upnext_tap (from_post/to_post), open (to_post)
    const videoEl = screen.getByTestId('theatre-player-video');
    Object.defineProperty(videoEl, 'duration', { configurable: true, get: () => 100 });
    Object.defineProperty(videoEl, 'currentTime', { configurable: true, get: () => 45, set: () => {} });

    fireEvent.click(screen.getByTestId('up-next-card-202'));
    const tapEv = theatreCalls().find((c) => c.body.event === 'upnext_tap');
    expect(tapEv).toBeTruthy();
    expect(tapEv.body.meta.from_post).toBe(201);
    expect(tapEv.body.meta.to_post).toBe(202);
    expect(tapEv.body.meta.rail_position).toBe(0);

    // Close via button with watchedSeconds = 45 -> close event has duration & completionPct = 0.45
    const nextVideoEl = screen.getByTestId('theatre-player-video');
    Object.defineProperty(nextVideoEl, 'duration', { configurable: true, get: () => 100 });
    Object.defineProperty(nextVideoEl, 'currentTime', { configurable: true, get: () => 5, set: () => {} });

    fireEvent.click(screen.getByTestId('theatre-exit-btn'));
    act(() => { jest.advanceTimersByTime(200); });

    const closeEvents = theatreCalls().filter((c) => c.body.event === 'close');
    expect(closeEvents[0].body.meta.watchedSeconds).toBe(45);
    expect(closeEvents[0].body.meta.completionPct).toBe(0.45);
    expect(closeEvents[0].body.meta.exit_method).toBe('upnext');
    expect(closeEvents[1].body.meta.watchedSeconds).toBe(5);
    expect(closeEvents[1].body.meta.exitEarly).toBe(true);
    expect(closeEvents[1].body.meta.exit_method).toBe('button');
  });

  test('prefers-reduced-motion skips stagger classes and closes theatre immediately without 180ms wait', async () => {
    window.matchMedia = jest.fn((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));

    renderHome({ id: 3 });
    const landscapeBox = await screen.findByTestId('video-container-101');
    fireEvent.click(landscapeBox);
    act(() => { jest.advanceTimersByTime(260); });

    const rail = screen.getByTestId('up-next-rail');
    expect(rail).toHaveClass('up-next-rail--reduced');
    expect(screen.getByTestId('up-next-card-102').style.animationDelay).toBe('');

    // Closing with Escape unmounts synchronously when reduced-motion is enabled
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
  });
});
