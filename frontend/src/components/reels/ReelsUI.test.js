import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RightActionBar } from './RightActionBar';
import { BottomSection } from './BottomSection';
import { VideoPlayer } from './VideoPlayer';
import { SettingsContext } from '../../context/SettingsContext';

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
  test('RightActionBar renders only the built action buttons with 44px targets and zero audio-plus-icon overlay', () => {
    render(
      <RightActionBar
        post={samplePost}
        respected={false}
        saved={false}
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
    const actionButtons = screen.getAllByTestId('reel-action-btn');
    expect(actionButtons).toHaveLength(5);
    actionButtons.forEach((btn) => {
      expect(btn.style.minWidth).toBe('44px');
      expect(btn.style.minHeight).toBe('44px');
      expect(btn.style.borderWidth).toBe('');
      expect(btn.style.background).toBe('transparent');
    });

    // Audio button is a clean 44x44 control with no '+' extra badge
    const audioBtn = screen.getByRole('button', { name: 'Audio details' });
    expect(audioBtn).toBeInTheDocument();
    expect(bar.textContent).not.toContain('+');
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

  test('VideoPlayer renders full-screen cover video sizing classes, center positioning, and 9/16 placeholder before metadata', () => {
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
    expect(container).toHaveClass('reels-video-container', 'bg-[var(--bg-primary)]');

    const placeholder = screen.getByTestId('reel-aspect-placeholder');
    expect(placeholder.style.width).toBe('100%');
    expect(placeholder.style.height).toBe('100%');
    expect(placeholder.style.aspectRatio).toBe('9 / 16');

    const video = screen.getByLabelText(/Evening busking on the beach/i);
    expect(video).toHaveClass('reels-video', 'w-full', 'h-full', 'object-cover', 'object-center');
    expect(video.style.width).toBe('100%');
    expect(video.style.height).toBe('100%');
    expect(video.style.aspectRatio).toBe('9 / 16');
    expect(video.style.objectFit).toBe('cover');
    expect(video.style.objectPosition).toBe('center');

    fireEvent.loadedMetadata(video);
    expect(screen.queryByTestId('reel-aspect-placeholder')).not.toBeInTheDocument();
  });
});
