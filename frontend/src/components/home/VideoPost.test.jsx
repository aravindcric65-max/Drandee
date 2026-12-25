import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { VideoPost, resolveVideoAspectRatio } from './VideoPost';
import { PhotoPost } from './PhotoPost';
import { CarouselPost } from './CarouselPost';
import { feedMediaRatio } from '../../utils/feedMediaRatio';
import { UserContext } from '../../context/UserContext';
import { SettingsContext } from '../../context/SettingsContext';

describe('VideoPost aspect-ratio rendering and controls', () => {
  const basePost = {
    id: 901,
    creator: {
      id: 77,
      displayName: 'Ananya Rao',
      username: 'ananya_art',
      avatar: null,
    },
    content: {
      videoUrl: 'https://cdn.example.com/clip.mp4',
      thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
    },
    caption: 'Creative test clip',
    tags: ['art'],
    stats: { respects: 10, comments: 2, shares: 1, views: 50 },
    userState: { hasRespected: false, isSaved: false },
    createdAt: '2026-12-24T10:00:00Z',
  };

  function renderVideo(postOverrides = {}) {
    return render(
      <MemoryRouter>
        <SettingsContext.Provider value={{ preferences: { autoplayVideos: false, dataSaverMode: false } }}>
          <UserContext.Provider value={{ user: { id: 1, following: [] } }}>
            <VideoPost
              post={{ ...basePost, ...postOverrides }}
              isActive={false}
              index={0}
              interactionProps={{}}
            />
          </UserContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>
    );
  }

  test('feedMediaRatio and resolveVideoAspectRatio clamp 0.5625 -> 0.8, 1.0 -> 1, 1.7778 -> 1.7778, 2.4 -> 1.91', () => {
    expect(feedMediaRatio(0.5625)).toBe(0.8);
    expect(feedMediaRatio(1.0)).toBe(1);
    expect(feedMediaRatio(1.7778)).toBe(1.7778);
    expect(feedMediaRatio(2.4)).toBe(1.91);

    expect(resolveVideoAspectRatio({ aspectRatio: '9:16' })).toEqual({ ratio: 0.8, isPortrait: true });
    expect(resolveVideoAspectRatio({ aspectRatio: '16:9' })).toEqual({ ratio: 1.7778, isPortrait: false });
    expect(resolveVideoAspectRatio({ aspectRatio: '1:1' })).toEqual({ ratio: 1, isPortrait: false });
    expect(resolveVideoAspectRatio({ aspectRatio: 2.4 })).toEqual({ ratio: 1.91, isPortrait: false });
    expect(resolveVideoAspectRatio({}, { width: 1920, height: 1080 })).toEqual({ ratio: 1.7778, isPortrait: false });
    expect(resolveVideoAspectRatio({}, null)).toEqual({ ratio: 0.8, isPortrait: true });
  });

  test.each([
    ['9:16', '0.8'],
    ['16:9', '1.7778'],
    ['1:1', '1'],
    ['2.4', '1.91'],
  ])('applies full-width clamped aspectRatio %s cleanly with object-cover', (aspectRatio, expectedStyleRatio) => {
    renderVideo({ id: 950, aspectRatio });
    const container = screen.getByTestId('video-container-950');
    expect(container).toHaveClass('w-full');
    expect(container.style.aspectRatio).toBe(expectedStyleRatio);
    expect(container.style.maxWidth).toBe('');

    const video = screen.getByLabelText('Creative test clip');
    expect(video).toHaveClass('object-cover', 'object-center');
    expect(screen.getByRole('button', { name: /Play video/i })).toHaveClass('w-11', 'h-11');
    expect(screen.getByRole('button', { name: /Unmute video/i })).toHaveClass('w-11', 'h-11');
  });

  test('PhotoPost and CarouselPost apply full-width clamped aspectRatio with object-cover and center position', () => {
    render(
      <MemoryRouter>
        <UserContext.Provider value={{ user: { id: 1, following: [] } }}>
          <PhotoPost
            post={{
              ...basePost,
              id: 960,
              aspectRatio: '9:16',
              content: { imageUrl: 'https://cdn.example.com/photo.jpg', caption: 'Photo cover' },
            }}
            index={0}
            interactionProps={{}}
          />
          <CarouselPost
            post={{
              ...basePost,
              id: 961,
              aspectRatio: '2.4',
              content: {
                images: ['https://cdn.example.com/s1.jpg', 'https://cdn.example.com/s2.jpg'],
                caption: 'Carousel cover',
              },
            }}
            index={1}
            interactionProps={{}}
          />
        </UserContext.Provider>
      </MemoryRouter>
    );

    const photoWrap = screen.getByTestId('photo-container-960');
    expect(photoWrap).toHaveClass('w-full');
    expect(photoWrap.style.aspectRatio).toBe('0.8');
    expect(photoWrap.style.maxWidth).toBe('');
    expect(screen.getByAltText('Photo cover')).toHaveClass('object-cover', 'object-center');

    const carouselWrap = screen.getByTestId('carousel-container-961');
    expect(carouselWrap).toHaveClass('w-full');
    expect(carouselWrap.style.aspectRatio).toBe('1.91');
    expect(carouselWrap.style.maxWidth).toBe('');
    expect(screen.getByAltText('Post image 1')).toHaveClass('object-cover', 'object-center');
  });

  test('updates container aspect ratio from loadedmetadata videoWidth/videoHeight', () => {
    renderVideo({ id: 951 });
    const container = screen.getByTestId('video-container-951');
    expect(container.style.aspectRatio).toBe('0.8');

    const video = screen.getByLabelText('Creative test clip');
    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1280 });
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 720 });
    Object.defineProperty(video, 'duration', { configurable: true, value: 12 });
    fireEvent.loadedMetadata(video);

    expect(container.style.aspectRatio).toBe('1.7778');
  });

  test('renders loading placeholder and sized error tile inside stable aspect-ratio container', () => {
    renderVideo({
      id: 952,
      content: { videoUrl: 'https://cdn.example.com/no-thumb.mp4' },
      imageUrl: null,
      thumbnailUrl: null,
      thumbnail: null,
    });
    const container = screen.getByTestId('video-container-952');
    expect(container.style.aspectRatio).toBe('0.8');
    expect(screen.getByLabelText('Loading video')).toHaveClass('absolute', 'inset-0');

    const video = screen.getByLabelText('Creative test clip');
    expect(video).toHaveAttribute('preload', 'metadata');
    fireEvent.error(video);

    const tile = screen.getByTestId('media-unavailable-tile');
    expect(tile).toHaveClass('absolute', 'inset-0');
    expect(screen.getByText('Media not available')).toBeInTheDocument();
  });

  test('renders sized media-unavailable tile when videoUrl is missing', () => {
    renderVideo({
      id: 953,
      aspectRatio: '16:9',
      content: { thumbnailUrl: 'https://cdn.example.com/thumb.jpg' },
      videoUrl: null,
    });
    const container = screen.getByTestId('video-container-953');
    expect(container.style.aspectRatio).toBe('1.7778');
    const tile = screen.getByTestId('media-unavailable-tile');
    expect(tile).toHaveClass('absolute', 'inset-0');
    expect(screen.getByText('Media not available')).toBeInTheDocument();
  });
});
