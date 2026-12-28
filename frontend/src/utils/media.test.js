import React from 'react';
import { render, screen } from '@testing-library/react';
import { getPostThumbSources } from './media';
import { MediaThumb } from '../components/common/MediaThumb';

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
