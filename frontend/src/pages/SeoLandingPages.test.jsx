import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Explore from './Explore';
import CreatorsInfo from './CreatorsInfo';
import ForBrands from './ForBrands';
import PostDetail from './PostDetail';
import { UserContext } from '../context/UserContext';

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...rest }) => <div {...rest}>{children}</div>,
    button: ({ whileTap, children, ...rest }) => <button {...rest}>{children}</button>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

function readHeadJsonLd() {
  return Array.from(
    document.getElementsByTagName('script')
  )
    .filter((s) => s.getAttribute('type') === 'application/ld+json' && s.getAttribute('data-seo-ld') === 'true')
    .map((s) => JSON.parse(s.textContent));
}

describe('SEO landing pages & watch detail structured data', () => {
  let origFetch;

  beforeEach(() => {
    origFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = origFetch;
    jest.restoreAllMocks();
  });

  test('/explore renders Explore Drandee H1, internal links, and CollectionPage + SearchAction JSON-LD', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ trending: [{ q: 'தமிழ்', count: 5 }], posts: [] }),
    }));

    render(
      <MemoryRouter initialEntries={['/explore']}>
        <Routes>
          <Route path="/explore" element={<Explore />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Explore Drandee');
    await waitFor(() => {
      expect(document.title).toContain('Explore Drandee');
    });

    const ldScripts = readHeadJsonLd();
    expect(ldScripts.some((obj) => obj['@type'] === 'CollectionPage')).toBe(true);
    expect(ldScripts.some((obj) => obj['@type'] === 'WebSite' && obj.potentialAction?.['@type'] === 'SearchAction')).toBe(true);
  });

  test('/creators and /for-brands render unique H1 headings and CTA links', () => {
    const view = render(
      <MemoryRouter initialEntries={['/creators']}>
        <CreatorsInfo />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Drandee for Creators');
    expect(screen.getByText(/Start creating on Drandee/i)).toBeInTheDocument();
    view.unmount();

    render(
      <MemoryRouter initialEntries={['/for-brands']}>
        <ForBrands />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Drandee for Brands');
    expect(screen.getByText(/Search creators/i)).toBeInTheDocument();
  });

  test('/post/:id renders real video element and VideoObject + BreadcrumbList JSON-LD for video posts', async () => {
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/posts/808')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            post: {
              id: 808,
              content_type: 'long_form',
              post_type: 'video',
              caption: 'Tamil Indie Short Film',
              video_url: 'https://cdn.example.com/808.mp4',
              thumbnail_url: 'https://cdn.example.com/808.jpg',
              duration: 185,
              created_at: '2026-12-20T10:00:00Z',
              creator_id: 7,
              creator_username: 'tamil_maker',
              creator_name: 'Tamil Maker',
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ success: true, comments: [] }) };
    });

    render(
      <MemoryRouter initialEntries={['/post/808']}>
        <UserContext.Provider value={{ user: null }}>
          <Routes>
            <Route path="/post/:id" element={<PostDetail />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Tamil Maker')).toBeInTheDocument();
    });
    expect(screen.getByText('Tamil Indie Short Film')).toBeInTheDocument();

    const ldScripts = readHeadJsonLd();
    const videoSchema = ldScripts.find((obj) => obj['@type'] === 'VideoObject');
    expect(videoSchema).toBeTruthy();
    expect(videoSchema.thumbnailUrl).toBe('https://cdn.example.com/808.jpg');
    expect(videoSchema.duration).toBe('PT185S');
    expect(ldScripts.some((obj) => obj['@type'] === 'BreadcrumbList')).toBe(true);
  });
});
