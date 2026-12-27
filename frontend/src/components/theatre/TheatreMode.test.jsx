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
  onRespect = jest.fn(),
  onSave = jest.fn(),
  onComment = jest.fn(),
  onShare = jest.fn(),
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
          src="https://cdn.example.invalid/default.mp4"
        />
        <TheatreControls
          videoRef={videoRef}
          sources={sources}
          title="Golden Hour Skate Session"
          creator="aravindan"
          respected={respected}
          saved={saved}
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

  test('Quality selector lists sources, preserves currentTime & playbackRate, persists to localStorage, falls back to Auto on error, and hides when <= 1 source', () => {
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

    // Single source hides Quality chip completely
    view.unmount();
    render(<TheatreHarness initialOpen={true} sources={[{ label: 'Auto', src: 'https://cdn.example.invalid/only.mp4' }]} />);
    expect(screen.queryByTestId('theatre-quality-chip')).not.toBeInTheDocument();
  });

  test('Speed menu changes playbackRate, Escape closes menu first then theatre, and focus restores on close', () => {
    render(<TheatreHarness initialOpen={false} />);
    const launchBtn = screen.getByTestId('launch-theatre');
    launchBtn.focus();
    expect(launchBtn).toHaveFocus();

    fireEvent.click(launchBtn);
    const speedChip = screen.getByTestId('theatre-speed-chip');
    expect(speedChip).toHaveTextContent('1x');

    fireEvent.click(speedChip);
    expect(screen.getByTestId('theatre-speed-menu')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('theatre-speed-opt-1.5'));
    expect(speedChip).toHaveTextContent('1.5x');
    expect(screen.getByTestId('theatre-video').playbackRate).toBe(1.5);

    // Open speed menu again -> first Escape closes menu ONLY, second Escape closes theatre & restores focus
    fireEvent.click(speedChip);
    expect(screen.getByTestId('theatre-speed-menu')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('theatre-speed-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('theatre-mode-overlay')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('theatre-mode-overlay')).not.toBeInTheDocument();
    expect(launchBtn).toHaveFocus();
  });
});
