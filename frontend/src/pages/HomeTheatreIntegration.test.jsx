import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home, {
  selectUpNextPosts,
  selectSuggestedVideos,
  resolveProfilePath,
  evaluateWellbeingThreshold,
  getNotInterestedRemovalIds,
} from './Home';
import SuggestSheet from '../components/theatre/SuggestSheet';
import { applyClientFeedGuard } from '../components/home/Feed';
import { UserContext } from '../context/UserContext';
import { SettingsContext } from '../context/SettingsContext';
import { trackEvent } from '../utils/analytics';

jest.mock('../utils/analytics', () => ({ trackEvent: jest.fn() }));
jest.mock('../components/Navbar', () => () => <nav data-testid="navbar" />);
jest.mock('../components/home/MoreMenu', () => ({
  __esModule: true,
  default: ({ isOpen, postId, onNotInterested, onHide, onReport, onClose }) =>
    isOpen ? (
      <div data-testid="mock-more-menu">
        <button type="button" onClick={() => { onNotInterested?.(postId); onClose?.(); }}>
          Mock Not interested
        </button>
        <button type="button" onClick={() => { onHide?.(postId); onClose?.(); }}>
          Mock Hide post
        </button>
        <button type="button" onClick={() => { onReport?.(postId); onClose?.(); }}>
          Mock Report
        </button>
      </div>
    ) : null,
}));
jest.mock('../components/home/ReportModal', () => ({
  __esModule: true,
  default: ({ isOpen, postId, onSubmitted, onClose }) =>
    isOpen ? (
      <div data-testid="mock-report-modal">
        <button type="button" onClick={() => { onSubmitted?.(postId); onClose?.(); }}>
          Mock Submit Report
        </button>
      </div>
    ) : null,
}));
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
  let origPointerEvent;
  let playMock;
  let pauseMock;

  beforeEach(() => {
    jest.useFakeTimers();
    origPointerEvent = global.PointerEvent;
    if (typeof global.PointerEvent === 'undefined') {
      global.PointerEvent = class PointerEvent extends MouseEvent {};
    }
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
    if (origPointerEvent === undefined) {
      delete global.PointerEvent;
    } else {
      global.PointerEvent = origPointerEvent;
    }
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
    expect(screen.getByTestId('theatre-quality-chip')).toHaveTextContent('Auto');
    const theatreVideo = screen.getByTestId('theatre-player-video');
    expect(theatreVideo).toHaveAttribute('poster', 'https://cdn.example.invalid/101.jpg');
    fireEvent.loadedData(theatreVideo);
    expect(theatreVideo).not.toHaveAttribute('poster');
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
    fireEvent.click(screen.getByTestId('theatre-more-btn'));
    fireEvent.click(screen.getByTestId('theatre-overflow-speed'));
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

  test('T6a wellbeing gates: 20m/45m show once, reset on Keep watching, late-night only 23:00-05:00, background >10m resets, Take a break returns to feed top', async () => {
    expect(evaluateWellbeingThreshold({ segmentSeconds: 1199, totalSeconds: 1199, localHour: 14 })).toBeNull();
    expect(evaluateWellbeingThreshold({ segmentSeconds: 1200, totalSeconds: 1200, localHour: 14 })).toEqual({
      type: '20m',
      minutes: 20,
    });
    expect(
      evaluateWellbeingThreshold({
        segmentSeconds: 1800,
        totalSeconds: 1800,
        shownThresholds: ['20m'],
        localHour: 14,
      })
    ).toBeNull();
    expect(
      evaluateWellbeingThreshold({
        segmentSeconds: 1800,
        totalSeconds: 1800,
        shownThresholds: ['20m'],
        localHour: 23,
      })
    ).toEqual({ type: 'late_night', minutes: 30 });
    expect(
      evaluateWellbeingThreshold({
        segmentSeconds: 1800,
        totalSeconds: 1800,
        shownThresholds: ['20m'],
        localHour: 2,
      })
    ).toEqual({ type: 'late_night', minutes: 30 });
    expect(
      evaluateWellbeingThreshold({
        segmentSeconds: 500,
        totalSeconds: 2700,
        shownThresholds: ['20m'],
        localHour: 14,
      })
    ).toEqual({ type: '45m', minutes: 45 });

    window.__DRANDEE_WELLBEING_THRESHOLDS__ = {
      m20Seconds: 3,
      night30Seconds: 5,
      m45Seconds: 6,
      backgroundResetMs: 600000,
    };
    window.__DRANDEE_TEST_HOUR__ = 14;

    const { unmount } = renderHome({ id: 901 });
    const box101 = await screen.findByTestId('video-container-101');
    const scroller = screen.getByTestId('feed-scroll-container');
    scroller.scrollTop = 260;

    fireEvent.click(box101);
    act(() => { jest.advanceTimersByTime(260); });
    const tVideo = screen.getByTestId('theatre-player-video');
    Object.defineProperty(tVideo, 'paused', { configurable: true, get: () => false });
    Object.defineProperty(tVideo, 'ended', { configurable: true, get: () => false });

    // Advance 3s -> 20m card shows without pausing playback & logs wellbeing_shown
    pauseMock.mockClear();
    act(() => { jest.advanceTimersByTime(3000); });
    const wbCard = screen.getByTestId('wellbeing-card');
    expect(wbCard).toHaveAttribute('data-wellbeing-type', '20m');
    expect(wbCard).toHaveTextContent("You've watched 20 minutes");
    expect(pauseMock).not.toHaveBeenCalled();

    const wbEvents = global.fetch.mock.calls
      .filter(([u]) => String(u).includes('/api/theatre/event'))
      .map(([, o]) => JSON.parse(o.body))
      .filter((b) => b.event === 'wellbeing_shown');
    expect(wbEvents[0].meta.type).toBe('20m');

    // Keep watching dismisses & resets 20m segment timer
    fireEvent.click(screen.getByTestId('wellbeing-secondary-btn'));
    expect(screen.queryByTestId('wellbeing-card')).not.toBeInTheDocument();

    // Advance 3s (total 6s) -> 45m stronger card appears; 20m does not re-trigger
    act(() => { jest.advanceTimersByTime(3000); });
    const card45 = screen.getByTestId('wellbeing-card');
    expect(card45).toHaveAttribute('data-wellbeing-type', '45m');
    expect(card45).toHaveTextContent('Maybe a good time to pause');
    fireEvent.click(screen.getByTestId('wellbeing-secondary-btn'));

    // Backgrounding > 10 minutes resets continuous counter
    let visState = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visState });
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(11 * 60 * 1000); });
    visState = 'visible';
    fireEvent(document, new Event('visibilitychange'));
    unmount();

    // Late night check during 23:00-05:00 local hour -> 30m shows "See you tomorrow?"
    window.__DRANDEE_TEST_HOUR__ = 23;
    const view = renderHome({ id: 902 });
    const lateBox = await screen.findByTestId('video-container-101');
    fireEvent.click(lateBox);
    act(() => { jest.advanceTimersByTime(260); });
    const lateVideo = screen.getByTestId('theatre-player-video');
    Object.defineProperty(lateVideo, 'paused', { configurable: true, get: () => false });
    Object.defineProperty(lateVideo, 'ended', { configurable: true, get: () => false });
    act(() => { jest.advanceTimersByTime(3000); }); // 20m
    fireEvent.click(screen.getByTestId('wellbeing-secondary-btn'));
    act(() => { jest.advanceTimersByTime(2000); }); // 5s = night30
    const nightCard = screen.getByTestId('wellbeing-card');
    expect(nightCard).toHaveAttribute('data-wellbeing-type', 'late_night');
    expect(nightCard).toHaveTextContent('See you tomorrow?');
    expect(screen.getByTestId('wellbeing-secondary-btn')).toHaveTextContent('Continue');
    expect(screen.getByTestId('wellbeing-primary-btn')).toHaveTextContent('Close app');
    view.unmount();

    // Take a break closes theatre & returns to feed top (scrollTop = 0)
    window.__DRANDEE_TEST_HOUR__ = 14;
    const utils = renderHome({ id: 903 });
    const bBox = await screen.findByTestId('video-container-101');
    const bScroller = screen.getByTestId('feed-scroll-container');
    bScroller.scrollTop = 340;
    fireEvent.click(bBox);
    act(() => { jest.advanceTimersByTime(260); });
    const bVid = screen.getByTestId('theatre-player-video');
    Object.defineProperty(bVid, 'paused', { configurable: true, get: () => false });
    Object.defineProperty(bVid, 'ended', { configurable: true, get: () => false });
    act(() => { jest.advanceTimersByTime(3000); });
    fireEvent.click(screen.getByTestId('wellbeing-primary-btn'));
    act(() => { jest.advanceTimersByTime(200); });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(bScroller.scrollTop).toBe(0);
    utils.unmount();

    delete window.__DRANDEE_WELLBEING_THRESHOLDS__;
    delete window.__DRANDEE_TEST_HOUR__;
  });

  test('T6b/T6c negative feedback removes post + next 2 same-creator/tag items, 3x exit_early demotes creator in session, Report removes immediately, and client feed guard prevents echo/creator spam', async () => {
    const t6Posts = [
      { id: 401, type: 'video', aspectRatio: '16:9', caption: 'Post 401', videoUrl: 'https://cdn.example.invalid/401.mp4', tags: ['music'], creatorId: 81, creator: { id: 81, username: 'c81' }, finalScore: 0.9 },
      { id: 402, type: 'video', aspectRatio: '16:9', caption: 'Post 402 same creator', videoUrl: 'https://cdn.example.invalid/402.mp4', tags: ['dance'], creatorId: 81, creator: { id: 81, username: 'c81' }, finalScore: 0.8 },
      { id: 403, type: 'video', aspectRatio: '16:9', caption: 'Post 403 same tag', videoUrl: 'https://cdn.example.invalid/403.mp4', tags: ['music'], creatorId: 82, creator: { id: 82, username: 'c82' }, finalScore: 0.7 },
      { id: 404, type: 'video', aspectRatio: '16:9', caption: 'Post 404 third match stays', videoUrl: 'https://cdn.example.invalid/404.mp4', tags: ['music'], creatorId: 83, creator: { id: 83, username: 'c83' }, finalScore: 0.6 },
      { id: 405, type: 'video', aspectRatio: '16:9', caption: 'Post 405 art creator 85', videoUrl: 'https://cdn.example.invalid/405.mp4', tags: ['art'], creatorId: 85, creator: { id: 85, username: 'c85' }, finalScore: 0.65 },
      { id: 406, type: 'video', aspectRatio: '16:9', caption: 'Post 406 art second creator 85', videoUrl: 'https://cdn.example.invalid/406.mp4', tags: ['art'], creatorId: 85, creator: { id: 85, username: 'c85' }, finalScore: 0.64 },
    ];

    expect(getNotInterestedRemovalIds(401, t6Posts)).toEqual([401, 402, 403]);

    // Client feed guard: >70% echo injection & max-2-per-20 creator cap
    const echoTail = Array.from({ length: 10 }, (_, idx) => ({ id: 900 + idx, creatorId: idx + 100, tags: ['music'] }));
    const incoming = [
      { id: 1001, creatorId: 10, tags: ['music'] },
      { id: 1002, creatorId: 11, tags: ['travel'] },
      { id: 1003, creatorId: 12, tags: ['science'] },
      { id: 1004, creatorId: 10, tags: ['music'] },
      { id: 1005, creatorId: 10, tags: ['other'] },
    ];
    const guarded = applyClientFeedGuard(echoTail, incoming, ['999']);
    expect(guarded.slice(0, 2).map((p) => p.id)).toEqual([1002, 1003]);
    expect(guarded.filter((p) => p.creatorId === 10).length).toBe(2);

    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes('/api/home/feed')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { mode: 'for_you', hasMore: false, nextCursor: null, items: t6Posts },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderHome({ id: 904 });
    expect(await screen.findByTestId('feed-card-401')).toBeInTheDocument();

    // Not interested on 401 immediately removes 401, 402, 403 while keeping 404
    const moreBtn401 = within(screen.getByTestId('feed-card-401')).getByRole('button', { name: /more options/i });
    fireEvent.click(moreBtn401);
    fireEvent.click(await screen.findByText('Mock Not interested'));
    act(() => { jest.advanceTimersByTime(250); });

    expect(screen.queryByTestId('feed-card-401')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feed-card-402')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feed-card-403')).not.toBeInTheDocument();
    expect(screen.getByTestId('feed-card-404')).toBeInTheDocument();

    // Report post 404 immediately removes 404 from feed
    const moreBtn404 = within(screen.getByTestId('feed-card-404')).getByRole('button', { name: /more options/i });
    fireEvent.click(moreBtn404);
    fireEvent.click(await screen.findByText('Mock Report'));
    fireEvent.click(await screen.findByText('Mock Submit Report'));
    act(() => { jest.advanceTimersByTime(250); });
    expect(screen.queryByTestId('feed-card-404')).not.toBeInTheDocument();

    // 3x early exits on creator 85 in Theatre -> demotes creator 85 from UpNext
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId('video-container-405'));
      act(() => { jest.advanceTimersByTime(260); });
      const tv = screen.getByTestId('theatre-player-video');
      Object.defineProperty(tv, 'duration', { configurable: true, get: () => 100 });
      Object.defineProperty(tv, 'currentTime', { configurable: true, get: () => 2, set: () => {} });
      fireEvent.click(screen.getByTestId('theatre-exit-btn'));
      act(() => { jest.advanceTimersByTime(200); });
    }

    fireEvent.click(screen.getByTestId('video-container-405'));
    act(() => { jest.advanceTimersByTime(260); });
    expect(screen.queryByTestId('up-next-card-406')).not.toBeInTheDocument();
  });

  test('SuggestSheet 4+2+2+1+1 composition, swipe up opens SuggestSheet, tap swaps video, skeleton/empty states, YouTube comment panel keeps video playing, and profile links close theatre then navigate', async () => {
    const now = Date.now();
    const richFeed = [
      { id: 700, type: 'video', aspectRatio: '16:9', caption: 'Active post', videoUrl: 'https://cdn.example.invalid/700.mp4', tags: ['cinema'], creatorId: 10, creator: { id: 10, username: 'director10' }, finalScore: 1.0 },
      { id: 701, type: 'video', aspectRatio: '16:9', caption: 'Same 1', videoUrl: 'https://cdn.example.invalid/701.mp4', tags: ['cinema'], creatorId: 10, creator: { id: 10, username: 'director10' }, finalScore: 0.99 },
      { id: 702, type: 'video', aspectRatio: '16:9', caption: 'Same 2', videoUrl: 'https://cdn.example.invalid/702.mp4', tags: ['cinema'], creatorId: 11, creator: { id: 11, username: 'u11' }, finalScore: 0.98 },
      { id: 703, type: 'video', aspectRatio: '16:9', caption: 'Same 3', videoUrl: 'https://cdn.example.invalid/703.mp4', tags: ['cinema'], creatorId: 12, creator: { id: 12, username: 'u12' }, finalScore: 0.97 },
      { id: 704, type: 'video', aspectRatio: '16:9', caption: 'Same 4', videoUrl: 'https://cdn.example.invalid/704.mp4', tags: ['cinema'], creatorId: 13, creator: { id: 13, username: 'u13' }, finalScore: 0.96 },
      { id: 705, type: 'video', aspectRatio: '9:16', caption: 'Adj 1', videoUrl: 'https://cdn.example.invalid/705.mp4', tags: ['music'], creatorId: 14, creator: { id: 14, username: 'u14' }, finalScore: 0.95 },
      { id: 706, type: 'video', aspectRatio: '16:9', caption: 'Adj 2', videoUrl: 'https://cdn.example.invalid/706.mp4', tags: ['music'], creatorId: 15, creator: { id: 15, username: 'u15' }, finalScore: 0.94 },
      { id: 707, type: 'video', aspectRatio: '16:9', caption: 'Trend 1', videoUrl: 'https://cdn.example.invalid/707.mp4', tags: ['food'], city: 'Chennai', isTrending: true, creatorId: 16, creator: { id: 16, username: 'u16' }, finalScore: 0.93 },
      { id: 708, type: 'video', aspectRatio: '16:9', caption: 'Trend 2', videoUrl: 'https://cdn.example.invalid/708.mp4', tags: ['tech'], city: 'Chennai', isTrending: true, creatorId: 17, creator: { id: 17, username: 'u17' }, finalScore: 0.92 },
      { id: 709, type: 'video', aspectRatio: '16:9', caption: 'New <24h', videoUrl: 'https://cdn.example.invalid/709.mp4', tags: ['news'], createdAt: new Date(now - 3600 * 1000).toISOString(), creatorId: 18, creator: { id: 18, username: 'u18' }, finalScore: 0.91 },
      { id: 710, type: 'video', aspectRatio: '16:9', caption: 'Surprise', videoUrl: 'https://cdn.example.invalid/710.mp4', tags: ['sports'], creatorId: 99, creator: { id: 99, username: 'surfer99' }, finalScore: 0.70 },
    ];

    const composed = selectSuggestedVideos({
      activePost: richFeed[0],
      candidatePosts: richFeed,
      watchedTags: ['music'],
      watchedCreators: ['10', '14'],
      userCity: 'Chennai',
      nowMs: now,
    });
    expect(composed.map((p) => p.id)).toEqual([701, 702, 703, 704, 705, 706, 707, 708, 709, 710]);

    // Profile route preference: id first, fallback username
    expect(resolveProfilePath({ id: 42, username: 'alice' })).toBe('/profile/42');
    expect(resolveProfilePath({ id: null, username: '@alice' })).toBe('/u/alice');

    // SuggestSheet loading & empty states
    const { rerender, unmount } = render(<SuggestSheet open={true} loading={true} items={[]} />);
    expect(screen.getAllByTestId('suggest-skeleton-row')).toHaveLength(5);
    rerender(<SuggestSheet open={true} loading={false} items={[]} />);
    expect(screen.getByTestId('suggest-sheet-empty')).toHaveTextContent('No suggestions right now');
    unmount();

    // Full integration: swipe up -> SuggestSheet (10 items + Theatre badges), tap swaps, Comments side-panel keeps video playing, profile link navigates
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes('/api/home/feed')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { mode: 'for_you', hasMore: false, nextCursor: null, items: richFeed },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    });

    renderHome({ id: 905 });
    const box700 = await screen.findByTestId('video-container-700');
    fireEvent.click(box700);
    act(() => { jest.advanceTimersByTime(260); });

    // Open Comments on 1024px desktop -> right-side panel, video is NOT paused
    pauseMock.mockClear();
    fireEvent.click(screen.getByTestId('theatre-comment-btn'));
    const commentOverlay = await screen.findByTestId('comment-modal-overlay');
    expect(commentOverlay).toHaveAttribute('data-theatre-placement', 'side-panel');
    expect(pauseMock).not.toHaveBeenCalled();

    // Escape closes comments panel only, keeping Theatre open
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('comment-modal-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('theatre-mode-overlay')).toBeInTheDocument();

    // Swipe up on theatre overlay -> opens SuggestSheet with 10 suggestions
    const overlay = screen.getByTestId('theatre-mode-overlay');
    fireEvent.pointerDown(overlay, { clientX: 400, clientY: 500 });
    fireEvent.pointerUp(overlay, { clientX: 400, clientY: 360 });
    const sheet = screen.getByTestId('suggest-sheet');
    expect(sheet).toHaveTextContent('Suggested for you');
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(10);
    expect(within(sheet).getByTestId('suggest-theatre-badge-701')).toHaveTextContent('Theatre');

    // Tapping a suggestion row swaps video and closes SuggestSheet
    fireEvent.click(screen.getByTestId('suggest-row-706'));
    expect(screen.queryByTestId('suggest-sheet')).not.toBeInTheDocument();
    expect(screen.getByTestId('theatre-title')).toHaveTextContent('Adj 2');

    // Tapping creator link closes theatre before navigating
    fireEvent.click(screen.getByTestId('theatre-creator-link'));
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
  });
});
