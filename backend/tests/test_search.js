'use strict';

const assert = require('assert');
const Module = require('module');
const path = require('path');
const express = require('express');
const request = require('supertest');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadSearchRouterWithAuth(userIdRef) {
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const searchPath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'search.js'));
  const prevAuth = require.cache[authPath];

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    if (userIdRef.current == null) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    req.auth = { userId: userIdRef.current, role: 'user', accountStatus: 'ACTIVE' };
    req.user = { id: userIdRef.current };
    return next();
  };

  require.cache[authPath] = fakeAuth;
  delete require.cache[searchPath];
  const searchRouterFactory = require(searchPath);
  if (prevAuth) require.cache[authPath] = prevAuth;
  else delete require.cache[authPath];

  return searchRouterFactory;
}

function createStatefulTestApp(seed = {}) {
  const userIdRef = { current: seed.viewerId ?? null };
  const users = (seed.users || []).map((u) => ({ ...u }));
  const posts = (seed.posts || []).map((p) => ({ ...p }));
  const blocks = seed.blocks || []; // [{ blocker_id, blocked_id }]
  const follows = seed.follows || []; // [{ follower_id, following_id }]
  const recent = []; // [{ id, user_id, q, normalized_q, updated_at }]
  const savedSearches = []; // [{ id, user_id, label, query, created_at }]
  const searchLog = seed.searchLog || [];
  const capturedSql = [];
  let recentSeq = 1;
  let savedSeq = 1;

  const isVisibleToViewer = (p, viewerId) => {
    if (p.is_deleted) return false;
    if (['removed', 'rejected', 'blocked'].includes(String(p.moderation_status || 'approved'))) return false;
    if (p.status && p.status !== 'ready') return false;
    if (p.scheduled_at && new Date(p.scheduled_at).getTime() > Date.now()) return false;
    if (p.media_deleted) return false;
    const ownerId = p.creator_id ?? p.user_id;
    const owner = users.find((u) => u.id === ownerId);
    if (owner && owner.account_status && owner.account_status !== 'ACTIVE') return false;
    if (viewerId != null) {
      const blocked = blocks.some(
        (b) =>
          (b.blocker_id === viewerId && b.blocked_id === ownerId) ||
          (b.blocker_id === ownerId && b.blocked_id === viewerId)
      );
      if (blocked) return false;
    }
    const isFollow = viewerId != null && follows.some((f) => f.follower_id === viewerId && f.following_id === ownerId);
    if (p.is_private || p.visibility === 'private' || owner?.is_protected) {
      return viewerId != null && (ownerId === viewerId || isFollow);
    }
    return true;
  };

  const pool = {
    capturedSql,
    recent,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      capturedSql.push({ sql: s, params });

      // saved_searches handlers
      if (s.includes('FROM saved_searches WHERE user_id = $1') && s.includes('COUNT(*)')) {
        const uid = params[0];
        return { rows: [{ cnt: savedSearches.filter((x) => x.user_id === uid).length }] };
      }
      if (s.includes('FROM saved_searches WHERE user_id = $1')) {
        const uid = params[0];
        return {
          rows: savedSearches
            .filter((x) => x.user_id === uid)
            .sort((a, b) => b.created_at - a.created_at || b.id - a.id)
            .slice(0, 25),
        };
      }
      if (s.includes('INSERT INTO saved_searches')) {
        const [uid, label, queryJson] = params;
        const row = {
          id: savedSeq++,
          user_id: uid,
          label,
          query: typeof queryJson === 'string' ? JSON.parse(queryJson) : queryJson,
          created_at: new Date(Date.now() + savedSeq * 10),
        };
        savedSearches.push(row);
        return { rows: [row] };
      }
      if (s.includes('UPDATE saved_searches SET label = $1')) {
        const [label, sid, uid] = params;
        const found = savedSearches.find((x) => x.id === sid && x.user_id === uid);
        if (!found) return { rows: [] };
        found.label = label;
        return { rows: [found] };
      }
      if (s.includes('DELETE FROM saved_searches WHERE id = $1 AND user_id = $2')) {
        const [sid, uid] = params;
        const idx = savedSearches.findIndex((x) => x.id === sid && x.user_id === uid);
        if (idx < 0) return { rows: [] };
        const [removed] = savedSearches.splice(idx, 1);
        return { rows: [{ id: removed.id }] };
      }

      // from: author lookup
      if (s.includes('FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1')) {
        const target = String(params[0] || '').toLowerCase();
        const found = users.find((u) => String(u.username || '').toLowerCase() === target);
        return { rows: found ? [found] : [] };
      }

      // user_recent_searches handlers
      if (s.includes('INSERT INTO user_recent_searches')) {
        const [uid, q, normQ] = params;
        const idx = recent.findIndex((r) => r.user_id === uid && r.normalized_q === normQ);
        if (idx >= 0) {
          recent[idx].q = q;
          recent[idx].updated_at = new Date(Date.now() + recentSeq * 10);
        } else {
          recent.push({ id: recentSeq++, user_id: uid, q, normalized_q: normQ, updated_at: new Date(Date.now() + recentSeq * 10) });
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.includes('DELETE FROM user_recent_searches WHERE user_id = $1 AND id NOT IN')) {
        const uid = params[0];
        const mine = recent.filter((r) => r.user_id === uid).sort((a, b) => b.updated_at - a.updated_at || b.id - a.id);
        const keepIds = new Set(mine.slice(0, 10).map((r) => r.id));
        for (let i = recent.length - 1; i >= 0; i -= 1) {
          if (recent[i].user_id === uid && !keepIds.has(recent[i].id)) recent.splice(i, 1);
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.includes('DELETE FROM user_recent_searches WHERE user_id = $1 AND normalized_q = $2')) {
        const [uid, normQ] = params;
        for (let i = recent.length - 1; i >= 0; i -= 1) {
          if (recent[i].user_id === uid && recent[i].normalized_q === normQ) recent.splice(i, 1);
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.includes('DELETE FROM user_recent_searches WHERE user_id = $1')) {
        const uid = params[0];
        for (let i = recent.length - 1; i >= 0; i -= 1) {
          if (recent[i].user_id === uid) recent.splice(i, 1);
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.includes('FROM user_recent_searches') && s.includes('normalized_q LIKE')) {
        const [uid, pat] = params;
        const needle = String(pat || '').replace(/%/g, '');
        return {
          rows: recent
            .filter((r) => r.user_id === uid && r.normalized_q.includes(needle))
            .map((r) => ({ q: r.q })),
        };
      }
      if (s.includes('FROM user_recent_searches')) {
        const uid = params[0];
        return {
          rows: recent
            .filter((r) => r.user_id === uid)
            .sort((a, b) => b.updated_at - a.updated_at || b.id - a.id)
            .slice(0, 10),
        };
      }

      if (s.includes('INSERT INTO search_log')) {
        searchLog.push({ user_id: params[0], q: params[1], normalized_q: params[2], created_at: new Date() });
        return { rowCount: 1, rows: [] };
      }

      if (s.includes('FROM search_log') && s.includes("INTERVAL '7 days'")) {
        const map = new Map();
        for (const entry of searchLog) {
          const prev = map.get(entry.normalized_q) || { q: entry.q, normalized_q: entry.normalized_q, count: 0 };
          prev.count += 1;
          map.set(entry.normalized_q, prev);
        }
        return { rows: Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10) };
      }

      if (s.includes('FROM search_log') && s.includes('normalized_q LIKE')) {
        const normQ = String(params[0] || '');
        const rows = searchLog
          .filter((l) => l.normalized_q.includes(normQ))
          .map((l) => ({ term: l.q, cnt: 1 }));
        return { rows };
      }

      if (s.includes('FROM user_blocks WHERE blocker_id')) {
        const uid = params[0];
        return {
          rows: blocks
            .filter((b) => b.blocker_id === uid || b.blocked_id === uid)
            .map((b) => ({ uid: b.blocker_id === uid ? b.blocked_id : b.blocker_id })),
        };
      }

      // Suggest people query
      if (s.includes('FROM users u') && s.includes('AS is_prefix')) {
        const normQ = String(params[0] || '');
        const bigramDice = (a, b) => {
          if (a.length < 2 || b.length < 2) return 0;
          const grams = (str) => {
            const set = new Set();
            for (let i = 0; i < str.length - 1; i += 1) set.add(str.slice(i, i + 2));
            return set;
          };
          const ga = grams(a);
          const gb = grams(b);
          let overlap = 0;
          for (const g of ga) if (gb.has(g)) overlap += 1;
          return (2 * overlap) / (ga.size + gb.size);
        };
        const matched = users
          .filter((u) => !u.is_protected && (u.account_status || 'ACTIVE') === 'ACTIVE')
          .filter((u) => {
            const un = String(u.username || '').toLowerCase();
            const nm = String(u.name || '').toLowerCase();
            return (
              un.startsWith(normQ) ||
              nm.startsWith(normQ) ||
              bigramDice(un, normQ) >= 0.3 ||
              bigramDice(nm, normQ) >= 0.3
            );
          })
          .map((u) => {
            const un = String(u.username || '').toLowerCase();
            const nm = String(u.name || '').toLowerCase();
            const sim = un === normQ ? 1 : Math.max(bigramDice(un, normQ), bigramDice(nm, normQ), 0.7);
            return {
              id: u.id,
              username: u.username,
              name: u.name,
              profile_pic: u.profile_pic || null,
              is_verified: Boolean(u.is_verified),
              is_prefix: un.startsWith(normQ),
              sim,
            };
          });
        return { rows: matched.slice(0, 6) };
      }

      // Suggest / Search tags query
      if (s.includes('CROSS JOIN LATERAL unnest(p.tags)')) {
        const needle = String(params[0] || '').toLowerCase();
        const vid = params[1] ?? null;
        const isPrefixOnly = s.includes("LIKE '%' || $1 || '%'") ? false : true;
        const counts = new Map();
        for (const p of posts) {
          if (!isVisibleToViewer(p, vid)) continue;
          for (const rawT of p.tags || []) {
            const t = String(rawT || '').replace(/^#+/, '');
            const lowT = t.toLowerCase();
            if (isPrefixOnly ? lowT.startsWith(needle) : lowT.includes(needle)) {
              counts.set(t, (counts.get(t) || 0) + 1);
            }
          }
        }
        return {
          rows: Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
        };
      }

      // Did-you-mean query
      if (s.includes('AS candidates') || s.includes(') candidates')) {
        return { rows: seed.didYouMeanRow ? [seed.didYouMeanRow] : [] };
      }

      // Search posts CTE
      if (s.includes('WITH ranked_posts AS')) {
        const [q, viewerId, normQ, limitVal] = params;
        const lowQ = String(normQ || '').toLowerCase();
        const tokens = lowQ.replace(/"/g, '').split(/\s+/).filter(Boolean);
        let filtered = posts.filter((p) => {
          if (!isVisibleToViewer(p, viewerId)) return false;
          if (tokens.length === 0) return true;
          const haystack = `${p.caption || ''} ${p.text_body || ''} ${(p.tags || []).join(' ')} ${p.category || ''}`.toLowerCase();
          return tokens.some((tok) => haystack.includes(tok));
        });

        // Simulate operator clauses sequentially from params[4..] matching SQL construction order
        let pIdx = 4;
        if (s.includes('AND COALESCE(p.creator_id, p.user_id) = $')) {
          const aid = params[pIdx++];
          filtered = filtered.filter((p) => (p.creator_id ?? p.user_id) === aid);
        }
        const tagClauseCount = (s.match(/opt WHERE lower\(TRIM\(LEADING '#' FROM opt\)\) = \$/g) || []).length;
        for (let ti = 0; ti < tagClauseCount; ti += 1) {
          const tNeedle = String(params[pIdx++] || '').toLowerCase();
          filtered = filtered.filter((p) =>
            (p.tags || []).some((rt) => String(rt).replace(/^#+/, '').toLowerCase() === tNeedle)
          );
        }
        if (s.includes('AND p.created_at <= $')) {
          const bCutoff = new Date(params[pIdx++]).getTime();
          filtered = filtered.filter((p) => new Date(p.created_at).getTime() <= bCutoff);
        }
        if (s.includes('AND p.created_at >= $')) {
          const aCutoff = new Date(params[pIdx++]).getTime();
          filtered = filtered.filter((p) => new Date(p.created_at).getTime() >= aCutoff);
        }
        if (s.includes('>= $') && s.includes("IN ('reel', 'long_form', 'video')")) {
          const minS = Number(params[pIdx++]);
          filtered = filtered.filter((p) => ['reel', 'long_form', 'video'].includes(String(p.content_type || '').toLowerCase()) && Number(p.duration || 0) >= minS);
        }
        if (s.includes('<= $') && s.includes("IN ('reel', 'long_form', 'video')")) {
          const maxS = Number(params[pIdx++]);
          filtered = filtered.filter((p) => ['reel', 'long_form', 'video'].includes(String(p.content_type || '').toLowerCase()) && Number(p.duration || 0) > 0 && Number(p.duration || 0) <= maxS);
        }

        // Apply tab SQL checks mirror
        if (s.includes("LOWER(COALESCE(p.content_type, '')) = 'reel'")) {
          filtered = filtered.filter((p) => String(p.content_type || '').toLowerCase() === 'reel');
        } else if (s.includes("LOWER(COALESCE(p.content_type, '')) = 'long_form'")) {
          filtered = filtered.filter((p) => String(p.content_type || '').toLowerCase() === 'long_form');
        } else if (s.includes("IN ('photo', 'image', 'carousel')")) {
          filtered = filtered.filter((p) => ['photo', 'image', 'carousel'].includes(String(p.content_type || '').toLowerCase()));
        } else if (s.includes("IN ('text', 'poll')")) {
          filtered = filtered.filter((p) => ['text', 'poll'].includes(String(p.content_type || p.post_type || '').toLowerCase()));
        }

        // Apply date filter
        if (s.includes("INTERVAL '24 hours'")) {
          const cutoff = Date.now() - 24 * 3600 * 1000;
          filtered = filtered.filter((p) => new Date(p.created_at).getTime() >= cutoff);
        } else if (s.includes("INTERVAL '7 days'")) {
          const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
          filtered = filtered.filter((p) => new Date(p.created_at).getTime() >= cutoff);
        }

        // Apply duration filter
        if (s.includes('< 60)')) {
          filtered = filtered.filter((p) => Number(p.duration || 0) > 0 && Number(p.duration || 0) < 60);
        } else if (s.includes('>= 60 AND')) {
          filtered = filtered.filter((p) => Number(p.duration || 0) >= 60 && Number(p.duration || 0) <= 180);
        } else if (s.includes('> 180')) {
          filtered = filtered.filter((p) => Number(p.duration || 0) > 180);
        }

        const mapped = filtered.map((p) => {
          const owner = users.find((u) => u.id === (p.creator_id ?? p.user_id)) || {};
          const score =
            s.includes('(COALESCE(p.total_respects') && !s.includes('0.6 * ts_rank')
              ? Number(p.total_respects || 0) + Number(p.comment_count || 0)
              : s.includes('EXTRACT(EPOCH FROM COALESCE(p.created_at') && !s.includes('0.6 * ts_rank')
              ? new Date(p.created_at || 0).getTime() / 1000
              : 0.75 + Number(p.total_respects || 0) * 0.001;
          return {
            ...p,
            creator_id: owner.id ?? p.creator_id ?? p.user_id,
            creator_username: owner.username || 'creator',
            creator_name: owner.name || 'Creator',
            creator_avatar: owner.profile_pic || null,
            sort_score: score,
          };
        });

        let finalRows = mapped.sort((a, b) => b.sort_score - a.sort_score || b.id - a.id);
        if (s.includes('sort_score < $') && params.length >= pIdx + 2) {
          const cScore = Number(params[pIdx]);
          const cId = Number(params[pIdx + 1]);
          finalRows = finalRows.filter((r) => r.sort_score < cScore || (r.sort_score === cScore && r.id < cId));
        }

        return { rows: finalRows.slice(0, limitVal) };
      }

      // Search people CTE
      if (s.includes('WITH ranked_people AS')) {
        const [, viewerId, normQ, limitVal] = params;
        const rows = users
          .filter((u) => (u.account_status || 'ACTIVE') === 'ACTIVE')
          .filter((u) => {
            if (!u.is_protected) return true;
            return viewerId != null && (u.id === viewerId || follows.some((f) => f.follower_id === viewerId && f.following_id === u.id));
          })
          .filter((u) => {
            if (viewerId == null) return true;
            return !blocks.some(
              (b) => (b.blocker_id === viewerId && b.blocked_id === u.id) || (b.blocker_id === u.id && b.blocked_id === viewerId)
            );
          })
          .filter((u) => {
            const un = String(u.username || '').toLowerCase();
            const nm = String(u.name || '').toLowerCase();
            const bigramDice = (a, b) => {
              if (a.length < 2 || b.length < 2) return 0;
              const grams = (str) => {
                const set = new Set();
                for (let i = 0; i < str.length - 1; i += 1) set.add(str.slice(i, i + 2));
                return set;
              };
              const ga = grams(a);
              const gb = grams(b);
              let overlap = 0;
              for (const g of ga) if (gb.has(g)) overlap += 1;
              return (2 * overlap) / (ga.size + gb.size);
            };
            return (
              un.includes(normQ) ||
              nm.includes(normQ) ||
              bigramDice(un, normQ) >= 0.3 ||
              bigramDice(nm, normQ) >= 0.3
            );
          })
          .map((u) => ({ ...u, is_following: false, sort_score: 0.8 }))
          .slice(0, limitVal);
        return { rows };
      }

      return { rows: [] };
    },
  };

  const searchRouterFactory = loadSearchRouterWithAuth(userIdRef);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (userIdRef.current != null) {
      req.auth = { userId: userIdRef.current, role: 'user', accountStatus: 'ACTIVE' };
    }
    next();
  });
  app.use('/api/search', searchRouterFactory(pool));

  return { app, pool, userIdRef };
}

async function runTests() {
  console.log('\n=== Multilingual Search S1 & S2 Backend Tests ===\n');

  const now = Date.now();
  const seed = {
    viewerId: 1,
    users: [
      { id: 1, username: 'viewer', name: 'Viewer One' },
      { id: 10, username: 'tamil_filmmaker', name: 'தமிழ் சினிமா', is_verified: true },
      { id: 11, username: 'priya_k', name: 'प्रिया शर्मा', is_verified: false },
      { id: 12, username: 'drandee_dev', name: 'Drandee Dev', is_verified: true },
      { id: 20, username: 'secret_tamil', name: 'Private தமிழ்', is_protected: true },
      { id: 30, username: 'blocked_tamil', name: 'Blocked தமிழ்' },
    ],
    blocks: [{ blocker_id: 1, blocked_id: 30 }],
    follows: [],
    posts: [
      {
        id: 101,
        creator_id: 10,
        user_id: 10,
        content_type: 'reel',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/tamil1.mp4',
        caption: 'சென்னை தமிழ் சினிமா teaser',
        tags: ['தமிழ்', 'cinema'],
        duration: 45,
        total_respects: 40,
        comment_count: 5,
        status: 'ready',
        created_at: new Date(now - 2 * 3600 * 1000).toISOString(),
      },
      {
        id: 102,
        creator_id: 10,
        user_id: 10,
        content_type: 'long_form',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/land240.mp4',
        caption: 'தமிழ் documentary film',
        tags: ['documentary'],
        duration: 240,
        total_respects: 90,
        comment_count: 10,
        status: 'ready',
        created_at: new Date(now - 3 * 24 * 3600 * 1000).toISOString(),
      },
      {
        id: 103,
        creator_id: 11,
        user_id: 11,
        content_type: 'photo',
        post_type: 'photo',
        image_url: 'https://cdn.example.invalid/p103.jpg',
        caption: 'தமிழ் street photography and हिंदी notes',
        tags: ['photography'],
        total_respects: 12,
        comment_count: 2,
        status: 'ready',
        created_at: new Date(now - 10 * 24 * 3600 * 1000).toISOString(),
      },
      {
        id: 104,
        creator_id: 12,
        user_id: 12,
        content_type: 'text',
        post_type: 'text',
        text_body: 'Mixed தமிழ் & English creator essay',
        tags: ['essay'],
        total_respects: 20,
        comment_count: 4,
        status: 'ready',
        created_at: new Date(now - 5 * 3600 * 1000).toISOString(),
      },
      {
        id: 201,
        creator_id: 20,
        user_id: 20,
        content_type: 'reel',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/priv.mp4',
        caption: 'தமிழ் secret reel',
        is_private: true,
        status: 'ready',
        created_at: new Date(now - 1000).toISOString(),
      },
      {
        id: 202,
        creator_id: 30,
        user_id: 30,
        content_type: 'reel',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/blk.mp4',
        caption: 'தமிழ் blocked reel',
        status: 'ready',
        created_at: new Date(now - 1000).toISOString(),
      },
      {
        id: 203,
        creator_id: 10,
        user_id: 10,
        content_type: 'reel',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/draft.mp4',
        caption: 'தமிழ் draft not ready',
        status: 'processing',
        created_at: new Date(now - 1000).toISOString(),
      },
      {
        id: 204,
        creator_id: 10,
        user_id: 10,
        content_type: 'reel',
        post_type: 'video',
        video_url: 'https://cdn.example.invalid/sched.mp4',
        caption: 'தமிழ் future scheduled post',
        status: 'ready',
        scheduled_at: new Date(now + 24 * 3600 * 1000).toISOString(),
        created_at: new Date(now - 1000).toISOString(),
      },
    ],
  };

  // 1. Suggest q<2 returns empty arrays 200; partial Tamil query returns people/tags/queries & 60s cache
  {
    const { app, pool } = createStatefulTestApp(seed);
    await request(app).post('/api/search/recent').send({ q: 'தமிழ் படம்' });

    const shortRes = await request(app).get('/api/search/suggest?q=த');
    assert.strictEqual(shortRes.status, 200);
    assert.deepStrictEqual(shortRes.body, { q: 'த', people: [], tags: [], queries: [] });

    const tamilSuggest = await request(app).get(`/api/search/suggest?q=${encodeURIComponent('தமி')}`);
    assert.strictEqual(tamilSuggest.status, 200);
    assert.strictEqual(tamilSuggest.body.q, 'தமி');
    assert(tamilSuggest.body.people.some((p) => p.username === 'tamil_filmmaker'), 'Partial Tamil matches creator name');
    assert(!tamilSuggest.body.people.some((p) => p.username === 'secret_tamil'), 'Private creator excluded from suggest');
    assert(!tamilSuggest.body.people.some((p) => p.username === 'blocked_tamil'), 'Blocked creator excluded from suggest');
    assert(tamilSuggest.body.tags.some((t) => t.name === 'தமிழ்'), 'Partial Tamil matches tag');
    assert(tamilSuggest.body.queries.includes('தமிழ் படம்'), 'Recent Tamil query included');

    // SQL asserts simple config & normalized lowercase
    const sqlTexts = pool.capturedSql.map((x) => x.sql).join('\n');
    assert(!sqlTexts.includes("'english'"), 'Search SQL must NEVER use english stemmer');
    console.log('PASS 1: Suggest q<2 -> 200 empty arrays; partial Tamil returns grouped people/tags/queries without blocked/private');
  }

  // 2. Tamil caption matched via simple tsvector + Hindi + mixed-script + visibility gates + tab & filter combos
  {
    const { app, pool } = createStatefulTestApp(seed);
    const allRes = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=all`);
    assert.strictEqual(allRes.status, 200);
    assert.strictEqual(allRes.body.tab, 'all');
    const postIds = allRes.body.posts.map((p) => p.id);
    assert(postIds.includes(101), 'Tamil reel included');
    assert(postIds.includes(102), 'Tamil long_form included');
    assert(postIds.includes(103), 'Tamil photo included');
    assert(postIds.includes(104), 'Mixed Tamil/English text post included');
    assert(!postIds.includes(201), 'Private post excluded');
    assert(!postIds.includes(202), 'Blocked creator post excluded');
    assert(!postIds.includes(203), 'Processing post excluded');
    assert(!postIds.includes(204), 'Future scheduled post excluded');

    // Tab filters enforce content_type strictly
    const reelsOnly = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=reels`);
    assert.strictEqual(reelsOnly.status, 200);
    assert.deepStrictEqual(reelsOnly.body.posts.map((p) => p.id), [101]);

    const theatreOnly = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=theatre`);
    assert.strictEqual(theatreOnly.status, 200);
    assert.deepStrictEqual(theatreOnly.body.posts.map((p) => p.id), [102]);

    const photosOnly = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=photos`);
    assert.strictEqual(photosOnly.status, 200);
    assert.deepStrictEqual(photosOnly.body.posts.map((p) => p.id), [103]);

    const textOnly = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=text`);
    assert.strictEqual(textOnly.status, 200);
    assert.deepStrictEqual(textOnly.body.posts.map((p) => p.id), [104]);

    // Filter combo: date=week & duration=long & sort=top -> returns post 102 (240s, within week, highest respects)
    const comboRes = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=all&date=week&duration=long&sort=top`);
    assert.strictEqual(comboRes.status, 200);
    assert.strictEqual(comboRes.body.sort, 'top');
    assert.deepStrictEqual(comboRes.body.posts.map((p) => p.id), [102]);

    // Verify search SQL uses websearch_to_tsquery('simple'...) & similarity()
    const postSql = pool.capturedSql.find((c) => c.sql.includes('WITH ranked_posts AS'));
    assert(postSql.sql.includes("websearch_to_tsquery('simple'::regconfig"), 'Must use language-agnostic simple websearch_to_tsquery');
    assert(postSql.sql.includes('0.6 * ts_rank(') && postSql.sql.includes('0.2 * GREATEST('), 'Must use 0.6 tsv + 0.2 trgm + 0.1 fresh + 0.1 eng weights');
    console.log('PASS 2: Multilingual simple tsvector, tab isolation, visibility gates, and date+duration+sort filters');
  }

  // 3. Typo username match (pg_trgm) + didYouMean + cursor pagination
  {
    const { app } = createStatefulTestApp({
      ...seed,
      didYouMeanRow: { term: 'drandee_dev', kind: 'person', sim: 0.64 },
    });
    const typoPeople = await request(app).get('/api/search?q=drndee_dev&tab=people');
    assert.strictEqual(typoPeople.status, 200);
    assert(typoPeople.body.people.some((u) => u.username === 'drandee_dev'), 'Typo username must match via similarity fallback');

    const emptyDym = await request(app).get('/api/search?q=zzzznotfound');
    assert.strictEqual(emptyDym.status, 200);
    assert.strictEqual(emptyDym.body.total, 0);
    assert.strictEqual(emptyDym.body.didYouMean, 'drandee_dev');

    // Cursor pagination check
    const p1 = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=all&limit=2`);
    assert.strictEqual(p1.status, 200);
    assert.strictEqual(p1.body.posts.length, 2);
    assert(p1.body.nextCursor, 'Must emit opaque base64 nextCursor when more pages exist');
    const p2 = await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}&tab=all&limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
    assert.strictEqual(p2.status, 200);
    assert.strictEqual(p2.body.posts.length, 2);
    assert.notStrictEqual(p1.body.posts[0].id, p2.body.posts[0].id);
    console.log('PASS 3: Typo username match, didYouMean, and opaque base64 cursor pagination');
  }

  // 4. Recent searches dedupe & cap at 10 + DELETE single & clear + Trending 7d
  {
    const { app, userIdRef } = createStatefulTestApp(seed);
    userIdRef.current = 1;
    for (let i = 1; i <= 12; i += 1) {
      await request(app).post('/api/search/recent').send({ q: `Query ${i}` });
    }
    // Re-insert case-variant duplicate of Query 5 -> moves to front without growing beyond 10
    await request(app).post('/api/search/recent').send({ q: 'query 5' });

    const recRes = await request(app).get('/api/search/recent');
    assert.strictEqual(recRes.status, 200);
    assert.strictEqual(recRes.body.recent.length, 10, 'Recent searches must cap at 10');
    assert.strictEqual(recRes.body.recent[0], 'query 5', 'Duplicate recent search updates timestamp cleanly');
    assert(!recRes.body.recent.some((x) => x.toLowerCase() === 'query 1'), 'Oldest entries evicted beyond 10');

    // Delete single
    await request(app).delete(`/api/search/recent?q=${encodeURIComponent('query 5')}`);
    const afterSingleDel = await request(app).get('/api/search/recent');
    assert(!afterSingleDel.body.recent.some((x) => x.toLowerCase() === 'query 5'));

    // Clear all
    await request(app).delete('/api/search/recent');
    const afterClear = await request(app).get('/api/search/recent');
    assert.deepStrictEqual(afterClear.body.recent, []);

    // Anonymous cannot hit /recent
    userIdRef.current = null;
    const unauthRec = await request(app).get('/api/search/recent');
    assert.strictEqual(unauthRec.status, 401);

    // Trending returns aggregated terms without PII
    await request(app).get(`/api/search?q=${encodeURIComponent('தமிழ்')}`);
    const trendRes = await request(app).get('/api/search/trending');
    assert.strictEqual(trendRes.status, 200);
    assert(trendRes.body.trending.some((t) => t.q === 'தமிழ்'));
    assert.strictEqual(trendRes.body.trending[0].user_id, undefined, 'Trending must never expose PII');
    console.log('PASS 4: Recent dedupe/cap-10/delete + trending 7d without PII');
  }

  // 5b. S3 Advanced operators + conflict auto-switch + Saved Searches CRUD
  {
    const { app, userIdRef } = createStatefulTestApp(seed);

    // from:<username> filters to one author
    const fromRes = await request(app).get('/api/search?q=from:tamil_filmmaker');
    assert.strictEqual(fromRes.status, 200);
    assert(fromRes.body.posts.length > 0 && fromRes.body.posts.every((p) => p.creatorId === 10));

    // unknown from:<username> -> 400
    const badFrom = await request(app).get('/api/search?q=from:nobody_here_xyz');
    assert.strictEqual(badFrom.status, 400);

    // tag:<name> filters by hashtag
    const tagRes = await request(app).get('/api/search?q=tag:photography');
    assert.strictEqual(tagRes.status, 200);
    assert.deepStrictEqual(tagRes.body.posts.map((p) => p.id), [103]);

    // type:photo in Reels -> switches tab to all with clear note
    const conflictRes = await request(app).get(`/api/search?q=${encodeURIComponent('type:photo தமிழ்')}&tab=reels`);
    assert.strictEqual(conflictRes.status, 200);
    assert.strictEqual(conflictRes.body.tab, 'all');
    assert.strictEqual(conflictRes.body.tabNote, 'Photo results are not in Reels. Showing All instead.');
    assert.deepStrictEqual(conflictRes.body.posts.map((p) => p.id), [103]);

    // before / after date operators + invalid date 400
    const dateRangeRes = await request(app).get('/api/search?q=after:2025-01-01+before:2099-12-31+tag:cinema');
    assert.strictEqual(dateRangeRes.status, 200);
    assert(dateRangeRes.body.posts.length >= 1);
    const badDateRes = await request(app).get('/api/search?q=before:2026-02-31');
    assert.strictEqual(badDateRes.status, 400);

    // min / max duration bounds
    const durRes = await request(app).get('/api/search?q=min:100+max:300');
    assert.strictEqual(durRes.status, 200);
    assert.deepStrictEqual(durRes.body.posts.map((p) => p.id), [102]);
    const badDurRes = await request(app).get('/api/search?q=min:300+max:100');
    assert.strictEqual(badDurRes.status, 400);

    // Saved searches round-trip + cap 25
    userIdRef.current = 1;
    const c1 = await request(app).post('/api/search/saved').send({ q: 'from:tamil_maker type:reel', tab: 'reels', sort: 'top' });
    assert.strictEqual(c1.status, 201);
    assert.strictEqual(c1.body.saved.label, 'from:tamil_maker type:reel');

    const l1 = await request(app).get('/api/search/saved');
    assert.strictEqual(l1.status, 200);
    assert.strictEqual(l1.body.saved.length, 1);

    const p1 = await request(app).patch(`/api/search/saved/${c1.body.saved.id}`).send({ label: 'Tamil Creator Reels' });
    assert.strictEqual(p1.status, 200);
    assert.strictEqual(p1.body.saved.label, 'Tamil Creator Reels');

    const d1 = await request(app).delete(`/api/search/saved/${c1.body.saved.id}`);
    assert.strictEqual(d1.status, 200);
    const afterDel = await request(app).get('/api/search/saved');
    assert.strictEqual(afterDel.body.saved.length, 0);

    // Cap 25 enforcement
    for (let i = 1; i <= 25; i += 1) {
      const r = await request(app).post('/api/search/saved').send({ q: `saved_${i}` });
      assert.strictEqual(r.status, 201);
    }
    const overCap = await request(app).post('/api/search/saved').send({ q: 'saved_26' });
    assert.strictEqual(overCap.status, 400);

    console.log('PASS 5: S3 advanced operators (from/tag/type/before/after/min/max) and saved_searches CRUD/cap-25');
  }

  // 6. [integration] Real PostgreSQL verification (skipped in CI unless DB_URL is set)
  if (process.env.DB_URL && process.env.SKIP_PG_SEARCH_CHECK !== '1') {
    const { Pool } = require('pg');
    const realPool = new Pool({
      connectionString: process.env.DB_URL,
      ssl: process.env.DB_URL.includes('localhost') ? false : { rejectUnauthorized: false },
    });
    const client = await realPool.connect();
    try {
      await client.query('BEGIN');
      const uRes = await client.query(
        `INSERT INTO users (username, name, email, password)
         VALUES ('tamizh_qa_creator', 'தமிழ் QA', 'tamizh_qa@example.invalid', 'hash')
         RETURNING id`
      );
      const uid = uRes.rows[0].id;
      const pRes = await client.query(
        `INSERT INTO posts (user_id, creator_id, content_type, post_type, caption, text_body, tags, status, visibility)
         VALUES ($1, $1, 'reel', 'video', 'தமிழ் சினிமா பாடல் and हिंदी', 'Mixed script தமிழ் English', ARRAY['தமிழ்','music'], 'ready', 'public')
         RETURNING id, search_tsv::text AS tsv_text`,
        [uid]
      );
      assert(pRes.rows[0].tsv_text.includes('தமிழ்'), 'Generated search_tsv must preserve Tamil tokens');

      const matchRes = await client.query(
        `SELECT p.id, ts_rank(p.search_tsv, websearch_to_tsquery('simple', $1)) AS rank
         FROM posts p
         WHERE p.id = $2 AND p.search_tsv @@ websearch_to_tsquery('simple', $1)`,
        ['தமிழ்', pRes.rows[0].id]
      );
      assert.strictEqual(matchRes.rows.length, 1, 'Live PostgreSQL must match Tamil caption with simple tsvector');

      const trgmRes = await client.query(
        `SELECT similarity(lower($1), lower($2)) AS sim`,
        ['tamizh_qa_creator', 'tamizh_qa_creatr']
      );
      assert(Number(trgmRes.rows[0].sim) > 0.5, 'Live pg_trgm similarity must match typo username');
      await client.query('ROLLBACK');
      console.log('PASS 5: Live PostgreSQL verified Tamil tsvector (simple) + pg_trgm similarity');
    } finally {
      client.release();
      await realPool.end();
    }
  } else {
    console.log('SKIP [integration]: live PostgreSQL search check skipped (DB_URL not set)');
  }

  console.log('\nALL MULTILINGUAL SEARCH BACKEND TESTS PASSED ✅\n');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
