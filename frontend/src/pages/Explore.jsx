import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Film, Hash, Play, Search, Sparkles } from 'lucide-react';
import PublicPageShell from '../components/public/PublicPageShell';
import { MediaThumb } from '../components/common/MediaThumb';
import { getPostThumbSources } from '../utils/media';
import { openPostFromGrid } from '../utils/postNavigation';
import { normalizePost } from '../utils/normalizePost';
import { applySeoHead } from '../utils/seoHead';
import { safeJson } from '../utils/safeFetch';
import { SITE_URL } from '../config/seo';

export default function Explore() {
  const navigate = useNavigate();
  const [reels, setReels] = useState([]);
  const [theatre, setTheatre] = useState([]);
  const [tags, setTags] = useState([]);

  useEffect(() => {
    const baseUrl = (SITE_URL || 'https://drandee.in').replace(/\/+$/, '');
    applySeoHead({
      title: 'Explore Drandee — Trending Reels, Theatre Videos & Tags',
      description:
        'Explore trending vertical Reels, widescreen Theatre films, active hashtags, and emerging creators ranked by community Respects on Drandee.',
      canonicalPath: '/explore',
      type: 'website',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Explore Drandee',
          description: 'Trending Reels, Theatre videos, and topics on Drandee.',
          url: `${baseUrl}/explore`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'Drandee',
          url: `${baseUrl}/`,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${baseUrl}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      ],
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/feed/reels?limit=6').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null),
      fetch('/api/feed/theatre?limit=4').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null),
      fetch('/api/search/trending').then((r) => (r.ok ? safeJson(r, null) : null)).catch(() => null),
    ]).then(([rData, tData, trData]) => {
      if (cancelled) return;
      const rItems = (rData?.posts || rData?.data?.items || []).map((x) => normalizePost(x) || x).filter(Boolean);
      const tItems = (tData?.posts || tData?.data?.items || []).map((x) => normalizePost(x) || x).filter(Boolean);
      setReels(rItems);
      setTheatre(tItems);
      setTags(Array.isArray(trData?.trending) ? trData.trending.slice(0, 10) : []);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PublicPageShell
      breadcrumbs={[{ label: 'Explore', path: '/explore' }]}
      noscriptH1="Explore Drandee"
      noscriptSummary="Discover trending Reels, Theatre videos, and hashtags ranked by community Respects on Drandee."
    >
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="m-0 text-3xl font-bold text-[var(--text-primary)]" style={{ fontFamily: "Georgia,'Times New Roman',serif" }}>
              Explore Drandee
            </h1>
            <p className="mt-2 text-[15px] text-[var(--text-secondary)]">
              Trending Reels, widescreen Theatre picks, and multilingual topics earned through genuine Respects.
            </p>
          </div>
          <Link
            to="/search"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-4 text-[14px] font-semibold text-[var(--text-primary)] no-underline hover:border-[var(--text-muted)]"
          >
            <Search size={16} aria-hidden="true" />
            <span>Search Drandee</span>
          </Link>
        </div>

        <section aria-labelledby="explore-tags-heading">
          <h2 id="explore-tags-heading" className="mb-3 flex items-center gap-2 text-[14px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Hash size={15} aria-hidden="true" />
            <span>Trending Topics</span>
          </h2>
          <ul className="flex flex-wrap gap-2 list-none m-0 p-0">
            {(tags.length > 0 ? tags : [{ q: 'தமிழ்' }, { q: 'music' }, { q: 'filmmaking' }, { q: 'design' }]).map((item) => {
              const name = String(item.q || '').replace(/^#+/, '').trim();
              if (!name) return null;
              return (
                <li key={name}>
                  <Link
                    to={`/tag/${encodeURIComponent(name)}`}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--border)] bg-[var(--bg-secondary)] px-4 text-[14px] font-medium text-[var(--text-primary)] no-underline hover:border-[#FF073A]"
                  >
                    #{name}
                  </Link>{' '}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="explore-reels-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="explore-reels-heading" className="flex items-center gap-2 text-[18px] font-bold text-[var(--text-primary)]">
              <Sparkles size={17} style={{ color: '#FF073A' }} aria-hidden="true" />
              <span>Trending Reels</span>
            </h2>
            <Link to="/search?q=type%3Areel&tab=reels" className="text-[13px] font-semibold text-[#FF073A] no-underline">
              Browse Reels
            </Link>
          </div>
          {reels.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[14px] text-[var(--text-secondary)]">
              Vertical Reels are crafted by independent creators and discovered by Respects.{' '}
              <Link to="/creators" className="font-semibold text-[#FF073A]">Learn how creators grow</Link>.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {reels.map((item) => {
                const thumbs = getPostThumbSources(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openPostFromGrid(item, { navigate, queue: reels, fromPath: '/explore' })}
                    className="relative aspect-[9/16] overflow-hidden rounded-xl border border-[var(--border)] bg-[#121215] p-0 text-left"
                  >
                    <MediaThumb
                      src={thumbs.src}
                      fallbackSrc={thumbs.fallbackSrc}
                      videoSrc={thumbs.videoSrc}
                      kind="video"
                      alt={item.caption || 'Reel'}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white">
                      <Play size={12} fill="currentColor" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="explore-theatre-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="explore-theatre-heading" className="flex items-center gap-2 text-[18px] font-bold text-[var(--text-primary)]">
              <Film size={17} aria-hidden="true" />
              <span>Theatre Picks</span>
            </h2>
            <Link to="/search?q=type%3Atheatre&tab=theatre" className="text-[13px] font-semibold text-[#FF073A] no-underline">
              Browse Theatre
            </Link>
          </div>
          {theatre.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[14px] text-[var(--text-secondary)]">
              Widescreen 16:9 documentaries, tutorials, and long-form creator stories live in Drandee Theatre.{' '}
              <Link to="/for-brands" className="font-semibold text-[#FF073A]">See how brands partner with creators</Link>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {theatre.map((item) => {
                const thumbs = getPostThumbSources(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openPostFromGrid(item, { navigate, queue: theatre, fromPath: '/explore' })}
                    className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] text-left"
                  >
                    <div className="relative aspect-video w-full bg-[#121215]">
                      <MediaThumb
                        src={thumbs.src}
                        fallbackSrc={thumbs.fallbackSrc}
                        videoSrc={thumbs.videoSrc}
                        kind="video"
                        alt={item.caption || 'Theatre video'}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="p-3 text-[14px] font-semibold text-[var(--text-primary)]">
                      {item.caption || 'Theatre Video'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </PublicPageShell>
  );
}
