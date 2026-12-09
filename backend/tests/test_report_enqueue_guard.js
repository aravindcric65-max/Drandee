'use strict';
// test_report_enqueue_guard.js
// Verifies POST /api/reports/unified returns 201 when Redis is down or absent.

var assert = require('assert');
var Module = require('module');
var origLoad = Module._load;

// Stub heavy deps BEFORE requiring reports.js
Module._load = function(id, parent, isMain) {
  var abs = (id || '').replace(/\\\\/g, '/');
  if (abs.endsWith('config/firebase')) return { getAuth: function() { return {}; } };
  if (abs.endsWith('config/database')) return { pool: { connect: function() { return Promise.resolve({ query: fakeQuery, release: function() {} }); } } };
  if (abs.endsWith('utils/logger')) return { logger: { info: function() {}, warn: function() {}, error: function() {}, fatal: function() {}, child: function() { return this; } } };
  if (abs.endsWith('utils/rateLimiters')) return { reportLimiter: function(r, s, n) { n(); } };
  if (abs.endsWith('middleware/role')) return function() { return function(r, s, n) { n(); }; };
  if (abs.endsWith('middleware/auth')) return function(r, s, n) { n(); };
  if (id === 'ioredis') return function(u, o) { return { disconnect: function() {}, quit: function() { return Promise.resolve(); }, status: 'end' }; };
  if (id === 'bullmq') return { Queue: function(n, o) { return { add: function() { return new Promise(function(_, rej) { setTimeout(function() { rej(new Error('Redis connection refused')); }, 50); }); } }; } };
  return origLoad.apply(this, arguments);
};

function fakeQuery(sql) {
  if (!sql) return Promise.resolve({ rows: [] });
  if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve();
  if (sql.includes('user_blocks')) return Promise.resolve({ rows: [] });
  if (sql.includes('posts WHERE id')) return Promise.resolve({ rows: [{ id: 1 }] });
  return Promise.resolve({ rows: [{ id: 42, type: 'content', target_type: 'post', reason_code: 'spam', status: 'open', created_at: new Date().toISOString() }] });
}

delete require.cache[require.resolve('../routes/reports.js')];
var makeRouter = require('../routes/reports.js');
var fakePool = { connect: function() { return Promise.resolve({ query: fakeQuery, release: function() {} }); } };
var router = makeRouter(fakePool);
var unifiedLayer = router.stack.find(function(l) { return l.route && l.route.path === '/unified'; });
if (!unifiedLayer) { console.error('FAIL: /unified not found'); process.exit(1); }
var handlers = unifiedLayer.route.stack.map(function(s) { return s.handle; });
var last = handlers[handlers.length - 1];

function fakeRes() { return { _status: null, _body: null, status: function(c) { this._status = c; return this; }, json: function(b) { this._body = b; return this; } }; }
var fakeReq = { auth: { userId: 1 }, body: { type: 'content', target_type: 'post', target_id: '1', reason_code: 'spam', free_text: null }, headers: {} };

// TEST 1 - REDIS_URL set, Redis down
process.env.REDIS_URL = 'redis://127.0.0.1:1';
var r1 = fakeRes();
last(fakeReq, r1, function(e) { if (e) console.error('next err:', e); });
setTimeout(function() {
  console.log('T1 status:', r1._status, JSON.stringify(r1._body));
  assert.strictEqual(r1._status, 201, 'T1: expected 201 with Redis down');
  assert.ok(r1._body && r1._body.success, 'T1: expected success:true');
  console.log('PASS T1: 201 with Redis down');

  // TEST 2 - REDIS_URL absent
  delete process.env.REDIS_URL;
  var r2 = fakeRes();
  last(fakeReq, r2, function(e) { if (e) console.error('next err:', e); });
  setTimeout(function() {
    console.log('T2 status:', r2._status, JSON.stringify(r2._body));
    assert.strictEqual(r2._status, 201, 'T2: expected 201 no REDIS_URL');
    assert.ok(r2._body && r2._body.success, 'T2: expected success:true');
    console.log('PASS T2: 201 with no REDIS_URL');
    console.log('ALL TESTS PASSED');
    Module._load = origLoad;
    process.exit(0);
  }, 200);
}, 300);
