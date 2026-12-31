import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Explore from './Explore';
import CreatorsInfo from './CreatorsInfo';
import ForBrands from './ForBrands';
import Landing from './Landing';
import PostDetail from './PostDetail';
import HashtagPage from './HashtagPage';
import { safeJson } from '../utils/safeFetch';
import { buildCanonical, extractPostIdFromParam } from '../config/seo';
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

function readHeadCanonical() {
  // eslint-disable-next-line testing-library/no-node-access
  const links = Array.from(document.getElementsByTagName('link'));
  const canonical = links.find((el) => el.getAttribute('rel') === 'canonical');
  return canonical ? canonical.getAttribute('href') : null;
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

  test('Landing renders Discover cards (/explore, /creators, /for-brands), 6 trending tags, and footer discovery links without nofollow', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/search/trending')) {
        return {
          ok: true,
          json: async () => ({
            trending: [
              { q: 'tamil' },
              { q: 'filmmaking' },
              { q: 'music' },
              { q: 'design' },
              { q: 'storytelling' },
              { q: 'cinema' },
              { q: 'extra' },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Landing />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Discover' })).toBeInTheDocument();
    const allLandingLinks = screen.getAllByRole('link');
    for (const href of ['/explore', '/creators', '/for-brands', '/how-it-works', '/about', '/creator-guidelines', '/faq']) {
      const matching = allLandingLinks.filter((a) => a.getAttribute('href') === href);
      expect(matching.length).toBeGreaterThan(0);
      matching.forEach((a) => expect(a.getAttribute('rel') || '').not.toContain('nofollow'));
    }
    await waitFor(() => {
      const tagLinks = screen.getAllByRole('link').filter((a) => (a.getAttribute('href') || '').startsWith('/tag/'));
      expect(tagLinks.length).toBe(6);
    });
  });

  test('/tag/:tag renders real /explore link and at least 3 related tag links', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/summary')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            postCount: 4,
            totalViews: 100,
            totalRespects: 20,
            relatedTags: [{ tag: 'cinema' }],
            topCreators: [],
          }),
        };
      }
      return { ok: true, json: async () => ({ success: true, posts: [], pagination: { hasMore: false } }) };
    });

    render(
      <MemoryRouter initialEntries={['/tag/tamil']}>
        <Routes>
          <Route path="/tag/:tag" element={<HashtagPage />} />
        </Routes>
      </MemoryRouter>
    );

    const exploreLink = screen.getByRole('link', { name: 'Explore' });
    expect(exploreLink).toHaveAttribute('href', '/explore');
    await waitFor(() => {
      const relLinks = screen.getAllByRole('link').filter((a) => (a.getAttribute('href') || '').startsWith('/tag/'));
      expect(relLinks.length).toBeGreaterThanOrEqual(3);
    });
  });

  test('safeJson handles empty 204 bodies, HTML error pages, and non-JSON cleanly without throwing', async () => {
    expect(await safeJson({ text: async () => '' }, { ok: false })).toEqual({ ok: false });
    expect(await safeJson({ text: async () => '<html>502 Bad Gateway</html>' }, null)).toBeNull();
    expect(await safeJson({ text: async () => '{"success":true}' }, null)).toEqual({ success: true });
    expect(await safeJson(null, { fallback: 1 })).toEqual({ fallback: 1 });
  });

  test('buildCanonical preserves root trailing slash and strips trailing slash on all deep routes', () => {
    expect(buildCanonical('/')).toBe('https://drandee.in/');
    expect(buildCanonical('/tag/tamil/')).toBe('https://drandee.in/tag/tamil');
    expect(buildCanonical('/v/26/')).toBe('https://drandee.in/v/26');
    expect(buildCanonical('/u/alice/')).toBe('https://drandee.in/u/alice');
    expect(buildCanonical('//tag//tamil//')).toBe('https://drandee.in/tag/tamil');
  });

  test('/tag/drandee handles non-JSON / 401 responses gracefully with clean empty state and spaced topic list', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/summary')) {
        return { ok: false, status: 401, text: async () => '' };
      }
      return { ok: false, status: 404, text: async () => '<!DOCTYPE html><html></html>' };
    });

    render(
      <MemoryRouter initialEntries={['/tag/drandee']}>
        <Routes>
          <Route path="/tag/:tag" element={<HashtagPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No posts found for #drandee yet.')).toBeInTheDocument();
    });
    expect(errSpy).not.toHaveBeenCalled();

    const relatedList = screen.getByRole('list', { name: 'Related hashtags' });
    expect(relatedList.textContent).not.toMatch(/#[a-z]+#[a-z]+/i);
  });

  test('/tag/:tag renders empty state without throwing on 200 empty response', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/summary')) {
        return { ok: true, status: 200, text: async () => '' };
      }
      return { ok: true, status: 200, text: async () => '{"success":true,"posts":[],"pagination":{"hasMore":false}}' };
    });

    render(
      <MemoryRouter initialEntries={['/tag/drandeeviral']}>
        <Routes>
          <Route path="/tag/:tag" element={<HashtagPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No posts found for #drandeeviral yet.')).toBeInTheDocument();
    });
  });

  test('/post/:id-:slug and /v/:id-:slug resolve numeric id and preserve bare canonical', async () => {
    expect(extractPostIdFromParam('26')).toBe('26');
    expect(extractPostIdFromParam('26-my-first-video')).toBe('26');
    expect(extractPostIdFromParam('unknown-slug')).toBe('');

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/posts/808')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            post: {
              id: 808,
              caption: 'Slug Test Post',
              text_body: 'Body text',
              content_type: 'text',
              post_type: 'text',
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
      <MemoryRouter initialEntries={['/v/808-my-first-video']}>
        <UserContext.Provider value={{ user: null }}>
          <Routes>
            <Route path="/v/:id" element={<PostDetail />} />
          </Routes>
        </UserContext.Provider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Body text')).toBeInTheDocument();
    });
    expect(readHeadCanonical()).toBe('https://drandee.in/v/808');
  });
});
