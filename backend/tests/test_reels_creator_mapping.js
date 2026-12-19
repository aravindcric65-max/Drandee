'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadFeedRouteWithMocks() {
  const express = require('express');
  const authPath = require.resolve(path.join(BACKEND_ROOT, 'middleware', 'auth.js'));
  const velPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'engagementVelocity.js'));
  const rankPath = require.resolve(path.join(BACKEND_ROOT, 'utils', 'feedRanker.js'));
  const feedRoutePath = require.resolve(path.join(BACKEND_ROOT, 'routes', 'feed.js'));

  const fakeAuth = new Module(authPath);
  fakeAuth.filename = authPath;
  fakeAuth.loaded = true;
  fakeAuth.exports = (req, res, next) => {
    req.auth = { userId: 10, role: 'user', accountStatus: 'ACTIVE' };
    next();
  };

  const fakeVel = new Module(velPath);
  fakeVel.filename = velPath;
  fakeVel.loaded = true;
  fakeVel.exports = { getVelocity: async () => 1 };

  const fakeRank = new Module(rankPath);
  fakeRank.filename = rankPath;
  fakeRank.loaded = true;
  fakeRank.exports = { rankFeedPosts: async (candidates) => candidates };

  const prevAuth = require.cache[authPath];
  const prevVel = require.cache[velPath];
  const prevRank = require.cache[rankPath];

  require.cache[authPath] = fakeAuth;
  require.cache[velPath] = fakeVel;
  require.cache[rankPath] = fakeRank;
  delete require.cache[feedRoutePath];

  const feedRouter = require(feedRoutePath);

  if (prevAuth) require.cache[authPath] = prevAuth; else delete require.cache[authPath];
  if (prevVel) require.cache[velPath] = prevVel; else delete require.cache[velPath];
  if (prevRank) require.cache[rankPath] = prevRank; else delete require.cache[rankPath];

  const capturedSql = [];
  const mockPool = {
    query: async (sql) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      capturedSql.push(s);
      if (/FROM posts p/i.test(s)) {
        assert(/u\.profile_pic AS creator_avatar/i.test(s), 'feed SQL must select u.profile_pic AS creator_avatar');
        assert(/u\.username AS creator_username/i.test(s), 'feed SQL must select u.username AS creator_username');
        return {
          rows: [
            {
              id: 77,
              user_id: 21,
              type: 'video',
              content_type: 'video',
              caption: 'Night shoot #cinema',
              video_url: 'https://ik.imagekit.io/drandee/reel77.mp4',
              creator_id: 21,
              creator_name: 'Kavya Nair',
              creator_display_name: 'Kavya Nair',
              creator_username: 'kavya_films',
              creator_avatar: 'https://ik.imagekit.io/drandee/kavya.jpg',
              creator_identity_level: 'Icon',
              creator_is_protected: false,
              creator_account_status: 'ACTIVE',
              is_deleted: false,
              is_private: false,
              moderation_status: 'approved',
              total_respects: 4,
              comment_count: 1,
              share_count: 0,
              save_count: 2,
              watch_count: 90,
              created_at: new Date(),
            },
          ],
        };
      }
      if (/SELECT \* FROM users WHERE id = \$1/i.test(s)) {
        return { rows: [{ id: 10, name: 'Viewer', username: 'viewer_10' }] };
      }
      return { rows: [] };
    },
  };

  const app = express();
  app.set('db', mockPool);
  app.use('/api/feed', feedRouter);
  return { app, capturedSql };
}

(async () => {
  const { app, capturedSql } = loadFeedRouteWithMocks();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const data = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${server.address().port}/api/feed?limit=5`, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
      }).on('error', reject);
    });

    assert.strictEqual(data.status, 200);
    assert.strictEqual(data.json.success, true);
    if (data.json.posts.length !== 1) {
      console.error('DEBUG RESPONSE:', JSON.stringify(data.json), 'SQL:', JSON.stringify(capturedSql));
    }
    assert.strictEqual(data.json.posts.length, 1);
    const post = data.json.posts[0];
    assert.strictEqual(post.creatorUsername, 'kavya_films');
    assert.strictEqual(post.creator.username, 'kavya_films');
    assert.strictEqual(post.creator.displayName, 'Kavya Nair');
    assert.strictEqual(post.creator.avatarUrl, 'https://ik.imagekit.io/drandee/kavya.jpg');
    assert.strictEqual(post.creatorAvatarUrl, 'https://ik.imagekit.io/drandee/kavya.jpg');
    assert.strictEqual(post.creator.isVerified, true);
    console.log('PASS | GET /api/feed returns creator.username, creator.avatarUrl, creatorUsername, and creatorAvatarUrl');
    process.exit(0);
  } finally {
    await new Promise((r) => server.close(r));
  }
})();
