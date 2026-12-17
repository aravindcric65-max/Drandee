import React from 'react';
import { render, screen } from '@testing-library/react';
import { BottomSection } from './BottomSection';
import { normalizePost } from '../../utils/normalizePost';

describe('Reels BottomSection & normalizePost creator username and avatar mapping', () => {
  test('renders creator username and avatar from nested creator fields even when flat fields are absent', () => {
    const normalized = normalizePost({
      id: 91,
      type: 'video',
      videoUrl: 'https://ik.imagekit.io/drandee/clip.mp4',
      creator: {
        id: 14,
        username: 'arjun_cuts',
        displayName: 'Arjun',
        avatarUrl: 'https://ik.imagekit.io/drandee/arjun.jpg',
      },
      caption: 'Lighting test',
    });

    render(
      <BottomSection
        post={normalized}
        following={false}
        saved={false}
        user={{ id: 99, respects: 0 }}
        posts={[]}
        paused={false}
        expandedCaption={false}
        onToggleCaption={jest.fn()}
        onFollow={jest.fn()}
        onTagClick={jest.fn()}
        onAudioClick={jest.fn()}
        onCreatorClick={jest.fn()}
      />
    );

    expect(screen.getByText('@arjun_cuts')).toBeInTheDocument();
    const img = screen.getByRole('img', { name: 'Arjun avatar' });
    expect(img.getAttribute('src')).toContain('arjun.jpg');
  });

  test('renders clean initial-letter fallback avatar when avatar URL is missing', () => {
    const normalized = normalizePost({
      id: 92,
      user_id: 15,
      type: 'video',
      videoUrl: 'https://ik.imagekit.io/drandee/clip2.mp4',
      creator_username: 'meera_beats',
      creator_display_name: 'Meera',
      caption: 'Sound check',
    });

    render(
      <BottomSection
        post={normalized}
        following={false}
        saved={false}
        user={{ id: 99, respects: 0 }}
        posts={[]}
        paused={false}
        expandedCaption={false}
        onToggleCaption={jest.fn()}
        onFollow={jest.fn()}
        onTagClick={jest.fn()}
        onAudioClick={jest.fn()}
        onCreatorClick={jest.fn()}
      />
    );

    expect(screen.getByText('@meera_beats')).toBeInTheDocument();
    const fallback = screen.getByRole('img', { name: 'Meera avatar' });
    expect(fallback).toHaveTextContent('M');
  });
});
