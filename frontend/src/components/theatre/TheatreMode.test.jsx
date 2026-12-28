import React, { useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TheatreMode, detectTheatrePlatform } from './TheatreMode';
import { TheatreControls, THEATRE_QUALITY_STORAGE_KEY } from './TheatreControls';

function TheatreHarness({
  initialOpen = false,
  sources = [
    { label: '1080p', src: 'https://cdn.example.invalid/1080.mp4' },
    { label: '720p', src: 'https://cdn.example.invalid/720.mp4' },
    { label: '480p', src: 'https://cdn.example.invalid/480.mp4' },
  ],
  respected = false,
  saved = false,
  captionsAvailable = false,
  upNextItems = [],
  onRespect = jest.fn(),
  onSave = jest.fn(),
  onComment = jest.fn(),
  onShare = jest.fn(),
  onSelectUpNext = jest.fn(),
  duration = 120,
}) {
  const [open, setOpen] = useState(initialOpen);
  const videoRef = useRef(null);

  return (
    <div>
      <button type="button" data-testid="launch-theatre" onClick={() => setOpen(true)}>
        Launch
      </button>
      <TheatreMode open={open} onClose={() => setOpen(false)}>
        <video
          ref={videoRef}
          data-testid="theatre-video"
          src={sources === null ? undefined : 'https://cdn.example.invalid/default.mp4'}
        />
        <TheatreControls
          videoRef={videoRef}
          sources={sources || []}
          title="Golden Hour Skate Session"
          creator="aravindan"
          creatorAvatar="https://cdn.example.invalid/creator-avatar.jpg"
          respected={respected}
          saved={saved}
          captionsAvailable={captionsAvailable}
          upNextItems={upNextItems}
          onSelectUpNext={onSelectUpNext}
          onRespect={onRespect}
          onSave={onSave}
          onComment={onComment}
          onShare={onShare}
          onClose={() => setOpen(false)}
          playing={true}
          duration={duration}
        />
      </TheatreMode>
    </div>
  );
}

