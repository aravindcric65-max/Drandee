'use strict';

const assert = require('assert');
const Module = require('module');
const express = require('express');
const http = require('http');

const originalLoad = Module._load;
let capturedSql = '';

const mockPool = {
  query: async (sql, params) => {
    if (typeof sql === 'string' && sql.includes('FROM users u') && sql.includes('u.onboarding_completed')) {
      capturedSql = sql;
      return {
        rows: [
          {
            id: 42,
            name: 'Test Creator',
            username: 'test_creator',
            email: 'test@example.com',
            bio: '',
            profile_pic: null,
            gender: '',
            niche: '[]',
            birthday: null,
            phone: '',
            frame_style: 'gradient',
            city: '',
            state: '',
            country: '',
            role: 'audience',
            is_protected: false,
            current_badge: null,
            joined_since: null,
            star_friends: '[]',
            identity_level: 'Emerging',
            current_streak: 0,
            avg_dopamine_score: 0,
            current_velocity_score: 0,
            peak_velocity_24h: 0,
            avg_velocity_7d: 0,
            total_watch_time: 0,
            profile_theme: 'dark',
            tier: 'free',
            is_verified: false,
            featured_posts: '[]',
            custom_badges: '[]',
            onboarding_completed: true,
            username_set: true,
            interests: '[]',
            followers_count: 0,
            following_count: 0,
            total_respects: 0,
          },
        ],
      };
    }
    return { rows: [] };
  },
};

Module._load = function (request, parent, isMain) {
  if (request.endsWith('middleware/auth') || request === '../middleware/auth') {
    return (req, _res, next) => {
      req.auth = { userId: 42, firebaseUid: 'fb-42', role: 'USER', accountStatus: 'ACTIVE' };
      next();
    };
  }
  if (request.endsWith('config/database') || request === '../config/database') {
    return { pool: mockPool };
  }
  return originalLoad.apply(this, arguments);
};

const userRouterFactory = require('../routes/user');
Module._load = originalLoad;

async function run() {
  const app = express();
  app.use('/api/user', userRouterFactory(mockPool, null));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/user/profile`);
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.success, true);
    assert.ok(capturedSql.includes('u.username_set'), 'SQL query must select u.username_set');
    assert.strictEqual(body.user.onboardingCompleted, true);
    assert.strictEqual(body.user.usernameSet, true);
    console.log('PASS: GET /api/user/profile selects u.username_set and returns usernameSet: true');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
