import React from 'react';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RightActionBar } from './RightActionBar';
import { BottomSection } from './BottomSection';
import { VideoPlayer } from './VideoPlayer';
import { PrivacyMenu } from './PrivacyMenu';
import Reels from '../../pages/Reels';
import { SettingsContext } from '../../context/SettingsContext';
import { UserContext } from '../../context/UserContext';

jest.mock('../Navbar', () => () => <nav data-testid="navbar" />);

const samplePost = {
  id: 301,
  type: 'video',
  caption: 'Evening busking on the beach #music',
  creatorId: 12,
  creator: {
    id: 12,
    username: 'sara_sounds',
    displayName: 'Sara',
    avatarUrl: '',
  },
  stats: { respects: 12, comments: 3, shares: 1, saves: 4, views: 210 },
};

describe('Item 4: Clean full-screen Reels UI', () => {
  test('RightActionBar renders flat 2D white filled icons and turns engaged states #FF073A with glow while keeping counts #FFFFFF', () => {
    const fs = require('fs');
    const path = require('path');
    const { rerender } = render(
      <RightActionBar
        post={samplePost}
        respected={false}
        saved={false}
        commentActive={false}
        shareActive={false}
        liveRespects={12}
        commentCount={3}
        shareCount={1}
        paused={false}
        onRespect={jest.fn()}
        onComment={jest.fn()}
        onShare={jest.fn()}
        onSave={jest.fn()}
        onMore={jest.fn()}
        onAudioClick={jest.fn()}
      />
    );

    const bar = screen.getByTestId('reels-right-action-bar');
    expect(bar.style.gap).toBe('20px');

    const actionButtons = screen.getAllByTestId('reel-action-btn');
    expect(actionButtons).toHaveLength(5);
    actionButtons.forEach((btn) => {
      expect(parseInt(btn.style.minWidth, 10)).toBeGreaterThanOrEqual(48);
      expect(parseInt(btn.style.minHeight, 10)).toBeGreaterThanOrEqual(48);
      expect(btn.style.gap).toBe('2px');
      expect(['transparent', 'none transparent']).toContain(btn.style.background);
      expect(btn.style.backgroundImage).toBe('none');
      expect(btn.style.boxShadow).toBe('none');
      expect(['0', '0px', '']).toContain(btn.style.borderRadius);
      expect(btn.style.color).toBe('rgb(255, 255, 255)');
      const svg = within(btn).getByTestId('reel-action-svg');
      expect(svg).toHaveAttribute('width', '30');
      expect(svg).toHaveAttribute('height', '30');
    });

    // Filled icons (Respect heart, Save bookmark, More dots) stay solid filled white with no stroke;
    // Stroke icons (Comment, Share) use strokeWidth 2.6
    [
      screen.getByRole('button', { name: 'Give respect' }),
      screen.getByRole('button', { name: 'Save' }),
      screen.getByRole('button', { name: 'More options' }),
    ].forEach((btn) => {
      const svg = within(btn).getByTestId('reel-action-svg');
      expect(svg).toHaveAttribute('fill', 'currentColor');
    });
    [
      screen.getByRole('button', { name: 'Comment' }),
      screen.getByRole('button', { name: 'Share' }),
    ].forEach((btn) => {
      const svg = within(btn).getByTestId('reel-action-svg');
      expect(svg).toHaveAttribute('fill', 'none');
      expect(svg.innerHTML).toMatch(/stroke-width="2\.6"/i);
    });
    const audioSvg = screen.getByTestId('reel-audio-svg');
    expect(audioSvg).toHaveAttribute('fill', 'currentColor');
    expect(screen.queryByTestId('reel-audio-sheen')).not.toBeInTheDocument();

    const circles = screen.getAllByTestId('reel-action-circle');
    expect(circles).toHaveLength(5);
    circles.forEach((circle) => {
      expect(circle).not.toHaveClass('reels-glass-disc');
      expect(circle).not.toHaveClass('reels-flat-circle');
      expect(circle.style.width).toBe('30px');
      expect(circle.style.height).toBe('30px');
      expect(['transparent', 'none transparent']).toContain(circle.style.background);
      expect(circle.style.backgroundColor).toBe('transparent');
      expect(circle.style.backgroundImage).toBe('none');
      expect(circle.style.boxShadow).toBe('none');
      expect(['0', '0px', '']).toContain(circle.style.borderRadius);
      expect(circle.style.backdropFilter || '').toBe('');
      expect(circle.style.color).toBe('rgb(255, 255, 255)');
      expect(circle.style.filter).toBe('drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))');
    });

    // Reels.css & RightActionBar.jsx declare NO disc backdrop, NO radial-gradient, NO inset shadow, NO backdrop-filter on rail
    const reelsCss = fs.readFileSync(path.resolve(__dirname, '../../pages/Reels.css'), 'utf8');
    expect(reelsCss).not.toContain('.reels-flat-circle');
    expect(reelsCss).not.toContain('.reels-glass-disc');
    expect(reelsCss).not.toContain('radial-gradient(');

    const railSource = fs.readFileSync(path.resolve(__dirname, './RightActionBar.jsx'), 'utf8');
    expect(railSource).not.toMatch(/radial-gradient|inset\s+0|backdropFilter|reels-glass-disc|reels-flat-circle/i);
    expect(railSource).not.toMatch(/#7F77DD|#9370DB|#7B68EE|#4ECDC4|#4940B0|#AFA9EC/i);

    // Pressed scale(0.94) on pointerDown without shadow change, restore on pointerUp
    const giveRespectBtn = screen.getByRole('button', { name: 'Give respect' });
    const firstCircle = circles[0];
    fireEvent.pointerDown(giveRespectBtn);
    expect(firstCircle.style.transform).toBe('scale(0.94)');
    expect(firstCircle.style.boxShadow).toBe('none');
    fireEvent.pointerUp(giveRespectBtn);
    expect(firstCircle.style.transform).toBe('scale(1)');

    // Audio button is a >= 48x48 control with no '+' extra badge
    const audioBtn = screen.getByRole('button', { name: 'Audio details' });
    expect(audioBtn).toBeInTheDocument();
    expect(parseInt(audioBtn.style.width, 10)).toBeGreaterThanOrEqual(48);
    expect(parseInt(audioBtn.style.height, 10)).toBeGreaterThanOrEqual(48);
    expect(bar.textContent).not.toContain('+');

    // Engaged Respect + Save states turn red; inactive/other icons stay white
    rerender(
      <RightActionBar
        post={samplePost}
        respected={true}
        saved={true}
        commentActive={true}
        shareActive={false}
        liveRespects={13}
        commentCount={3}
        shareCount={1}
        paused={false}
        onRespect={jest.fn()}
        onComment={jest.fn()}
        onShare={jest.fn()}
        onSave={jest.fn()}
        onMore={jest.fn()}
        onAudioClick={jest.fn()}
      />
    );
    const respectBtn = screen.getByRole('button', { name: 'Remove respect' });
    const respectSvg = within(respectBtn).getByTestId('reel-action-svg');
    expect(respectSvg).toHaveAttribute('fill', '#FF073A');
    const respectCircle = within(respectBtn).getByTestId('reel-action-circle');
    expect(respectCircle.style.color).toBe('rgb(255, 7, 58)');
    expect(['transparent', 'none transparent']).toContain(respectCircle.style.background);
    expect(respectCircle.style.filter).toContain('rgba(255, 7, 58, 0.55)');
    expect(respectCircle.style.boxShadow).toBe('none');
    expect(screen.getByText('13').style.color).toBe('rgb(255, 255, 255)');

    const savedBtn = screen.getByRole('button', { name: 'Remove from saved' });
    expect(within(savedBtn).getByTestId('reel-action-svg')).toHaveAttribute('fill', '#FF073A');
    expect(within(savedBtn).getByTestId('reel-action-circle').style.color).toBe('rgb(255, 7, 58)');
    expect(['transparent', 'none transparent']).toContain(within(savedBtn).getByTestId('reel-action-circle').style.background);

    // Comment and Share stay #FFFFFF even when panels are open; More and Audio stay #FFFFFF
    const commentBtn = screen.getByRole('button', { name: 'Comment' });
    expect(within(commentBtn).getByTestId('reel-action-svg')).toHaveAttribute('fill', 'none');
    expect(within(commentBtn).getByTestId('reel-action-circle').style.color).toBe('rgb(255, 255, 255)');

    const shareCircle = within(screen.getByRole('button', { name: 'Share' })).getByTestId('reel-action-circle');
    expect(shareCircle.style.color).toBe('rgb(255, 255, 255)');
    expect(shareCircle.style.backgroundColor).toBe('transparent');

    // Opening Share sheet and closing Comment keeps Comment, Share, More white (never #FF073A); rail has NO mute button
    rerender(
      <RightActionBar
        post={samplePost}
        respected={true}
        saved={true}
        commentActive={false}
        shareActive={true}
        liveRespects={13}
        commentCount={3}
        shareCount={1}
        paused={false}
        onRespect={jest.fn()}
        onComment={jest.fn()}
        onShare={jest.fn()}
        onSave={jest.fn()}
        onMore={jest.fn()}
        onAudioClick={jest.fn()}
      />
    );
    const closedCommentCircle = within(screen.getByRole('button', { name: 'Comment' })).getByTestId('reel-action-circle');
    expect(closedCommentCircle.style.color).toBe('rgb(255, 255, 255)');
    expect(closedCommentCircle.style.backgroundColor).toBe('transparent');
    expect(within(screen.getByRole('button', { name: 'Share' })).getByTestId('reel-action-svg')).toHaveAttribute('fill', 'none');
    expect(within(screen.getByRole('button', { name: 'Share' })).getByTestId('reel-action-circle').style.color).toBe('rgb(255, 255, 255)');
    expect(within(screen.getByRole('button', { name: 'More options' })).getByTestId('reel-action-circle').style.color).toBe('rgb(255, 255, 255)');

    // Rail strictly preserves Respect, Comment, Share, Save, More, Audio order with no Mute button
    expect(within(bar).queryByTestId('reel-mute-btn')).not.toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: /mute/i })).not.toBeInTheDocument();
    const allRailLabels = within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(allRailLabels).toEqual([
      'Remove respect',
      'Comment',
      'Share',
      'Remove from saved',
      'More options',
      'Audio details',
    ]);
  });

  test('BottomSection renders compact username + accent bar, scrim, and >=44px Follow toggle states', () => {
    const { rerender } = render(
      <BottomSection
        post={samplePost}
        following={false}
        user={{ id: 99 }}
        paused={false}
        expandedCaption={false}
        onToggleCaption={jest.fn()}
        onFollow={jest.fn()}
        onTagClick={jest.fn()}
        onAudioClick={jest.fn()}
        onCreatorClick={jest.fn()}
      />
    );

    const captionContainer = screen.getByTestId('reels-caption-container');
    expect(captionContainer.style.background).toBe('transparent');
    const captionP = screen.getByText(/Evening busking on the beach/i);
    expect(captionP.style.color).toBe('rgb(255, 255, 255)');
    const scrim = screen.getByTestId('reels-bottom-scrim');
    expect(scrim).toHaveClass('reels-bottom-scrim');
    const accent = screen.getByTestId('reels-username-accent');
    expect(accent.style.width).toBe('2px');
    expect(accent.style.height).toBe('60%');
    expect(accent.style.background).toBe('rgb(255, 7, 58)');

    const primaryName = screen.getByTestId('reels-username-primary');
    expect(primaryName).toHaveTextContent('Sara');
    expect(primaryName.style.fontSize).toBe('15px');
    expect(primaryName.style.fontWeight).toBe('600');
    expect(primaryName.style.color).toBe('rgb(255, 255, 255)');

    const handleLine = screen.getByTestId('reels-username-handle');
    expect(handleLine).toHaveTextContent('@sara_sounds');
    expect(handleLine.style.fontSize).toBe('13px');
    expect(handleLine.style.color).toBe('rgb(156, 163, 175)');

    const followBtn = screen.getByRole('button', { name: 'Follow creator' });
    expect(followBtn).toHaveAttribute('aria-pressed', 'false');
    expect(followBtn.style.minHeight).toBe('44px');
    const followPill = screen.getByTestId('reels-follow-pill');
    expect(followPill.style.height).toBe('30px');
    expect(followPill.style.background).toBe('rgb(255, 7, 58)');
    expect(followPill.style.color).toBe('rgb(255, 255, 255)');

    rerender(
      <BottomSection
        post={samplePost}
        following={true}
        user={{ id: 99 }}
        paused={false}
        expandedCaption={false}
        onToggleCaption={jest.fn()}
        onFollow={jest.fn()}
        onTagClick={jest.fn()}
        onAudioClick={jest.fn()}
        onCreatorClick={jest.fn()}
      />
    );
    const unfollowBtn = screen.getByRole('button', { name: 'Unfollow creator' });
    expect(unfollowBtn).toHaveAttribute('aria-pressed', 'true');
    const followingPill = screen.getByTestId('reels-follow-pill');
    expect(followingPill.style.background).toBe('rgba(28, 28, 34, 0.85)');
    expect(followingPill.style.color).toBe('rgb(156, 163, 175)');
  });

  test('VideoPlayer renders true-ratio object-fit contain sizing, dark #080808 letterbox independent of theme, and 9/16 placeholder only before metadata', () => {
    render(
      <SettingsContext.Provider value={{ preferences: { autoplayVideos: false, dataSaverMode: false } }}>
        <VideoPlayer
          post={{
            ...samplePost,
            videoUrl: 'https://cdn.example.com/reel.mp4',
          }}
          isActive={false}
          paused={true}
        />
      </SettingsContext.Provider>
    );

    const container = screen.getByTestId('reel-video-container');
    expect(container).toHaveClass('reels-video-container');
    expect(container.style.backgroundColor).toBe('rgb(8, 8, 8)');

    const placeholder = screen.getByTestId('reel-aspect-placeholder');
    expect(placeholder.style.width).toBe('100%');
    expect(placeholder.style.height).toBe('100%');
    expect(placeholder.style.aspectRatio).toBe('9 / 16');

    const video = screen.getByLabelText(/Evening busking on the beach/i);
    expect(video).toHaveClass('reels-video', 'w-full', 'h-full', 'object-contain', 'object-center');
    expect(video.style.width).toBe('100%');
    expect(video.style.height).toBe('100%');
    expect(video.style.backgroundColor).toBe('rgb(8, 8, 8)');
    expect(video.style.aspectRatio).toBe('9 / 16');
    expect(video.style.objectFit).toBe('contain');
    expect(video.style.objectPosition).toBe('center');

    fireEvent.loadedMetadata(video);
    expect(screen.queryByTestId('reel-aspect-placeholder')).not.toBeInTheDocument();
    expect(video.style.aspectRatio).toBe('');
  });

  test('Reels starts sound-first (no pill), hides top-right mute until video tap (auto-hiding after 3s and resetting on mute tap or slide change), and unlocks blocked autoplay on first interaction', async () => {
    const origFetch = global.fetch;
    const origPlay = HTMLMediaElement.prototype.play;
    const origPause = HTMLMediaElement.prototype.pause;
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    window.sessionStorage.clear();
    HTMLMediaElement.prototype.pause = jest.fn();
    HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
    let fetchBatch = 1;
    global.fetch = jest.fn().mockImplementation(async () => {
      const batch = fetchBatch;
      const baseId = batch * 100;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          posts: [
            {
              ...samplePost,
              id: baseId + 1,
              type: 'video',
              content_type: 'video',
              caption: `Batch ${batch} Evening busking on the beach #music`,
              videoUrl: `https://cdn.example.com/reel-${baseId + 1}.mp4`,
            },
            {
              ...samplePost,
              id: baseId + 2,
              type: 'video',
              content_type: 'video',
              caption: `Batch ${batch} Second sound check #music`,
              videoUrl: `https://cdn.example.com/reel-${baseId + 2}.mp4`,
            },
          ],
          pagination: { hasMore: false },
        }),
      };
    });

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );

      // 1) Sound-first default: starts unmuted, zero pill/prompt, mute button initially hidden (opacity: 0, pointerEvents: none)
      const video = await screen.findByLabelText(/Evening busking on the beach/i);
      expect(video.muted).toBe(false);
      expect(screen.queryByTestId('reels-sound-pill')).not.toBeInTheDocument();
      expect(screen.queryByText(/tap for sound/i)).not.toBeInTheDocument();

      const topBar = screen.getByTestId('reels-top-bar');
      const railBar = screen.getAllByTestId('reels-right-action-bar')[0];
      expect(within(railBar).queryByTestId('reel-mute-btn')).not.toBeInTheDocument();
      const muteBtn = within(topBar).getByTestId('reel-top-mute-btn');
      expect(muteBtn).toHaveAttribute('aria-label', 'Mute');
      expect(parseInt(muteBtn.style.minWidth, 10)).toBeGreaterThanOrEqual(44);
      expect(parseInt(muteBtn.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
      expect(['transparent', 'none transparent']).toContain(muteBtn.style.background);
      expect(muteBtn.style.color).toBe('rgb(255, 255, 255)');
      expect(muteBtn.style.opacity).toBe('0');
      expect(muteBtn.style.pointerEvents).toBe('none');
      const unmutedSvg = within(muteBtn).getByTestId('reel-mute-svg');
      expect(unmutedSvg).toHaveAttribute('data-state', 'unmuted');
      expect(unmutedSvg).toHaveAttribute('width', '24');
      expect(unmutedSvg).toHaveAttribute('height', '24');

      // 2) Tapping video reveals mute button (opacity: 1), toggles pause, resets 3s timer on mute tap, and auto-hides after 3s
      jest.useFakeTimers();
      try {
        HTMLMediaElement.prototype.pause.mockClear();
        fireEvent.click(screen.getByTestId('reels-viewport'));
        act(() => { jest.advanceTimersByTime(260); });
        expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
        expect(muteBtn.style.opacity).toBe('1');
        expect(muteBtn.style.pointerEvents).toBe('auto');

        // Advance 2000ms (still visible), tap mute -> toggles muted=true & resets 3s timer cleanly
        act(() => { jest.advanceTimersByTime(2000); });
        expect(muteBtn.style.opacity).toBe('1');

        fireEvent.click(muteBtn);
        expect(video.muted).toBe(true);
        expect(window.sessionStorage.getItem('drandee_sound_on')).toBe('0');
        expect(muteBtn).toHaveAttribute('aria-label', 'Unmute');
        expect(muteBtn.style.opacity).toBe('1');

        // 2500ms after mute tap -> still visible (because mute tap reset the 3s timer!)
        act(() => { jest.advanceTimersByTime(2500); });
        expect(muteBtn.style.opacity).toBe('1');

        // Remaining 600ms passes -> auto-hides after 3s of no interaction
        act(() => { jest.advanceTimersByTime(600); });
        expect(muteBtn.style.opacity).toBe('0');
        expect(muteBtn.style.pointerEvents).toBe('none');

        // Tap video again to reveal controls and unmute back to sound ON ('1'), then slide change hides controls
        fireEvent.click(screen.getByTestId('reels-viewport'));
        act(() => { jest.advanceTimersByTime(260); });
        expect(muteBtn.style.opacity).toBe('1');
        fireEvent.click(muteBtn);
        await act(async () => {
          await Promise.resolve();
        });
        expect(video.muted).toBe(false);
        expect(window.sessionStorage.getItem('drandee_sound_on')).toBe('1');

        fireEvent.keyDown(window, { key: 'ArrowDown' });
        await waitFor(() => {
          expect(screen.getByLabelText(/Second sound check/i)).toBeInTheDocument();
        });
        expect(screen.getByTestId('reel-top-mute-btn').style.opacity).toBe('0');
      } finally {
        jest.useRealTimers();
      }

      unmount();

      // 3) Blocked NotAllowedError path: no pill shown, falls back muted silently, unlocks on VERY FIRST pointerdown
      window.sessionStorage.clear();
      errSpy.mockClear();
      fetchBatch = 2;
      let blockNextUnmuted = true;
      HTMLMediaElement.prototype.play = jest.fn(function mockPlay() {
        if (!this.muted && blockNextUnmuted) {
          const err = new Error('Autoplay blocked');
          err.name = 'NotAllowedError';
          return Promise.reject(err);
        }
        return Promise.resolve();
      });

      const { unmount: unmountBlocked } = render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );

      const blockedVideo = await screen.findByLabelText(/Evening busking on the beach/i);
      await waitFor(() => {
        expect(blockedVideo.muted).toBe(true);
      });
      expect(screen.queryByTestId('reels-sound-pill')).not.toBeInTheDocument();
      expect(screen.queryByText(/tap for sound/i)).not.toBeInTheDocument();
      expect(errSpy).not.toHaveBeenCalled();

      // Very first pointerdown unlocks unmuted playback and persists '1' without console.error
      blockNextUnmuted = false;
      fireEvent.pointerDown(document.body);
      await waitFor(() => {
        expect(blockedVideo.muted).toBe(false);
      });
      expect(window.sessionStorage.getItem('drandee_sound_on')).toBe('1');

      // Manual mute keeps '0' and does not auto-unmute on subsequent slide or pointerdown
      fireEvent.click(screen.getByTestId('reel-top-mute-btn'));
      expect(blockedVideo.muted).toBe(true);
      expect(window.sessionStorage.getItem('drandee_sound_on')).toBe('0');
      fireEvent.pointerDown(document.body);
      expect(blockedVideo.muted).toBe(true);

      unmountBlocked();

      // 4) dataSaverMode enabled -> starts muted
      window.sessionStorage.clear();
      fetchBatch = 3;
      HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
      render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: true } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );
      const saverVideo = await screen.findByLabelText(/Evening busking on the beach/i);
      expect(saverVideo.muted).toBe(true);
      expect(screen.queryByTestId('reels-sound-pill')).not.toBeInTheDocument();
    } finally {
      window.sessionStorage.clear();
      global.fetch = origFetch;
      HTMLMediaElement.prototype.play = origPlay;
      HTMLMediaElement.prototype.pause = origPause;
      errSpy.mockRestore();
    }
  });

  test('all Reels bottom sheets stack cleanly above video (z:1) and bottom nav (z:40) without parent clipping', async () => {
    const fs = require('fs');
    const path = require('path');
    const origFetch = global.fetch;
    const origPlay = HTMLMediaElement.prototype.play;
    const origPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = jest.fn();
    HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        posts: [
          {
            ...samplePost,
            id: 501,
            type: 'video',
            content_type: 'video',
            videoUrl: 'https://cdn.example.com/reel-501.mp4',
          },
        ],
        pagination: { hasMore: false },
      }),
    });

    try {
      const reelsCss = fs.readFileSync(path.resolve(__dirname, '../../pages/Reels.css'), 'utf8');
      const extractZ = (sel) => {
        const re = new RegExp(`${sel}\\s*\\{[^}]*z-index:\\s*(\\d+)`, 'm');
        const m = reelsCss.match(re);
        return m ? Number(m[1]) : 0;
      };
      const videoCssZ = extractZ('\\.reels-video-container');
      const overlayCssZ = extractZ('\\.reels-overlay');
      const sheetCssZ = extractZ('\\.reels-sheet');
      const navCssZ = extractZ('\\.reels-nav');
      expect(videoCssZ).toBe(1);
      expect(overlayCssZ).toBeGreaterThan(navCssZ);
      expect(sheetCssZ).toBeGreaterThan(overlayCssZ);
      expect(reelsCss).toMatch(/\.reels-overlay\s*\{[^}]*position:\s*fixed/s);

      render(
        <MemoryRouter initialEntries={['/reels']}>
          <SettingsContext.Provider value={{ preferences: { autoplayVideos: true, dataSaverMode: false } }}>
            <UserContext.Provider value={{ user: { id: 1, following: [], savedPosts: [] }, posts: [] }}>
              <Reels />
            </UserContext.Provider>
          </SettingsContext.Provider>
        </MemoryRouter>
      );

      const videos = await screen.findAllByLabelText(/Evening busking on the beach/i);
      const video = videos[0];
      const videoWrap = screen.getAllByTestId('reel-video-container')[0];
      const videoZ = Number(videoWrap.style.zIndex || 0);
      expect(videoZ).toBe(1);
      expect(Number(video.style.zIndex || 0)).toBe(1);

      const activeBar = within(screen.getAllByTestId('reels-right-action-bar')[0]);

      // Verify CSS defines 50dvh default, min-height 320px, max-height 70dvh, 20px top radius, 36x4 handle
      expect(reelsCss).toMatch(/\.reels-sheet\s*\{[^}]*height:\s*50dvh/s);
      expect(reelsCss).toMatch(/\.reels-sheet\s*\{[^}]*min-height:\s*320px/s);
      expect(reelsCss).toMatch(/\.reels-sheet\s*\{[^}]*max-height:\s*70dvh/s);
      expect(reelsCss).toMatch(/\.reels-half-sheet\s*\{[^}]*height:\s*50dvh[^}]*min-height:\s*320px[^}]*max-height:\s*70dvh/s);
      expect(reelsCss).toMatch(/\.reels-handle\s*\{[^}]*width:\s*36px[^}]*height:\s*4px/s);

      // Comment sheet opens at 50dvh default with visible 36x4 drag handle, grows to 70dvh while typing, stays open on viewport tap
      fireEvent.click(activeBar.getByRole('button', { name: 'Comment' }));
      const cmtOverlay = screen.getByTestId('comment-modal-overlay');
      const cmtSheet = screen.getByTestId('comment-modal-sheet');
      const cmtHandle = screen.getByTestId('comment-modal-handle');
      expect(cmtOverlay).toHaveClass('fixed', 'z-[210]');
      expect(cmtSheet).toHaveClass('z-[220]', 'rounded-t-[20px]', 'h-[50dvh]', 'min-h-[320px]', 'max-h-[70dvh]');
      expect(cmtSheet.style.minHeight).toBe('320px');
      expect(cmtHandle).toBeInTheDocument();
      expect(cmtHandle.className).not.toMatch(/\bhidden\b/);
      await waitFor(() => expect(cmtHandle).toBeVisible());
      expect(cmtHandle.style.width).toBe('36px');
      expect(cmtHandle.style.height).toBe('4px');
      fireEvent.change(screen.getByLabelText('Add a comment'), { target: { value: 'Nice' } });
      expect(cmtSheet).toHaveClass('h-[70dvh]');
      fireEvent.click(screen.getByTestId('reels-viewport'));
      expect(screen.getByTestId('comment-modal-sheet')).toBeInTheDocument();
      fireEvent.click(cmtOverlay);

      // Share sheet
      fireEvent.click(activeBar.getByRole('button', { name: 'Share' }));
      const shareOverlay = screen.getByTestId('reels-share-overlay');
      expect(shareOverlay).toHaveClass('reels-overlay');
      expect(screen.getByTestId('reels-share-sheet')).toHaveClass('reels-sheet');
      expect(screen.getByTestId('reels-sheet-handle')).toBeVisible();
      fireEvent.click(shareOverlay);

      // Save sheet
      fireEvent.click(activeBar.getByRole('button', { name: 'Save' }));
      const saveOverlay = screen.getByTestId('reels-save-overlay');
      expect(saveOverlay).toHaveClass('reels-overlay');
      expect(screen.getByTestId('reels-save-sheet')).toHaveClass('reels-sheet');
      expect(screen.getByTestId('reels-sheet-handle')).toBeVisible();
      fireEvent.click(saveOverlay);

      // More sheet (PrivacyMenu)
      fireEvent.click(activeBar.getByRole('button', { name: 'More options' }));
      const moreOverlay = screen.getByTestId('reels-more-overlay');
      const moreSheet = screen.getByTestId('reels-more-sheet');
      const moreHandle = screen.getByTestId('reels-more-handle');
      expect(moreOverlay.style.position).toBe('fixed');
      expect(Number(moreOverlay.style.zIndex)).toBe(210);
      expect(Number(moreSheet.style.zIndex)).toBe(220);
      expect(Number(moreOverlay.style.zIndex)).toBeGreaterThan(videoZ);
      expect(moreSheet).toHaveClass('reels-half-sheet');
      expect(moreSheet.style.minHeight).toBe('320px');
      expect(moreHandle).toBeVisible();
      expect(moreHandle.style.width).toBe('36px');
      expect(moreHandle.style.height).toBe('4px');
      fireEvent.click(moreOverlay);

      // Viewers sheet
      fireEvent.click(screen.getByRole('button', { name: 'Post views' }));
      expect(screen.getByTestId('viewers-modal-overlay')).toHaveClass('fixed', 'z-[210]');
      expect(screen.getByTestId('viewers-modal-sheet')).toHaveClass('fixed', 'z-[220]');
    } finally {
      global.fetch = origFetch;
      HTMLMediaElement.prototype.play = origPlay;
      HTMLMediaElement.prototype.pause = origPause;
    }
  });

  test('PrivacyMenu renders flattened rows in order, real <a> download + cross-origin fallback, ownerId fallback for Block/Mute/Following, no Custom privacy, and flat brand Save button', async () => {
    const fs = require('fs');
    const path = require('path');

    // Verify Reels.css save confirm button has no violet gradient and uses approved flat colors
    const reelsCss = fs.readFileSync(path.resolve(__dirname, '../../pages/Reels.css'), 'utf8');
    const saveBlockMatch = reelsCss.match(/\.reels-save-confirm\s*\{[^}]+\}/m);
    expect(saveBlockMatch?.[0] || '').toContain('#FF073A');
    expect(saveBlockMatch?.[0] || '').not.toMatch(/linear-gradient|--primary-dark|#4940B0|#7F77DD/i);
    expect(reelsCss).toMatch(/\.reels-save-confirm:disabled\s*\{[^}]*#1C1C22/m);

    // 1) Flattened non-owner menu order + confirmBlock using user_id fallback when creatorId is absent
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, blocked: true }) });
    const onBlock = jest.fn();
    const onMute = jest.fn();
    const onViewProfile = jest.fn();
    const onDownload = jest.fn();
    const onClose = jest.fn();

    const postWithoutCreatorId = {
      id: 777,
      user_id: 888,
      creatorName: 'indie_maker',
      videoUrl: '/videos/clip.mp4',
      allowDownload: true,
    };

    try {
      const { rerender } = render(
        <PrivacyMenu
          post={postWithoutCreatorId}
          isMuted={false}
          isSaved={false}
          user={{ id: 1, following: [888] }}
          speed={1}
          onNotInterested={jest.fn()}
          onMute={onMute}
          onReport={jest.fn()}
          onBlock={onBlock}
          onDownload={onDownload}
          onSave={jest.fn()}
          onViewProfile={onViewProfile}
          onToggleSpeedControl={jest.fn()}
          onPrivacyUpdated={jest.fn()}
          onClose={onClose}
        />
      );

      const list = screen.getByTestId('reels-more-flat-list');
      const expectedRows = [
        ['more-row-speed', 'Playback speed'],
        ['more-row-not-interested', 'Not interested'],
        ['more-row-save', 'Save'],
        ['more-row-mute', 'Mute @indie_maker'],
        ['more-row-report', 'Report this video'],
        ['more-row-content', 'Hide this type of content'],
        ['more-row-block', 'Block @indie_maker'],
        ['more-row-about', 'About this reel'],
        ['more-row-profile', 'View creator profile'],
        ['more-row-download', 'Download'],
      ];
      const buttons = within(list).getAllByRole('button');
      expect(buttons.map((b) => b.getAttribute('data-testid'))).toEqual(expectedRows.map(([id]) => id));
      expectedRows.forEach(([, label], idx) => {
        expect(within(buttons[idx]).getByText(label)).toBeInTheDocument();
      });
      expect(screen.getByText(/Following/i)).toBeInTheDocument();

      // Same-origin download creates <a download="indie_maker-777.mp4">, clicks, removes, does NOT call window.open/onDownload
      const clickedDownloads = [];
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function mockClick() {
        clickedDownloads.push({ href: this.getAttribute('href'), download: this.getAttribute('download') });
      };
      try {
        fireEvent.click(screen.getByTestId('more-row-download'));
      } finally {
        HTMLAnchorElement.prototype.click = origClick;
      }
      expect(clickedDownloads).toHaveLength(1);
      expect(clickedDownloads[0].href).toMatch(/\/videos\/clip\.mp4$/);
      expect(clickedDownloads[0].download).toBe('indie_maker-777.mp4');
      expect(onDownload).not.toHaveBeenCalled();

      // Cross-origin download falls back cleanly
      rerender(
        <PrivacyMenu
          post={{ ...postWithoutCreatorId, videoUrl: 'https://cdn.example.com/clip.mp4' }}
          isMuted={false}
          isSaved={false}
          user={{ id: 1, following: [888] }}
          speed={1}
          onNotInterested={jest.fn()}
          onMute={onMute}
          onReport={jest.fn()}
          onBlock={onBlock}
          onDownload={onDownload}
          onSave={jest.fn()}
          onViewProfile={onViewProfile}
          onToggleSpeedControl={jest.fn()}
          onPrivacyUpdated={jest.fn()}
          onClose={onClose}
        />
      );
      fireEvent.click(screen.getByTestId('more-row-download'));
      expect(onDownload).toHaveBeenCalledWith('https://cdn.example.com/clip.mp4');

      // Block uses ownerId (888) via confirm view
      fireEvent.click(screen.getByTestId('more-row-block'));
      expect(screen.getByText('Block @indie_maker?')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('confirm-block-btn'));
      await screen.findByText('Creator blocked');
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/engagement\/block\/888$/),
        expect.objectContaining({ method: 'POST' })
      );
      expect(onBlock).toHaveBeenCalledWith(888);

      // Mute & View profile use resolved ownerId (888)
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      fireEvent.click(screen.getByTestId('more-row-mute'));
      expect(onMute).toHaveBeenCalledWith(888);
      fireEvent.click(screen.getByTestId('more-row-profile'));
      expect(onViewProfile).toHaveBeenCalledWith(888);

      // 2) Owner view includes Audience / Privacy without Custom option
      rerender(
        <PrivacyMenu
          post={{ ...postWithoutCreatorId, creatorId: undefined, user_id: 1, allowDownload: false }}
          isMuted={false}
          isSaved={true}
          user={{ id: 1 }}
          speed={1}
          onNotInterested={jest.fn()}
          onMute={onMute}
          onReport={jest.fn()}
          onBlock={onBlock}
          onDownload={onDownload}
          onSave={jest.fn()}
          onViewProfile={onViewProfile}
          onToggleSpeedControl={jest.fn()}
          onPrivacyUpdated={jest.fn()}
          onClose={onClose}
        />
      );
      expect(screen.getByTestId('more-row-privacy')).toBeInTheDocument();
      expect(screen.getByTestId('more-row-download-disabled')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('more-row-privacy'));
      expect(screen.getByText('Public')).toBeInTheDocument();
      expect(screen.getByText('Friends Only')).toBeInTheDocument();
      expect(screen.getByText('Private')).toBeInTheDocument();
      expect(screen.queryByText('Custom')).not.toBeInTheDocument();
    } finally {
      global.fetch = origFetch;
    }
  });
});