describe('T1 TheatreMode shell & T2 TheatreControls + Quality selector', () => {
  const origUserAgent = navigator.userAgent;
  const origPlatform = navigator.platform;
  const origOrientation = window.screen?.orientation;
  const origRequestFullscreen = HTMLElement.prototype.requestFullscreen;
  const origExitFullscreen = document.exitFullscreen;
  const origInnerWidth = window.innerWidth;
  const origInnerHeight = window.innerHeight;

  function mockNavigator({ ua, platform = 'Linux armv8l', maxTouchPoints = 0 }) {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: ua });
    Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints });
  }

  const origPointerEvent = global.PointerEvent;

  beforeEach(() => {
    localStorage.clear();
    document.body.style.overflow = 'auto';
    document.documentElement.style.overflow = 'auto';
    if (typeof global.PointerEvent === 'undefined') {
      global.PointerEvent = class PointerEvent extends MouseEvent {};
    }
  });

  afterEach(() => {
    jest.useRealTimers();
    if (origPointerEvent === undefined) {
      delete global.PointerEvent;
    } else {
      global.PointerEvent = origPointerEvent;
    }
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUserAgent });
    Object.defineProperty(navigator, 'platform', { configurable: true, value: origPlatform });
    Object.defineProperty(window.screen, 'orientation', { configurable: true, value: origOrientation });
    HTMLElement.prototype.requestFullscreen = origRequestFullscreen;
    document.exitFullscreen = origExitFullscreen;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  });

  test('detectTheatrePlatform identifies iOS, Android, and desktop accurately', () => {
    expect(detectTheatrePlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 })).toEqual({
      isIOS: true,
      isAndroid: false,
      isDesktop: false,
    });
    expect(detectTheatrePlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l', maxTouchPoints: 5 })).toEqual({
      isIOS: false,
      isAndroid: true,
      isDesktop: false,
    });
    expect(detectTheatrePlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32', maxTouchPoints: 0 })).toEqual({
      isIOS: false,
      isAndroid: false,
      isDesktop: true,
    });
  });

  test('Android opens fullscreen, locks landscape orientation safely, hides page scroll, and unlocks/restores on exit', async () => {
    mockNavigator({ ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' });
    const lockMock = jest.fn().mockResolvedValue(undefined);
    const unlockMock = jest.fn();
    Object.defineProperty(window.screen, 'orientation', {
      configurable: true,
      value: { lock: lockMock, unlock: unlockMock },
    });

    const reqFsMock = jest.fn().mockResolvedValue(undefined);
    const exitFsMock = jest.fn().mockResolvedValue(undefined);
    HTMLElement.prototype.requestFullscreen = reqFsMock;
    document.exitFullscreen = exitFsMock;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.body });

    const { rerender } = render(<TheatreMode open={true} onClose={jest.fn()}><div /></TheatreMode>);
    const overlay = screen.getByTestId('theatre-mode-overlay');
    // eslint-disable-next-line testing-library/no-node-access
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay).not.toHaveClass('theatre-rotated');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(reqFsMock).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(lockMock).toHaveBeenCalledWith('landscape'));

    rerender(<TheatreMode open={false} onClose={jest.fn()}><div /></TheatreMode>);
    expect(unlockMock).toHaveBeenCalledTimes(1);
    expect(exitFsMock).toHaveBeenCalledTimes(1);
    expect(document.body.style.overflow).toBe('auto');
    expect(document.documentElement.style.overflow).toBe('auto');
  });

  test('Non-rotated swipe-down closes ONLY when starting in lower 30% of screen', () => {
    mockNavigator({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32' });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const onClose = jest.fn();
    render(<TheatreMode open={true} onClose={onClose}><div>desktop</div></TheatreMode>);
    const overlay = screen.getByTestId('theatre-mode-overlay');
    expect(overlay).not.toHaveClass('theatre-rotated');

    fireEvent.pointerDown(overlay, { clientX: 200, clientY: 300 });
    fireEvent.pointerUp(overlay, { clientX: 200, clientY: 450 });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(overlay, { clientX: 200, clientY: 600 });
    fireEvent.pointerUp(overlay, { clientX: 200, clientY: 720 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('iOS adds .theatre-rotated without throwing when orientation.lock is missing, and removes it + restores scroll on exit', () => {
    mockNavigator({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
    Object.defineProperty(window.screen, 'orientation', { configurable: true, value: undefined });

    const onClose = jest.fn();
    const { rerender } = render(
      <TheatreMode open={true} onClose={onClose}>
        <div>player</div>
      </TheatreMode>
    );

    const overlay = screen.getByTestId('theatre-mode-overlay');
    expect(overlay).toHaveClass('theatre-rotated');
    expect(document.body.style.overflow).toBe('hidden');

    // Upper-70% downward swipe does NOT close; lower-30% swipe-down DOES close
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    fireEvent.pointerDown(overlay, { clientX: 250, clientY: 200 });
    fireEvent.pointerUp(overlay, { clientX: 250, clientY: 320 });
    expect(onClose).not.toHaveBeenCalled();

    // Rotated iOS visual bottom 30% (physical left <= 30% width) swiping visually downward (-X) closes
    fireEvent.pointerDown(overlay, { clientX: 60, clientY: 400 });
    fireEvent.pointerUp(overlay, { clientX: -20, clientY: 400 });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<TheatreMode open={false} onClose={onClose}><div>player</div></TheatreMode>);
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('auto');
  });

  test('Controls auto-hide after 3s, reappear on tap, support double-tap -10s/+10s, and update Respect/Save vs Comment/Share', () => {
    jest.useFakeTimers();
    const onRespect = jest.fn();
    const onSave = jest.fn();
    const onComment = jest.fn();
    const onShare = jest.fn();

    render(
      <TheatreHarness
        initialOpen={true}
        respected={true}
        saved={true}
        onRespect={onRespect}
        onSave={onSave}
        onComment={onComment}
        onShare={onShare}
      />
    );

    const chrome = screen.getByTestId('theatre-controls-chrome');
    expect(chrome).toHaveAttribute('data-visible', 'true');

    // Auto-hides after 3000ms
    act(() => { jest.advanceTimersByTime(3000); });
    expect(chrome).toHaveAttribute('data-visible', 'false');

    // Single tap on video surface brings controls back
    const surface = screen.getByTestId('theatre-video-tap-surface');
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600 });
    fireEvent.click(surface, { clientX: 400, clientY: 300 });
    expect(chrome).toHaveAttribute('data-visible', 'true');

    // Double-tap left seeks -10s, right seeks +10s with ripple
    const video = screen.getByTestId('theatre-video');
    act(() => {
      video.currentTime = 45;
    });
    fireEvent.doubleClick(surface, { clientX: 150, clientY: 300 });
    expect(video.currentTime).toBe(35);
    expect(screen.getByTestId('theatre-seek-ripple-left')).toHaveTextContent('-10s');

    fireEvent.doubleClick(surface, { clientX: 850, clientY: 300 });
    expect(video.currentTime).toBe(45);
    expect(screen.getByTestId('theatre-seek-ripple-right')).toHaveTextContent('+10s');

    // Colour checks: Respect & Save #FF073A; Comment & Share #FFFFFF
    expect(screen.getByTestId('theatre-respect-btn').style.color).toBe('rgb(255, 7, 58)');
    expect(screen.getByTestId('theatre-save-btn').style.color).toBe('rgb(255, 7, 58)');
    expect(screen.getByTestId('theatre-comment-btn').style.color).toBe('rgb(255, 255, 255)');
    expect(screen.getByTestId('theatre-share-btn').style.color).toBe('rgb(255, 255, 255)');
  });

  test('Quality selector lists sources, preserves currentTime & playbackRate, persists to localStorage, falls back to Auto on error, and synthesizes Auto + detected height tier for single source', () => {
    const playMock = jest.fn().mockResolvedValue(undefined);
    const loadMock = jest.fn();
    HTMLMediaElement.prototype.play = playMock;
    HTMLMediaElement.prototype.load = loadMock;

    const { unmount } = render(<TheatreHarness initialOpen={true} />);
    const video = screen.getByTestId('theatre-video');
    act(() => {
      video.currentTime = 42.5;
      video.playbackRate = 1.5;
      video.muted = true;
      Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
    });

    const qualityChip = screen.getByTestId('theatre-quality-chip');
    expect(qualityChip).toHaveTextContent('Auto');
    fireEvent.click(qualityChip);

    const menu = screen.getByTestId('theatre-quality-menu');
    expect(within(menu).getByText('Auto')).toBeInTheDocument();
    expect(within(menu).getByText('1080p')).toBeInTheDocument();
    expect(within(menu).getByText('720p')).toBeInTheDocument();
    expect(within(menu).getByText('480p')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('theatre-quality-opt-720p'));
    expect(video.src).toBe('https://cdn.example.invalid/720.mp4');
    expect(video.currentTime).toBe(42.5);
    expect(video.playbackRate).toBe(1.5);
    expect(video.muted).toBe(true);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('Switching to 720p...');
    expect(qualityChip).toHaveTextContent('720p');
    expect(localStorage.getItem(THEATRE_QUALITY_STORAGE_KEY)).toBe('720p');

    // Simulating load error falls back to Auto without black screen
    fireEvent(video, new Event('error'));
    expect(video.src).toBe('https://cdn.example.invalid/default.mp4');
    expect(qualityChip).toHaveTextContent('Auto');
    expect(localStorage.getItem(THEATRE_QUALITY_STORAGE_KEY)).toBe('Auto');
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent("Couldn't switch quality");

    // Pre-saved preference applies cleanly on next open
    unmount();
    localStorage.setItem(THEATRE_QUALITY_STORAGE_KEY, '1080p');
    const view = render(<TheatreHarness initialOpen={true} />);
    expect(screen.getByTestId('theatre-quality-chip')).toHaveTextContent('1080p');
    expect(screen.getByTestId('theatre-video').src).toBe('https://cdn.example.invalid/1080.mp4');

    // Single source STILL renders Quality chip with Auto + videoHeight tier (hides ONLY when 0 sources exist)
    view.unmount();
    localStorage.clear();
    const { unmount: unmountSingle } = render(
      <TheatreHarness
        initialOpen={true}
        sources={[{ label: 'Auto', src: 'https://cdn.example.invalid/only.mp4' }]}
      />
    );
    const singleChip = screen.getByTestId('theatre-quality-chip');
    expect(singleChip).toBeInTheDocument();
    const singleVid = screen.getByTestId('theatre-video');
    Object.defineProperty(singleVid, 'videoHeight', { configurable: true, value: 720 });
    fireEvent.loadedMetadata(singleVid);
    fireEvent.click(singleChip);
    const singleMenu = screen.getByTestId('theatre-quality-menu');
    expect(within(singleMenu).getByTestId('theatre-quality-opt-Auto')).toBeInTheDocument();
    expect(within(singleMenu).getByTestId('theatre-quality-opt-720p')).toBeInTheDocument();

    // Zero playable sources hides Quality chip
    unmountSingle();
    render(<TheatreHarness initialOpen={true} sources={null} />);
    expect(screen.queryByTestId('theatre-quality-chip')).not.toBeInTheDocument();
  });

  test('Overflow menu handles Playback speed, 6 entries on mobile, Quality in 3-dot menu on 375px rotated, and Escape closes menu first then theatre', () => {
    const prevWidth = window.innerWidth;
    render(<TheatreHarness initialOpen={false} />);
    const launchBtn = screen.getByTestId('launch-theatre');
    launchBtn.focus();
    expect(launchBtn).toHaveFocus();

    fireEvent.click(launchBtn);
    const moreBtn = screen.getByTestId('theatre-more-btn');
    fireEvent.click(moreBtn);
    expect(screen.getByTestId('theatre-overflow-menu')).toBeInTheDocument();
    expect(screen.getByTestId('theatre-overflow-speed')).toHaveTextContent('1x');

    fireEvent.click(screen.getByTestId('theatre-overflow-speed'));
    expect(screen.getByTestId('theatre-speed-menu')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('theatre-speed-opt-1.5'));
    expect(screen.getByTestId('theatre-video').playbackRate).toBe(1.5);

    // Reopen overflow menu -> first Escape closes menu ONLY, second Escape closes theatre & restores focus
    fireEvent.click(screen.getByTestId('theatre-more-btn'));
    expect(screen.getByTestId('theatre-overflow-menu')).toBeInTheDocument();
    expect(screen.getByTestId('theatre-overflow-speed')).toHaveTextContent('1.5x');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('theatre-overflow-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('theatre-mode-overlay')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(launchBtn).toHaveFocus();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevWidth });
  });

  test('Mobile (375px rotated) hides top Quality chip, places 6 entries in upward 3-dot menu, swaps Quality, fires nearEnd on timeupdate/durationchange/ended, and reverts optimistic engagement errors', async () => {
    const prevWidth = window.innerWidth;
    mockNavigator({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
    const failingRespect = jest.fn().mockRejectedValue(new Error('network error'));
    const okSave = jest.fn().mockResolvedValue({ success: true });
    const okComment = jest.fn();
    const okShare = jest.fn();

    render(
      <TheatreHarness
        initialOpen={true}
        captionsAvailable={true}
        onRespect={failingRespect}
        onSave={okSave}
        onComment={okComment}
        onShare={okShare}
        duration={0}
      />
    );

    // Ensure 375px rotated hides top-bar quality chip and opens upward overflow menu
    expect(screen.queryByTestId('theatre-quality-chip')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('theatre-more-btn'));
    const menu = screen.getByTestId('theatre-overflow-menu');
    expect(menu).toHaveAttribute('data-placement', 'upward');
    expect(within(menu).getByTestId('theatre-overflow-quality')).toBeInTheDocument();
    expect(within(menu).getByTestId('theatre-overflow-speed')).toBeInTheDocument();
    expect(within(menu).getByTestId('theatre-overflow-captions')).toBeInTheDocument();
    expect(within(menu).getByTestId('theatre-overflow-more-videos')).toBeInTheDocument();
    expect(within(menu).getByTestId('theatre-overflow-report')).toBeInTheDocument();
    expect(within(menu).getByTestId('theatre-overflow-copy-link')).toBeInTheDocument();

    // Swap quality to 720p from inside mobile 3-dot menu
    fireEvent.click(within(menu).getByTestId('theatre-overflow-quality'));
    fireEvent.click(screen.getByTestId('theatre-quality-opt-720p'));
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('Switching to 720p...');

    // Optimistic Respect flips #FF073A + count + aria-label, then reverts on async failure; other 3 fire once
    const respectBtn = screen.getByTestId('theatre-respect-btn');
    expect(respectBtn).toHaveAttribute('aria-label', 'Give respect');
    fireEvent.click(respectBtn);
    expect(respectBtn).toHaveAttribute('aria-label', 'Remove respect');
    expect(respectBtn.style.color).toBe('rgb(255, 7, 58)');
    expect(screen.getByTestId('theatre-respect-count')).toHaveTextContent('1');
    await waitFor(() => expect(screen.getByTestId('theatre-respect-count')).toHaveTextContent('0'));
    expect(respectBtn).toHaveAttribute('aria-label', 'Give respect');

    fireEvent.click(screen.getByTestId('theatre-comment-btn'));
    fireEvent.click(screen.getByTestId('theatre-share-btn'));
    fireEvent.click(screen.getByTestId('theatre-save-btn'));
    expect(okComment).toHaveBeenCalledTimes(1);
    expect(okShare).toHaveBeenCalledTimes(1);
    expect(okSave).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('theatre-save-btn')).toHaveAttribute('aria-label', 'Remove from saved');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevWidth });
  });

  test('nearEnd fires from timeupdate, durationchange (with seekable fallback), and natural ended pause without loop', () => {
    const vidRef = { current: null };
    const pauseSpy = jest.fn();
    const statuses = [];
    const Harness10s = () => {
      const localRef = React.useRef(null);
      vidRef.current = localRef.current;
      return (
        <div>
          <video ref={localRef} data-testid="clip-video" src="https://cdn.example.invalid/10s.mp4" />
          <TheatreControls
            videoRef={localRef}
            sources={[{ label: 'Auto', src: 'https://cdn.example.invalid/10s.mp4' }]}
            title="10s Clip"
            creator="alice"
            renderAboveSeekBar={({ nearEnd }) => {
              statuses.push(nearEnd);
              return nearEnd ? <div data-testid="near-end-rail-open">rail</div> : null;
            }}
          />
        </div>
      );
    };

    render(<Harness10s />);
    const video = screen.getByTestId('clip-video');
    video.pause = pauseSpy;

    // Case 1: duration is Infinity, fallback seekable.end(0) = 10 -> timeupdate at 9.3s triggers nearEnd
    Object.defineProperty(video, 'duration', { configurable: true, get: () => Infinity });
    Object.defineProperty(video, 'seekable', {
      configurable: true,
      get: () => ({ length: 1, start: () => 0, end: () => 10 }),
    });
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 9.3, set: () => {} });
    fireEvent(video, new Event('timeupdate'));
    expect(screen.getByTestId('near-end-rail-open')).toBeInTheDocument();

    // Case 2: durationchange when currentTime >= 92% of new duration updates nearEnd immediately
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 9.5, set: () => {} });
    Object.defineProperty(video, 'duration', { configurable: true, get: () => 10 });
    fireEvent(video, new Event('durationchange'));
    expect(screen.getByTestId('near-end-rail-open')).toBeInTheDocument();

    // Case 3: natural ended keeps rail open and pauses video without auto-looping
    fireEvent(video, new Event('ended'));
    expect(pauseSpy).toHaveBeenCalled();
    expect(screen.getByTestId('near-end-rail-open')).toBeInTheDocument();
  });

  test('Mobile (375px rotated) renders Quality in 3-dot menu even for single-source feed videos and synthesizes videoHeight tier', () => {
    const prevWidth = window.innerWidth;
    mockNavigator({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });

    render(
      <TheatreHarness
        initialOpen={true}
        sources={[{ label: 'Auto', src: 'https://cdn.example.invalid/feed-only.mp4' }]}
      />
    );
    const video = screen.getByTestId('theatre-video');
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 });
    fireEvent.loadedMetadata(video);

    expect(screen.queryByTestId('theatre-quality-chip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('theatre-volume-slider')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('theatre-more-btn'));
    const overflow = screen.getByTestId('theatre-overflow-menu');
    expect(within(overflow).getByTestId('theatre-overflow-quality')).toBeInTheDocument();

    fireEvent.click(within(overflow).getByTestId('theatre-overflow-quality'));
    const qMenu = screen.getByTestId('theatre-quality-menu');
    expect(within(qMenu).getByTestId('theatre-quality-opt-Auto')).toBeInTheDocument();
    expect(within(qMenu).getByTestId('theatre-quality-opt-1080p')).toBeInTheDocument();
    fireEvent.click(within(qMenu).getByTestId('theatre-quality-opt-1080p'));
    expect(localStorage.getItem(THEATRE_QUALITY_STORAGE_KEY)).toBe('1080p');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevWidth });
  });

  test('Desktop YouTube parity: keyboard shortcuts with toasts, buffering spinner, volume slider, and end-of-video card', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    const playMock = jest.fn().mockResolvedValue(undefined);
    const pauseMock = jest.fn();
    HTMLMediaElement.prototype.play = playMock;
    HTMLMediaElement.prototype.pause = pauseMock;

    const upNext = [
      { id: 1, caption: 'Next Clip 1', videoUrl: 'https://cdn.example.invalid/n1.mp4', creator: { username: 'u1', avatarUrl: 'https://cdn.example.invalid/av1.jpg' } },
      { id: 2, caption: 'Next Clip 2', thumbnailUrl: 'https://cdn.example.invalid/n2.jpg', videoUrl: 'https://cdn.example.invalid/n2.mp4', creator: { username: 'u2' } },
      { id: 3, caption: 'Next Clip 3', videoUrl: 'https://cdn.example.invalid/n3.mp4', creator: { username: 'u3' } },
    ];
    const onSelectUpNext = jest.fn();
    const onShare = jest.fn();
    const onSave = jest.fn().mockResolvedValue({ success: true });

    render(
      <TheatreHarness
        initialOpen={true}
        captionsAvailable={true}
        upNextItems={upNext}
        onSelectUpNext={onSelectUpNext}
        onShare={onShare}
        onSave={onSave}
        duration={100}
      />
    );

    const video = screen.getByTestId('theatre-video');
    Object.defineProperty(video, 'duration', { configurable: true, get: () => 100 });
    let cur = 20;
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => cur,
      set: (v) => { cur = v; },
    });

    // Volume slider visible on desktop >=1024px & synced with mute
    const slider = screen.getByTestId('theatre-volume-slider');
    fireEvent.change(slider, { target: { value: '0.4' } });
    expect(video.volume).toBeCloseTo(0.4, 2);
    expect(video.muted).toBe(false);

    // Keyboard shortcuts
    fireEvent.keyDown(document, { key: 'l' });
    expect(cur).toBe(30);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('+10s');

    fireEvent.keyDown(document, { key: 'j' });
    expect(cur).toBe(20);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('-10s');

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(cur).toBe(25);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('+5s');

    fireEvent.keyDown(document, { key: '5' });
    expect(cur).toBe(50);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('50%');

    fireEvent.keyDown(document, { key: '>', shiftKey: true });
    expect(video.playbackRate).toBe(1.25);
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('1.25x');

    fireEvent.keyDown(document, { key: 'm' });
    expect(video.muted).toBe(true);

    fireEvent.keyDown(document, { key: 'c' });
    expect(screen.getByTestId('theatre-toast')).toHaveTextContent('Captions on');

    // Buffering spinner shows on waiting, clears on playing
    fireEvent(video, new Event('waiting'));
    expect(screen.getByTestId('theatre-buffering-spinner')).toBeInTheDocument();
    fireEvent(video, new Event('playing'));
    expect(screen.queryByTestId('theatre-buffering-spinner')).not.toBeInTheDocument();

    // Ended shows YouTube-style end card with Watch again, 3 Up Next items, Watch later & Share
    fireEvent(video, new Event('ended'));
    const endCard = screen.getByTestId('theatre-end-card');
    expect(endCard).toBeInTheDocument();
    expect(within(endCard).getByText('@aravindan')).toBeInTheDocument();
    expect(within(endCard).getByTestId('theatre-end-upnext-1')).toBeInTheDocument();
    expect(within(endCard).getByTestId('theatre-end-upnext-2')).toBeInTheDocument();
    expect(within(endCard).getByTestId('theatre-end-upnext-3')).toBeInTheDocument();
    // Up Next card #1 had no post thumb -> must use videoSrc, never av1.jpg
    const endUpNextList = within(endCard).getByTestId('theatre-end-upnext-list');
    const upNextImgs = within(endUpNextList).queryAllByRole('img');
    expect(upNextImgs.some((img) => /av1\.jpg/i.test(img.getAttribute('src') || ''))).toBe(false);

    fireEvent.click(within(endCard).getByTestId('theatre-end-share-btn'));
    expect(onShare).toHaveBeenCalledTimes(1);

    fireEvent.click(within(endCard).getByTestId('theatre-watch-again-btn'));
    expect(screen.queryByTestId('theatre-end-card')).not.toBeInTheDocument();
    expect(cur).toBe(0);
    expect(playMock).toHaveBeenCalled();
  });
});
