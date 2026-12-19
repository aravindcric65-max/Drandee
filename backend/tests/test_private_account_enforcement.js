'use strict';

const assert = require('assert');
const http = require('http');
const Module = require('module');
const path = require('path');

const BACKEND_ROOT = path.resolve(__dirname, '..');

// ── Test Identities & Entities (Zero DB) ─────────────────────────────────────
const STRANGER_ID = 2;
const PROTECTED_ID = 99;
const FOLLOWER_ID = 55;
const PUBLIC_USER_ID = 77;
const ADMIN_ID = 10;
const MOD_ID = 11;
const BLOCKED_ID = 66;
const MUTED_ID = 67;
const AUTOAPPROVE_ID = 12;
const FAILCLOSED_ID = 13;
const BURST_ID = 14;

const PROTECTED_POST_ID = 501;
const PUBLIC_POST_ID = 502;
const PRIVATE_ONLY_POST_ID = 503;
const DELETED_POST_ID = 504;

const TOKENS = {
  'stranger-token': { uid: 'fb-stranger', userId: STRANGER_ID, role: 'user', accountStatus: 'ACTIVE' },
  'follower-token': { uid: 'fb-follower', userId: FOLLOWER_ID, role: 'user', accountStatus: 'ACTIVE' },
  'owner-token': { uid: 'fb-owner', userId: PROTECTED_ID, role: 'creator', accountStatus: 'ACTIVE' },
  'public-token': { uid: 'fb-public', userId: PUBLIC_USER_ID, role: 'creator', accountStatus: 'ACTIVE' },
  'admin-token': { uid: 'fb-admin', userId: ADMIN_ID, role: 'ADMIN', accountStatus: 'ACTIVE' },
  'mod-token': { uid: 'fb-mod', userId: MOD_ID, role: 'MODERATOR', accountStatus: 'ACTIVE' },
  'blocked-token': { uid: 'fb-blocked', userId: BLOCKED_ID, role: 'user', accountStatus: 'ACTIVE' },
  'muted-token': { uid: 'fb-muted', userId: MUTED_ID, role: 'user', accountStatus: 'ACTIVE' },
  'autoapprove-token': { uid: 'fb-autoapprove', userId: AUTOAPPROVE_ID, role: 'user', accountStatus: 'ACTIVE' },
  'failclosed-token': { uid: 'fb-failclosed', userId: FAILCLOSED_ID, role: 'user', accountStatus: 'ACTIVE' },
  'burst-token': { uid: 'fb-burst', userId: BURST_ID, role: 'user', accountStatus: 'ACTIVE' },
  'null-user-token': { uid: 'fb-null', userId: null, role: null, accountStatus: null },
};

const USERS = [
  {
    id: STRANGER_ID,
    firebase_uid: 'fb-stranger',
    name: 'Stranger User',
    username: 'stranger',
    email: 'stranger@example.com',
    bio: 'Public bio',
    city: 'Chennai',
    state: 'TN',
    country: 'IN',
    niche: '["Tech"]',
    interests: '[]',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    respects: 10,
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: PROTECTED_ID,
    firebase_uid: 'fb-owner',
    name: 'Private Creator',
    username: 'secret_creator',
    email: 'private@example.com',
    bio: 'Secret creator bio',
    city: 'Chennai',
    state: 'TN',
    country: 'IN',
    niche: '["Tech"]',
    interests: '["Music"]',
    profile_pic: 'https://ik.imagekit.io/drandee/secret-avatar.jpg',
    is_protected: true,
    account_status: 'ACTIVE',
    role: 'creator',
    identity_level: 'Icon',
    current_badge: 'Legend',
    star_friends: '[55]',
    featured_posts: '[501]',
    custom_badges: '["OG"]',
    is_verified: true,
    respects: 99,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: FOLLOWER_ID,
    firebase_uid: 'fb-follower',
    name: 'Follower Bob',
    username: 'follower_bob',
    bio: 'Follows private creator',
    city: 'Madurai',
    state: 'TN',
    country: 'IN',
    niche: '[]',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    respects: 5,
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: PUBLIC_USER_ID,
    firebase_uid: 'fb-public',
    name: 'Public Creator',
    username: 'public_creator',
    bio: 'Open to all',
    city: 'Chennai',
    state: 'TN',
    country: 'IN',
    niche: '["Art"]',
    profile_pic: 'https://ik.imagekit.io/drandee/public-avatar.jpg',
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'creator',
    identity_level: 'Rising',
    current_badge: 'Rising',
    is_verified: true,
    respects: 20,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: ADMIN_ID,
    firebase_uid: 'fb-admin',
    name: 'Admin User',
    username: 'admin_user',
    bio: 'Admin',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'ADMIN',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: MOD_ID,
    firebase_uid: 'fb-mod',
    name: 'Mod User',
    username: 'mod_user',
    bio: 'Mod',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'moderator',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: BLOCKED_ID,
    firebase_uid: 'fb-blocked',
    name: 'Blocked User',
    username: 'blocked_user',
    bio: 'Blocked',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: MUTED_ID,
    firebase_uid: 'fb-muted',
    name: 'Muted User',
    username: 'muted_user',
    bio: 'Muted',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: AUTOAPPROVE_ID,
    firebase_uid: 'fb-autoapprove',
    name: 'AutoApprove User',
    username: 'autoapprove_user',
    bio: 'AutoApprove',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: FAILCLOSED_ID,
    firebase_uid: 'fb-failclosed',
    name: 'FailClosed User',
    username: 'failclosed_user',
    bio: 'FailClosed',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
  {
    id: BURST_ID,
    firebase_uid: 'fb-burst',
    name: 'Burst User',
    username: 'burst_user',
    bio: 'Burst',
    profile_pic: null,
    is_protected: false,
    account_status: 'ACTIVE',
    role: 'user',
    identity_level: 'Emerging',
    is_verified: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
  },
];

let FOLLOWS = [];
let FOLLOW_REQUESTS = [];
let USER_BLOCKS = [];
let USER_MUTES = [];
let NOTIFICATIONS = [];
let nextReqId = 1000;
let SIMULATE_MISSING_FOLLOW_REQUESTS_TABLE = false;

function resetState() {
  USERS.find((u) => u.id === PROTECTED_ID).is_protected = true;
  FOLLOWS = [{ follower_id: FOLLOWER_ID, following_id: PROTECTED_ID, created_at: new Date() }];
  FOLLOW_REQUESTS = [];
  USER_BLOCKS = [{ blocker_id: PROTECTED_ID, blocked_id: BLOCKED_ID, created_at: new Date() }];
  USER_MUTES = [{ user_id: STRANGER_ID, muted_id: MUTED_ID, created_at: new Date() }];
  NOTIFICATIONS = [];
  nextReqId = 1000;
  SIMULATE_MISSING_FOLLOW_REQUESTS_TABLE = false;
}

const POSTS = [
  {
    id: PROTECTED_POST_ID,
    user_id: PROTECTED_ID,
    creator_id: PROTECTED_ID,
    creator_name: 'Private Creator',
    creator_username: 'secret_creator',
    creator_display_name: 'Private Creator',
    creator_avatar: 'https://ik.imagekit.io/drandee/secret-avatar.jpg',
    creator_identity_level: 'Icon',
    caption: 'Confidential post #tamil',
    title: 'Confidential audio title',
    overlay_text: 'Private overlay #tamil',
    tags: ['tamil'],
    category: 'Tech',
    content_type: 'video',
    type: 'video',
    video_url: 'https://ik.imagekit.io/drandee/secret-video.mp4',
    image_url: null,
    media_url: null,
    thumbnail_url: 'https://ik.imagekit.io/drandee/secret-thumb.jpg',
    audio_id: 77,
    audio_name: 'Secret Sound',
    duration: 15,
    is_deleted: false,
    is_private: false,
    moderation_status: 'approved',
    rights_status: 'licensed',
    rights_expires_at: null,
    total_respects: 42,
    comment_count: 5,
    share_count: 2,
    save_count: 3,
    watch_count: 100,
    avg_completion_rate: 0.9,
    region: 'local',
    created_at: new Date('2026-06-01T00:00:00Z'),
    updated_at: new Date('2026-06-01T00:00:00Z'),
  },
  {
    id: PUBLIC_POST_ID,
    user_id: PUBLIC_USER_ID,
    creator_id: PUBLIC_USER_ID,
    creator_name: 'Public Creator',
    creator_username: 'public_creator',
    creator_display_name: 'Public Creator',
    creator_avatar: 'https://ik.imagekit.io/drandee/public-avatar.jpg',
    creator_identity_level: 'Rising',
    caption: 'Open public post #tamil',
    title: 'Open Sound',
    overlay_text: 'Public overlay',
    tags: ['tamil'],
    category: 'Art',
    content_type: 'video',
    type: 'video',
    video_url: 'https://ik.imagekit.io/drandee/public-video.mp4',
    image_url: null,
    media_url: null,
    thumbnail_url: 'https://ik.imagekit.io/drandee/public-thumb.jpg',
    audio_id: 77,
    audio_name: 'Open Sound',
    duration: 12,
    is_deleted: false,
    is_private: false,
    moderation_status: 'approved',
    rights_status: 'licensed',
    rights_expires_at: null,
    total_respects: 15,
    comment_count: 1,
    share_count: 1,
    save_count: 1,
    watch_count: 50,
    avg_completion_rate: 0.8,
    region: 'local',
    created_at: new Date('2026-06-01T00:00:00Z'),
    updated_at: new Date('2026-06-01T00:00:00Z'),
  },
  {
    id: PRIVATE_ONLY_POST_ID,
    user_id: MUTED_ID,
    creator_id: MUTED_ID,
    creator_name: 'Muted User',
    creator_username: 'muted_user',
    creator_display_name: 'Muted User',
    creator_avatar: null,
    creator_identity_level: 'Emerging',
    caption: 'Muted creator post',
    title: 'Muted Sound',
    tags: [],
    content_type: 'image',
    type: 'image',
    video_url: null,
    image_url: 'https://ik.imagekit.io/drandee/muted.jpg',
    thumbnail_url: 'https://ik.imagekit.io/drandee/muted.jpg',
    is_deleted: false,
    is_private: false,
    moderation_status: 'approved',
    rights_status: 'licensed',
    rights_expires_at: null,
    total_respects: 1,
    comment_count: 0,
    share_count: 0,
    save_count: 0,
    watch_count: 5,
    region: 'local',
    created_at: new Date('2026-06-01T00:00:00Z'),
    updated_at: new Date('2026-06-01T00:00:00Z'),
  },
  {
    id: DELETED_POST_ID,
    user_id: PUBLIC_USER_ID,
    creator_id: PUBLIC_USER_ID,
    creator_name: 'Public Creator',
    creator_username: 'public_creator',
    creator_display_name: 'Public Creator',
    creator_avatar: 'https://ik.imagekit.io/drandee/public-avatar.jpg',
    creator_identity_level: 'Rising',
    caption: 'Old deleted public post',
    title: 'Deleted',
    tags: [],
    content_type: 'image',
    type: 'image',
    video_url: null,
    image_url: 'https://ik.imagekit.io/drandee/deleted.jpg',
    thumbnail_url: 'https://ik.imagekit.io/drandee/deleted.jpg',
    is_deleted: true,
    is_private: false,
    moderation_status: 'approved',
    rights_status: 'licensed',
    rights_expires_at: null,
    total_respects: 0,
    comment_count: 0,
    share_count: 0,
    save_count: 0,
    watch_count: 0,
    region: 'local',
    created_at: new Date('2026-06-01T00:00:00Z'),
    updated_at: new Date('2026-06-01T00:00:00Z'),
  },
];

const COMMENTS = [
  {
    id: 801,
    post_id: PROTECTED_POST_ID,
    user_id: PROTECTED_ID,
    text: 'Sensitive comment on private creator post',
    parent_comment_id: null,
    is_pinned: false,
    user_name: 'Private Creator',
    respects: 1,
    created_at: new Date('2026-06-02T00:00:00Z'),
  },
  {
    id: 802,
    post_id: PUBLIC_POST_ID,
    user_id: PUBLIC_USER_ID,
    text: 'Public comment',
    parent_comment_id: null,
    is_pinned: false,
    user_name: 'Public Creator',
    respects: 0,
    created_at: new Date('2026-06-02T00:00:00Z'),
  },
];

const MEDIA = [
  {
    id: 'media-501',
    user_id: PROTECTED_ID,
    status: 'published',
    url: 'https://ik.imagekit.io/drandee/secret-media.mp4',
    created_at: new Date('2026-06-01T00:00:00Z'),
  },
  {
    id: 'media-502',
    user_id: PUBLIC_USER_ID,
    status: 'published',
    url: 'https://ik.imagekit.io/drandee/public-media.mp4',
    created_at: new Date('2026-06-01T00:00:00Z'),
  },
];

let CURRENT_REQ_VIEWER_HINT = STRANGER_ID;

function hasIsProtectedSqlFilter(sql) {
  const s = String(sql);
  const fromIdx = s.search(/\bFROM\b/i);
  const tail = fromIdx >= 0 ? s.slice(fromIdx) : s;
  return /\bis_protected\b/i.test(tail);
}

function isPrivilegedSql(sql) {
  return /\(\s*1\s*=\s*1\s*\)/.test(String(sql));
}

function isViewerAllowedForRowSql(sql, ownerId, viewerId, isPrivatePost = false) {
  if (isPrivilegedSql(sql)) return true;
  if (!hasIsProtectedSqlFilter(sql)) return true;
  const ownerRow = USERS.find((u) => String(u.id) === String(ownerId));
  if (!ownerRow) return false;
  if (viewerId != null && String(viewerId) === String(ownerId)) return true;
  if (ownerRow.is_protected !== true && !isPrivatePost) return true;
  if (viewerId == null) return false;
  if (/EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+follows/i.test(sql)) {
    return FOLLOWS.some((f) => String(f.follower_id) === String(viewerId) && String(f.following_id) === String(ownerId));
  }
  return false;
}

function isBlockedBetween(a, b) {
  if (a == null || b == null) return false;
  return USER_BLOCKS.some(
    (x) =>
      (String(x.blocker_id) === String(a) && String(x.blocked_id) === String(b)) ||
      (String(x.blocker_id) === String(b) && String(x.blocked_id) === String(a))
  );
}

function isMutedBy(viewerId, targetId) {
  if (viewerId == null || targetId == null) return false;
  return USER_MUTES.some(
    (m) => String(m.user_id) === String(viewerId) && String(m.muted_id) === String(targetId)
  );
}

const mockPool = {
  async query(sql, params = []) {
    const s = String(sql).trim();

    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT\b|RELEASE\s+SAVEPOINT\b|ROLLBACK\s+TO\s+SAVEPOINT\b)/i.test(s)) {
      return { rows: [] };
    }

    // Notifications insert (from notificationService) — map values by column list
    if (/^\s*INSERT\s+INTO\s+notifications\b/i.test(s)) {
      const colMatch = s.match(/INSERT\s+INTO\s+notifications\s*\(([^)]+)\)/i);
      const cols = colMatch ? colMatch[1].split(',').map((c) => c.trim().toLowerCase()) : [];
      const notif = { id: NOTIFICATIONS.length + 1, read: false, created_at: new Date() };
      cols.forEach((col, idx) => {
        if (idx < params.length) notif[col] = params[idx];
      });
      NOTIFICATIONS.push(notif);
      return { rows: [notif] };
    }

    // follow_requests table operations (with optional missing-table simulation)
    if (/\bfollow_requests\b/i.test(s)) {
      if (SIMULATE_MISSING_FOLLOW_REQUESTS_TABLE) {
        const err = new Error('relation "follow_requests" does not exist');
        err.code = '42P01';
        throw err;
      }

      // Switching from protected -> public deletes pending follow requests for target
      if (/DELETE\s+FROM\s+follow_requests\s+WHERE\s+target_id\s*=\s*\$1\s+AND\s+status\s*=\s*'pending'/i.test(s)) {
        const deleted = [];
        FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter((r) => {
          const match = String(r.target_id) === String(params[0]) && r.status === 'pending';
          if (match) deleted.push({ id: r.id });
          return !match;
        });
        return { rows: deleted, rowCount: deleted.length };
      }

      // Cooldown lookup (requester_id = $1 AND target_id = $2 LIMIT 1)
      if (/in_cooldown/i.test(s) && /WHERE\s+requester_id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2/i.test(s)) {
        const r = FOLLOW_REQUESTS.find(
          (x) => String(x.requester_id) === String(params[0]) && String(x.target_id) === String(params[1])
        );
        if (!r) return { rows: [] };
        const baseTs = r.rejected_at || r.updated_at || r.created_at;
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        const inCooldown = r.status === 'rejected' && baseTs && (Date.now() - new Date(baseTs).getTime()) < sevenDaysMs;
        const cooldownUntil = baseTs ? new Date(new Date(baseTs).getTime() + sevenDaysMs) : null;
        return {
          rows: [{
            id: r.id,
            status: r.status,
            in_cooldown: Boolean(inCooldown),
            cooldown_until: cooldownUntil,
          }],
        };
      }

      // Pending lookup for requester -> target
      if (/SELECT\s+1\s+FROM\s+follow_requests\s+WHERE\s+requester_id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2/i.test(s)) {
        const hit = FOLLOW_REQUESTS.some(
          (r) => String(r.requester_id) === String(params[0]) && String(r.target_id) === String(params[1]) && r.status === 'pending'
        );
        return { rows: hit ? [{ '?column?': 1 }] : [] };
      }

      // SELECT id, requester_id FROM follow_requests WHERE target_id = $1 AND status = 'pending'
      if (/SELECT\s+id,\s*requester_id\s+FROM\s+follow_requests\s+WHERE\s+target_id\s*=\s*\$1/i.test(s)) {
        return {
          rows: FOLLOW_REQUESTS.filter((r) => String(r.target_id) === String(params[0]) && r.status === 'pending').map((r) => ({ ...r })),
        };
      }

      // GET /follow-requests join users
      if (/FROM\s+follow_requests\s+fr/i.test(s)) {
        const targetId = params[0];
        const rows = FOLLOW_REQUESTS.filter(
          (r) => String(r.target_id) === String(targetId) && r.status === 'pending' && !isBlockedBetween(targetId, r.requester_id)
        ).map((r) => {
          const u = USERS.find((x) => String(x.id) === String(r.requester_id));
          return {
            request_id: r.id,
            requester_id: r.requester_id,
            target_id: r.target_id,
            status: r.status,
            created_at: r.created_at,
            name: u?.name,
            username: u?.username,
            profilePic: u?.profile_pic,
            isVerified: u?.is_verified,
          };
        });
        return { rows };
      }

      // SELECT ... WHERE id = $1 AND target_id = $2
      if (/SELECT\s+id,\s*requester_id,\s*target_id,\s*status\s+FROM\s+follow_requests\s+WHERE\s+id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2/i.test(s)) {
        const row = FOLLOW_REQUESTS.find((r) => String(r.id) === String(params[0]) && String(r.target_id) === String(params[1]));
        return { rows: row ? [{ ...row }] : [] };
      }

      // DELETE stale non-pending
      if (/DELETE\s+FROM\s+follow_requests\s+WHERE\s+requester_id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2\s+AND\s+status\s*<>\s*'pending'/i.test(s)) {
        FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter(
          (r) => !(String(r.requester_id) === String(params[0]) && String(r.target_id) === String(params[1]) && r.status !== 'pending')
        );
        return { rows: [] };
      }

      // DELETE either direction (block cleanup)
      if (/DELETE\s+FROM\s+follow_requests\s+WHERE\s+\(requester_id/i.test(s)) {
        const a = params[0];
        const b = params[1];
        FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter(
          (r) =>
            !(
              (String(r.requester_id) === String(a) && String(r.target_id) === String(b)) ||
              (String(r.requester_id) === String(b) && String(r.target_id) === String(a))
            )
        );
        return { rows: [] };
      }

      // DELETE single direction
      if (/DELETE\s+FROM\s+follow_requests\s+WHERE\s+requester_id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2/i.test(s)) {
        const deleted = [];
        FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter((r) => {
          const match = String(r.requester_id) === String(params[0]) && String(r.target_id) === String(params[1]);
          if (match) deleted.push({ id: r.id });
          return !match;
        });
        return { rows: deleted };
      }

      if (/DELETE\s+FROM\s+follow_requests\s+WHERE\s+id\s*=\s*\$1\s+AND\s+target_id\s*=\s*\$2/i.test(s)) {
        FOLLOW_REQUESTS = FOLLOW_REQUESTS.filter(
          (r) => !(String(r.id) === String(params[0]) && String(r.target_id) === String(params[1]))
        );
        return { rows: [] };
      }

      // INSERT ON CONFLICT DO NOTHING
      if (/INSERT\s+INTO\s+follow_requests/i.test(s)) {
        const requesterId = params[0];
        const targetId = params[1];
        const exists = FOLLOW_REQUESTS.find(
          (r) => String(r.requester_id) === String(requesterId) && String(r.target_id) === String(targetId)
        );
        if (exists) return { rows: [] };
        const row = {
          id: nextReqId++,
          requester_id: requesterId,
          target_id: targetId,
          status: 'pending',
          created_at: new Date(),
          updated_at: new Date(),
        };
        FOLLOW_REQUESTS.push(row);
        return { rows: [{ id: row.id }] };
      }

      // UPDATE status = 'accepted' | 'rejected' by id & target_id
      if (/UPDATE\s+follow_requests\s+SET\s+status\s*=\s*'(accepted|rejected)'/i.test(s)) {
        const newStatus = s.match(/status\s*=\s*'(accepted|rejected)'/i)[1];
        const reqId = params[0];
        const targetId = params[1];
        const requirePending = /AND\s+status\s*=\s*'pending'/i.test(s);
        const target = FOLLOW_REQUESTS.find(
          (r) =>
            String(r.id) === String(reqId) &&
            String(r.target_id) === String(targetId) &&
            (!requirePending || r.status === 'pending')
        );
        if (!target) return { rows: [] };
        target.status = newStatus;
        if (newStatus === 'rejected') target.rejected_at = new Date();
        target.updated_at = new Date();
        return { rows: [{ id: target.id, requester_id: target.requester_id }] };
      }
    }

    // Empty safety / lookup tables
    if (
      /^\s*SELECT\b[\s\S]*\bFROM\s+(not_interested_posts|post_reports|user_interests|search_queries|hashtags|audio|audios|niche_scores)\b/i.test(s) &&
      !/\bFROM\s+(posts|users|comments|follows|bookmarks|saved_posts|respects|media)\b/i.test(s)
    ) {
      return { rows: [] };
    }

    if (/^\s*SELECT\s+blocked_id\s+FROM\s+user_blocks/i.test(s)) {
      return { rows: USER_BLOCKS.filter((b) => String(b.blocker_id) === String(params[0])).map((b) => ({ blocked_id: b.blocked_id })) };
    }
    if (/^\s*SELECT\s+blocker_id\s+FROM\s+user_blocks/i.test(s)) {
      return { rows: USER_BLOCKS.filter((b) => String(b.blocked_id) === String(params[0])).map((b) => ({ blocker_id: b.blocker_id })) };
    }
    if (/^\s*SELECT\s+muted_id\s+FROM\s+user_mutes/i.test(s)) {
      return { rows: USER_MUTES.filter((m) => String(m.user_id) === String(params[0])).map((m) => ({ muted_id: m.muted_id })) };
    }

    if (/^\s*SELECT\s+(?:1|id)\s+FROM\s+user_blocks\b/i.test(s)) {
      if (/\bOR\b/i.test(s)) {
        const hit = isBlockedBetween(params[0], params[1]);
        return { rows: hit ? [{ id: 1, '?column?': 1 }] : [] };
      }
      const hit = USER_BLOCKS.some((b) => String(b.blocker_id) === String(params[0]) && String(b.blocked_id) === String(params[1]));
      return { rows: hit ? [{ id: 1 }] : [] };
    }
    if (/^\s*SELECT\s+1\s+FROM\s+user_mutes\b/i.test(s)) {
      const hit = isMutedBy(params[0], params[1]);
      return { rows: hit ? [{ '?column?': 1 }] : [] };
    }
    if (/INSERT\s+INTO\s+user_blocks/i.test(s)) {
      if (!USER_BLOCKS.some((b) => String(b.blocker_id) === String(params[0]) && String(b.blocked_id) === String(params[1]))) {
        USER_BLOCKS.push({ blocker_id: params[0], blocked_id: params[1], created_at: new Date() });
      }
      return { rows: [] };
    }
    if (/DELETE\s+FROM\s+user_blocks/i.test(s)) {
      USER_BLOCKS = USER_BLOCKS.filter((b) => !(String(b.blocker_id) === String(params[0]) && String(b.blocked_id) === String(params[1])));
      return { rows: [] };
    }

    if (/^\s*SELECT\s+1\s+FROM\s+follows\b/i.test(s)) {
      const hit = FOLLOWS.some((f) => String(f.follower_id) === String(params[0]) && String(f.following_id) === String(params[1]));
      return { rows: hit ? [{ '?column?': 1 }] : [] };
    }

    if (/^\s*SELECT\s+following_id\s+FROM\s+follows\s+WHERE\s+follower_id/i.test(s)) {
      return { rows: FOLLOWS.filter((f) => String(f.follower_id) === String(params[0])).map((f) => ({ following_id: f.following_id })) };
    }

    if (/INSERT\s+INTO\s+follows/i.test(s)) {
      const exists = FOLLOWS.some((f) => String(f.follower_id) === String(params[0]) && String(f.following_id) === String(params[1]));
      if (exists) return { rows: [] };
      const row = { follower_id: params[0], following_id: params[1], created_at: new Date() };
      FOLLOWS.push(row);
      return { rows: [row] };
    }

    if (/DELETE\s+FROM\s+follows/i.test(s)) {
      const a = params[0];
      const b = params[1];
      const deleted = [];
      FOLLOWS = FOLLOWS.filter((f) => {
        const match = /\bOR\b/i.test(s)
          ? ((String(f.follower_id) === String(a) && String(f.following_id) === String(b)) ||
             (String(f.follower_id) === String(b) && String(f.following_id) === String(a)))
          : (String(f.follower_id) === String(a) && String(f.following_id) === String(b));
        if (match) deleted.push({ follower_id: f.follower_id });
        return !match;
      });
      return { rows: deleted };
    }

    if (/^\s*SELECT\s+\(\s*SELECT\s+COUNT\(\*\)\s+FROM\s+follows/i.test(s)) {
      const targetId = params[0];
      const followersCount = FOLLOWS.filter((f) => String(f.following_id) === String(targetId)).length;
      const followingCount = FOLLOWS.filter((f) => String(f.follower_id) === String(targetId)).length;
      return { rows: [{ followers_count: followersCount, following_count: followingCount }] };
    }

    // UPDATE users SET is_protected (settings.js PUT /api/settings/privacy)
    if (/^\s*UPDATE\s+users\s+SET[\s\S]*is_protected/i.test(s)) {
      const targetId = params[4];
      const u = USERS.find((x) => String(x.id) === String(targetId));
      if (!u) return { rows: [] };
      if (params[0] !== undefined && params[0] !== null) u.is_protected = Boolean(params[0]);
      return {
        rows: [{
          is_protected: u.is_protected,
          show_activity_status: true,
          allow_mentions: 'everyone',
          allow_dms: 'everyone',
        }],
      };
    }

    // Followers / following list
    if (/FROM\s+follows\s+f\s+INNER\s+JOIN\s+users\s+u\s+ON\s+u\.id\s*=\s*f\.follower_id/i.test(s)) {
      const targetId = Number(params[0]);
      const rows = FOLLOWS.filter((f) => Number(f.following_id) === targetId).map((f) => {
        const u = USERS.find((x) => x.id === f.follower_id);
        return { id: u.id, name: u.name, username: u.username, profilePic: u.profile_pic };
      });
      return { rows };
    }
    if (/FROM\s+follows\s+f\s+INNER\s+JOIN\s+users\s+u\s+ON\s+u\.id\s*=\s*f\.following_id/i.test(s)) {
      const sourceId = Number(params[0]);
      const rows = FOLLOWS.filter((f) => Number(f.follower_id) === sourceId).map((f) => {
        const u = USERS.find((x) => x.id === f.following_id);
        return { id: u.id, name: u.name, username: u.username, profilePic: u.profile_pic };
      });
      return { rows };
    }

    // Comments
    if (/FROM\s+comments\s+c/i.test(s) && /WHERE\s+c\.post_id\s*=/i.test(s)) {
      const pid = Number(params[0]);
      return { rows: COMMENTS.filter((c) => c.post_id === pid) };
    }

    // Respect/Comment/Share writes (when write guard allows through)
    if (/^\s*INSERT\s+INTO\s+(respects|comments|shares)\b/i.test(s)) {
      return { rows: [{ id: 9001, user_id: params[0], text: params[2], created_at: new Date(), parent_comment_id: null }] };
    }
    if (/^\s*UPDATE\s+posts\s+SET\s+(total_respects|comment_count|share_count)/i.test(s)) {
      return { rows: [{ total_respects: 43, comment_count: 6, share_count: 3 }] };
    }

    // Media routes
    if (/FROM\s+media\b/i.test(s)) {
      const isCount = /COUNT\(\*\)/i.test(s);
      const viewerId = params[1] ?? null;
      let matching = [];
      if (/WHERE\s+m\.id\s*=\s*\$1|WHERE\s+id\s*=\s*\$1/i.test(s)) {
        matching = MEDIA.filter((m) => String(m.id) === String(params[0]));
      } else {
        matching = MEDIA.filter((m) => String(m.user_id) === String(params[0]));
      }
      matching = matching.filter((m) => isViewerAllowedForRowSql(s, m.user_id, viewerId));
      if (isCount) return { rows: [{ count: String(matching.length) }] };
      return { rows: matching };
    }

    // Bookmarks / saved_posts / respects / activity (only when main FROM table is one of these)
    if (
      /^\s*SELECT[\s\S]*?\bFROM\s+(bookmarks\s+b|saved_posts\s+sp|respects\s+r|comments\s+c\s+JOIN\s+posts)\b/i.test(s) &&
      !/\bFROM\s+posts\s+p\b/i.test(s)
    ) {
      const viewerId = params[0];
      const filtersDeleted = /p\.is_deleted\s*=\s*false|p\.is_deleted\s+IS\s+NOT\s+TRUE/i.test(s);
      const rows = POSTS.filter((p) => {
        if (filtersDeleted && p.is_deleted) return false;
        if (isMutedBy(viewerId, p.user_id) || isBlockedBetween(viewerId, p.user_id)) return false;
        return isViewerAllowedForRowSql(s, p.user_id, viewerId, p.is_private);
      }).map((p) => ({
        ...p,
        user_name: p.creator_name,
        user_avatar: p.creator_avatar,
        creatorUsername: p.creator_username,
        creatorName: p.creator_name,
        creatorProfilePic: p.creator_avatar,
        post_id: p.id,
        content: p.caption,
        post_author: p.creator_username,
      }));
      return { rows };
    }

    // Engagement stats/:postId
    if (/FROM\s+posts\s+WHERE\s+id\s*=\s*\$1/i.test(s) && /total_respects/i.test(s)) {
      const post = POSTS.find((p) => p.id === Number(params[0]));
      if (!post) return { rows: [] };
      return { rows: [{ views: post.watch_count, total_respects: post.total_respects, comments: post.comment_count, shares: post.share_count, last_updated: post.updated_at }] };
    }

    // Engagement audio/:audioId/reels
    if (/FROM\s+posts[\s\S]*WHERE\s+(audio_id|audio_name)/i.test(s)) {
      const viewerId = params.length >= 2 ? params[1] : null;
      const rows = POSTS.filter((p) => isViewerAllowedForRowSql(s, p.user_id, viewerId, p.is_private));
      return { rows };
    }

    // Engagement badge/:userId
    if (/u\.current_badge/i.test(s) && /GROUP\s+BY\s+u\.id/i.test(s)) {
      const u = USERS.find((x) => x.id === Number(params[0]));
      if (!u) return { rows: [] };
      return { rows: [{ id: u.id, name: u.name, username: u.username, current_badge: u.current_badge || 'Legend', total_respects: 42 }] };
    }

    // Discover creators
    if (/\bFROM\s+users\s+u\b[\s\S]*\bLEFT\s+JOIN\b[\s\S]*\bORDER\s+BY/i.test(s)) {
      const viewerId = params[0];
      const rows = USERS.filter((u) => {
        if (viewerId != null && String(u.id) === String(viewerId)) return false;
        if (/u\.account_status\s*=\s*'ACTIVE'/i.test(s) && u.account_status !== 'ACTIVE') return false;
        if (/\buser_blocks\b/i.test(s) && isBlockedBetween(viewerId, u.id)) return false;
        if (/\buser_mutes\b/i.test(s) && isMutedBy(viewerId, u.id)) return false;
        if (!isViewerAllowedForRowSql(s, u.id, viewerId)) return false;
        return true;
      }).map((u) => ({
        ...u,
        avatar_url: u.profile_pic,
        follower_count: FOLLOWS.filter((f) => String(f.following_id) === String(u.id)).length,
        post_count: POSTS.filter((p) => String(p.user_id) === String(u.id) && !p.is_deleted).length,
      }));
      return { rows };
    }

    // User lookup queries (handle user/:id and user/username/:username even when SELECT includes a posts total_respects subquery)
    if (
      /WHERE\s+firebase_uid/i.test(s) ||
      /AS\s+total_respects[\s\S]*?\bFROM\s+users\s+u\b/i.test(s) ||
      (/\bFROM\s+users\b/i.test(s) && !/\bFROM\s+posts\b/i.test(s))
    ) {
      if (/WHERE\s+firebase_uid/i.test(s)) {
        const u = USERS.find((x) => x.firebase_uid === params[0]);
        return { rows: u ? [{ id: u.id, role: u.role, account_status: u.account_status }] : [] };
      }
      if (/WHERE\s+u\.id\s*=\s*\$1|WHERE\s+id\s*=\s*\$1/i.test(s)) {
        const u = USERS.find((x) => String(x.id) === String(params[0]));
        if (!u) return { rows: [] };
        const followersCount = FOLLOWS.filter((f) => String(f.following_id) === String(u.id)).length;
        const followingCount = FOLLOWS.filter((f) => String(f.follower_id) === String(u.id)).length;
        return { rows: [{ ...u, followers_count: followersCount, following_count: followingCount, total_respects: 42 }] };
      }
      if (/LOWER\(u?\.?username\)\s*=\s*LOWER/i.test(s)) {
        const u = USERS.find((x) => x.username.toLowerCase() === String(params[0]).toLowerCase());
        if (!u) return { rows: [] };
        const followersCount = FOLLOWS.filter((f) => String(f.following_id) === String(u.id)).length;
        const followingCount = FOLLOWS.filter((f) => String(f.follower_id) === String(u.id)).length;
        return { rows: [{ ...u, followers_count: followersCount, following_count: followingCount, total_respects: 42 }] };
      }

      // Search users / suggestions / niches / sitemap
      const viewerId = /search\/users|SELECT\s+id,\s*name,\s*username[\s\S]*FROM\s+users/i.test(s)
        ? params[1]
        : null;
      const rows = USERS.filter((u) => {
        if (/id\s*!=\s*\$\d/i.test(s) && String(u.id) === String(viewerId)) return false;
        if (/\buser_blocks\b/i.test(s) && viewerId != null && isBlockedBetween(viewerId, u.id)) return false;
        if (/\buser_mutes\b/i.test(s) && viewerId != null && isMutedBy(viewerId, u.id)) return false;
        if (!isViewerAllowedForRowSql(s, u.id, viewerId)) return false;
        if (/\bILIKE\b/i.test(s) && typeof params[0] === 'string') {
          const needle = params[0].replace(/%/g, '').toLowerCase();
          if (!u.name.toLowerCase().includes(needle) && !u.username.toLowerCase().includes(needle)) return false;
        }
        return true;
      }).map((u) => ({
        ...u,
        avatar_url: u.profile_pic,
        is_following: viewerId != null && FOLLOWS.some((f) => String(f.follower_id) === String(viewerId) && String(f.following_id) === String(u.id)),
        follower_count: FOLLOWS.filter((f) => String(f.following_id) === String(u.id)).length,
        post_count: POSTS.filter((p) => String(p.user_id) === String(u.id) && !p.is_deleted).length,
      }));
      return { rows };
    }

    // Generic posts queries
    if (/\bFROM\s+posts\b/i.test(s)) {
      const isCount = /COUNT\(DISTINCT\s+p\.id\)/i.test(s);
      const isUnnestTags = /FROM\s+posts\s+p,\s*unnest/i.test(s);
      const isGroupCreators = /GROUP\s+BY\s+u\.id,\s*u\.username/i.test(s);

      let viewerId = null;
      if (/COALESCE\(p\.user_id,\s*p\.creator_id\)\s*=\s*\$1|WHERE\s+p\.id\s*=\s*\$1/i.test(s)) {
        viewerId = params[1] ?? null;
      } else if (/\bILIKE\s+\$1\b/i.test(s)) {
        viewerId = params[1] ?? null;
      } else if (/WHERE\s+p\.id\s*=\s*\$1/i.test(s)) {
        viewerId = params[1] ?? null;
      } else if (/u\.id\s*=\s*\$1|follower_id\s*=\s*\$1|p\.user_id\s*<>\s*\$1|blocker_id\s*=\s*\$1/i.test(s)) {
        viewerId = params[0] ?? null;
      } else {
        viewerId = CURRENT_REQ_VIEWER_HINT;
      }

      const matching = POSTS.filter((p) => {
        if (/p\.is_deleted\s*=\s*false|p\.is_deleted\s+IS\s+NOT\s+TRUE/i.test(s) && p.is_deleted) return false;
        if (/\bWHERE\s+p\.id\s*=\s*\$1\b/i.test(s) && String(p.id) !== String(params[0])) return false;
        if (/\bp\.user_id\s*<>\s*\$1\b/i.test(s) && String(p.user_id) === String(params[0])) return false;
        if (/(?:\bCOALESCE\(p\.user_id,\s*p\.creator_id\)|\bp\.user_id)\s*=\s*\$1\b/i.test(s) && String(p.user_id) !== String(params[0])) return false;
        if (/\buser_blocks\b/i.test(s) && !isPrivilegedSql(s) && isBlockedBetween(viewerId, p.user_id)) return false;
        if (/\buser_mutes\b/i.test(s) && !isPrivilegedSql(s) && isMutedBy(viewerId, p.user_id)) return false;
        if (!isViewerAllowedForRowSql(s, p.user_id, viewerId, p.is_private)) return false;
        return true;
      });

      if (isCount) {
        return { rows: [{ post_count: matching.length, total_views: matching.length * 100, total_respects: matching.length * 42 }] };
      }
      if (isUnnestTags) {
        return { rows: [] };
      }
      if (isGroupCreators) {
        return {
          rows: matching.map((p) => {
            const u = USERS.find((x) => x.id === p.user_id);
            return {
              id: u.id,
              username: u.username,
              display_name: u.name,
              avatar_url: u.profile_pic,
              identity_level: u.identity_level,
              post_count: 1,
              is_following: false,
            };
          }),
        };
      }
      return {
        rows: matching.map((p) => {
          const u = USERS.find((x) => x.id === p.user_id);
          return {
            ...p,
            owner_id: p.user_id,
            target_user_id: u?.id ?? p.user_id,
            creatorId: p.user_id,
            creatorName: p.creator_name,
            videoUrl: p.video_url,
            imageUrl: p.image_url,
            totalRespects: p.total_respects,
            comments: p.comment_count,
            shares: p.share_count,
            saves: p.save_count,
            watchCount: p.watch_count,
            createdAt: p.created_at,
            is_protected: u?.is_protected,
            creator_is_protected: u?.is_protected,
            account_status: u?.account_status,
            creator_account_status: u?.account_status,
            post_owner_id: p.user_id,
          };
        }),
      };
    }

    return { rows: [] };
  },
  async connect() {
    return {
      query: this.query.bind(this),
      release() {},
    };
  },
};

// ── Stub infra BEFORE loading real Drandee backend modules ───────────────────
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('config/database') || request === '../config/database' || request === './config/database') {
    return { pool: mockPool };
  }
  if (request.endsWith('config/firebase') || request === '../config/firebase' || request === './config/firebase') {
    return {
      getAuth: () => ({
        verifyIdToken: async (tok) => {
          const entry = TOKENS[tok];
          if (entry) return { uid: entry.uid };
          throw new Error('invalid token');
        },
      }),
    };
  }
  if (request.endsWith('middleware/auth') || request === '../middleware/auth' || request === './middleware/auth') {
    return (req, res, next) => {
      const authHeader = req.headers?.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }
      const tok = authHeader.slice(7).trim();
      const entry = TOKENS[tok];
      if (!entry) {
        return res.status(401).json({ success: false, error: 'Authentication invalid' });
      }
      req.auth = {
        userId: entry.userId,
        firebaseUid: entry.uid,
        role: entry.role,
        accountStatus: entry.accountStatus,
      };
      CURRENT_REQ_VIEWER_HINT = entry.userId;
      next();
    };
  }
  if (request.endsWith('utils/engagementVelocity') || request === '../utils/engagementVelocity') {
    return {
      trackAction: async () => {},
      getVelocity: async () => 1.0,
    };
  }
  if (request.endsWith('utils/antiBot') || request === '../utils/antiBot') {
    return {
      checkCooldown: async () => true,
      checkSecurityLock: async () => false,
      recordSecurityAnomaly: async () => {},
    };
  }
  if (request.endsWith('utils/notify') || request === '../utils/notify') {
    return { sendNotification: async () => {} };
  }
  if (request === 'bullmq') {
    return { Queue: class { async add() {} } };
  }
  if (request === 'ioredis') {
    return class { async quit() {} on() {} };
  }
  return origLoad.apply(this, arguments);
};

const app = require(path.join(BACKEND_ROOT, 'app'));
app.set('db', mockPool);
const visibility = require(path.join(BACKEND_ROOT, 'utils', 'visibility'));

function request(server, method, reqPath, { token = 'stranger-token', body = null, headers = {} } = {}) {
  const port = server.address().port;
  CURRENT_REQ_VIEWER_HINT = token && TOKENS[token] ? TOKENS[token].userId : null;
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (token) reqHeaders.authorization = `Bearer ${token}`;
    if (body !== null) reqHeaders['Content-Type'] = 'application/json';
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers: reqHeaders }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, text: data, json });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

function assertPrivateNoStoreHeaders(r, label) {
  const cc = String(r.headers['cache-control'] || '').toLowerCase();
  const vary = String(r.headers['vary'] || '').toLowerCase();
  assert(cc.includes('private') && cc.includes('no-store'), `${label}: expected Cache-Control private, no-store, got "${r.headers['cache-control']}"`);
  assert(vary.includes('authorization'), `${label}: expected Vary Authorization, got "${r.headers['vary']}"`);
}

(async () => {
  resetState();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const results = [];
  async function check(name, fn) {
    try {
      await fn();
      results.push({ name, status: 'PASS' });
    } catch (err) {
      results.push({ name, status: 'FAIL', detail: err.message });
    }
  }

  try {
    // ── A. visibility.js unit tests ──────────────────────────────────────────
    await check('UNIT visibility.js: buildVisibilityPredicate handles anon, null, owner/follower, privileged', async () => {
      const anonSql = visibility.buildVisibilityPredicate({ viewerParam: null });
      assert(!/follows/i.test(anonSql) && /\bis_protected\b/i.test(anonSql));
      const viewerSql = visibility.buildVisibilityPredicate({ viewerParam: '$2' });
      assert(/\$2::int IS NOT NULL/.test(viewerSql) && /f_priv\.follower_id = \$2::int/.test(viewerSql));
      assert.strictEqual(visibility.buildVisibilityPredicate({ isPrivileged: true }), '(1 = 1)');
    });

    await check('UNIT visibility.js: normal viewer NEVER gets privileged bypass; only getPrivilegedReviewViewer reads verified req.auth.role', async () => {
      resetState();
      const spoofedAdminReq = {
        auth: { userId: STRANGER_ID, role: 'user', accountStatus: 'ACTIVE' },
        headers: { 'x-role': 'ADMIN', 'x-admin': 'true' },
        query: { role: 'ADMIN' },
        body: { role: 'ADMIN', isAdmin: true },
      };
      assert.strictEqual(visibility.getViewerFromReq(spoofedAdminReq).isPrivileged, false);
      assert.strictEqual(visibility.getPrivilegedReviewViewer(spoofedAdminReq).isPrivileged, false);

      const realAdminReq = {
        auth: { userId: ADMIN_ID, role: 'ADMIN', accountStatus: 'ACTIVE' },
      };
      assert.strictEqual(visibility.getViewerFromReq(realAdminReq).isPrivileged, false);
      assert.strictEqual(visibility.getPrivilegedReviewViewer(realAdminReq).isPrivileged, true);

      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, null, PROTECTED_ID)).allowed, false);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, { userId: null, role: null }, PROTECTED_ID)).allowed, false);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, STRANGER_ID, PROTECTED_ID)).allowed, false);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, { userId: ADMIN_ID, role: 'ADMIN' }, PROTECTED_ID)).allowed, false);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, { userId: ADMIN_ID, role: 'ADMIN', isPrivileged: true }, PROTECTED_ID)).allowed, true);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, FOLLOWER_ID, PROTECTED_ID)).allowed, true);
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, PROTECTED_ID, PROTECTED_ID)).allowed, true);
      const blockedRes = await visibility.canViewerSeeUser(mockPool, BLOCKED_ID, PROTECTED_ID, { checkBlocks: true });
      assert.strictEqual(blockedRes.allowed, false);
      assert.strictEqual(blockedRes.reason, 'blocked');
      assert.strictEqual((await visibility.canViewerSeeUser(mockPool, STRANGER_ID, PUBLIC_USER_ID)).allowed, true);
    });

    // ── B. 4 existing controls ───────────────────────────────────────────────
    await check('CTRL PASS: GET /api/hashtags/tamil/posts hides protected post from stranger', async () => {
      resetState();
      const r = await request(server, 'GET', '/api/hashtags/tamil/posts', { token: null });
      assert.strictEqual(r.status, 200);
      const ids = (r.json.posts || []).map((p) => p.id);
      assert(!ids.includes(PROTECTED_POST_ID));
      assert(ids.includes(PUBLIC_POST_ID));
    });

    await check('CTRL PASS: GET /api/audio/post/501 hides protected post from stranger', async () => {
      const r = await request(server, 'GET', `/api/audio/post/${PROTECTED_POST_ID}`, { token: null });
      assert.strictEqual(r.status, 404);
    });

    await check('CTRL PASS: GET /v/501 hides protected post share preview', async () => {
      const r = await request(server, 'GET', `/v/${PROTECTED_POST_ID}`, { token: null });
      assert.strictEqual(r.status, 200);
      assert(!r.text.includes('Confidential post'));
    });

    await check('CTRL PASS: GET /u/secret_creator SEO sets noindex', async () => {
      const r = await request(server, 'GET', '/u/secret_creator', { token: null });
      assert.strictEqual(r.status, 200);
      assert(r.text.includes('noindex'));
    });

    // ── C. All 21 enforcement proof cases ────────────────────────────────────
    await check('1. GET /api/home/feed?mode=for_you hides protected post from stranger (+ headers)', async () => {
      const r = await request(server, 'GET', '/api/home/feed?mode=for_you', { token: 'stranger-token' });
      assert.strictEqual(r.status, 200);
      assertPrivateNoStoreHeaders(r, 'home/feed for_you');
      const ids = (r.json?.data?.items || []).map((p) => p.id);
      assert(!ids.includes(PROTECTED_POST_ID), `Leaked protected post ${PROTECTED_POST_ID}`);
      assert(!ids.includes(PRIVATE_ONLY_POST_ID), 'Muted user post leaked');
      assert(ids.includes(PUBLIC_POST_ID), 'Public post missing');
    });

    await check('2. GET /api/home/feed?mode=local hides protected post from stranger', async () => {
      const r = await request(server, 'GET', '/api/home/feed?mode=local', { token: 'stranger-token' });
      assert.strictEqual(r.status, 200);
      const ids = (r.json?.data?.items || []).map((p) => p.id);
      assert(!ids.includes(PROTECTED_POST_ID));
      assert(ids.includes(PUBLIC_POST_ID));
    });

    await check('3. GET /api/feed hides protected post from stranger (+ headers)', async () => {
      const r = await request(server, 'GET', '/api/feed', { token: 'stranger-token' });
      assert.strictEqual(r.status, 200);
      assertPrivateNoStoreHeaders(r, '/api/feed');
      const ids = (r.json?.posts || []).map((p) => p.id);
      assert(!ids.includes(PROTECTED_POST_ID));
      assert(ids.includes(PUBLIC_POST_ID));
    });

    await check('4. GET /api/posts/:id rejects non-follower AND admin on normal route; allows follower & owner (+ headers)', async () => {
      const rStranger = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStranger, '/api/posts/:id');
      assert(rStranger.status === 403 || rStranger.status === 404);
      const rNull = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'null-user-token' });
      assert(rNull.status === 403 || rNull.status === 404);
      const rAdmin = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'admin-token' });
      assert(rAdmin.status === 403 || rAdmin.status === 404, 'Admin must NOT bypass on normal /api/posts/:id');
      const rFollower = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFollower.status, 200);
      const rOwner = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'owner-token' });
      assert.strictEqual(rOwner.status, 200);
      const rPublic = await request(server, 'GET', `/api/posts/${PUBLIC_POST_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rPublic.status, 200);
    });

    await check('5. GET /api/posts/user/:userId hides protected posts from anon/stranger/admin, allows follower (+ headers)', async () => {
      const rAnon = await request(server, 'GET', `/api/posts/user/${PROTECTED_ID}`, { token: null });
      assertPrivateNoStoreHeaders(rAnon, '/api/posts/user/:userId');
      assert(!(rAnon.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      const rStranger = await request(server, 'GET', `/api/posts/user/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert(!(rStranger.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      const rAdmin = await request(server, 'GET', `/api/posts/user/${PROTECTED_ID}`, { token: 'admin-token' });
      assert(!(rAdmin.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      const rFollower = await request(server, 'GET', `/api/posts/user/${PROTECTED_ID}`, { token: 'follower-token' });
      assert((rFollower.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
    });

    await check('6. GET /api/user/:id/posts hides protected posts from anon/stranger/mod, allows follower/owner (+ headers)', async () => {
      const rAnon = await request(server, 'GET', `/api/user/${PROTECTED_ID}/posts`, { token: null });
      assertPrivateNoStoreHeaders(rAnon, '/api/user/:id/posts');
      assert(!(rAnon.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      const rMod = await request(server, 'GET', `/api/user/${PROTECTED_ID}/posts`, { token: 'mod-token' });
      assert(!(rMod.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID), 'Moderator must NOT bypass on normal /:id/posts');
      const rFollower = await request(server, 'GET', `/api/user/${PROTECTED_ID}/posts`, { token: 'follower-token' });
      assert((rFollower.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
    });

    await check('ADMIN ISOLATION: admin blocked in feeds/profile, allowed ONLY on admin/report-review routes; header/query spoofing rejected', async () => {
      resetState();
      // Normal feed routes must NOT let ADMIN see protected posts
      const rHomeAdmin = await request(server, 'GET', '/api/home/feed?mode=for_you', { token: 'admin-token' });
      assert(!(rHomeAdmin.json?.data?.items || []).map((p) => p.id).includes(PROTECTED_POST_ID), 'Admin must NOT bypass in /api/home/feed');
      const rFeedAdmin = await request(server, 'GET', '/api/feed', { token: 'admin-token' });
      assert(!(rFeedAdmin.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID), 'Admin must NOT bypass in /api/feed');
      const rProfAdmin = await request(server, 'GET', `/api/user/${PROTECTED_ID}`, { token: 'admin-token' });
      assert.strictEqual(rProfAdmin.json.user.featuredPosts, undefined, 'Admin must see protected shell only on /api/user/:id');

      // Admin review route ALLOWS verified DB ADMIN/MODERATOR
      const rAdminReview = await request(server, 'GET', `/api/admin/posts/${PROTECTED_POST_ID}`, { token: 'admin-token' });
      assertPrivateNoStoreHeaders(rAdminReview, '/api/admin/posts/:id');
      assert.strictEqual(rAdminReview.status, 200);
      assert.strictEqual(rAdminReview.json.post.id, PROTECTED_POST_ID);

      const rModReview = await request(server, 'GET', `/api/admin/posts/${PROTECTED_POST_ID}`, { token: 'mod-token' });
      assert.strictEqual(rModReview.status, 200);

      const rAdminList = await request(server, 'GET', '/api/admin/posts', { token: 'admin-token' });
      assertPrivateNoStoreHeaders(rAdminList, '/api/admin/posts');
      assert.strictEqual(rAdminList.status, 200);

      // Spoofed headers/query/body on non-admin account must fail 403 on admin route and never bypass normal routes
      const rSpoofAdmin = await request(server, 'GET', `/api/admin/posts/${PROTECTED_POST_ID}?role=ADMIN`, {
        token: 'stranger-token',
        headers: { 'x-role': 'ADMIN', 'x-is-admin': 'true' },
      });
      assert.strictEqual(rSpoofAdmin.status, 403);
      const rSpoofPost = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}?role=ADMIN`, {
        token: 'stranger-token',
        headers: { 'x-role': 'ADMIN', 'x-is-admin': 'true' },
      });
      assert.strictEqual(rSpoofPost.status, 404);
    });

    await check('7. GET /api/user/:id returns protected shell only (name, avatar, username, bio, counts + isProtected/isFollowing/requestPending)', async () => {
      const rAnon = await request(server, 'GET', `/api/user/${PROTECTED_ID}`, { token: null });
      assert.strictEqual(rAnon.status, 200);
      assertPrivateNoStoreHeaders(rAnon, '/api/user/:id');
      const u = rAnon.json.user;
      assert.strictEqual(u.name, 'Private Creator');
      assert.strictEqual(u.username, 'secret_creator');
      assert.strictEqual(u.bio, 'Secret creator bio');
      assert(u.profilePic && u.profilePic.includes('secret-avatar.jpg'));
      assert.strictEqual(typeof u.followersCount, 'number');
      assert.strictEqual(typeof u.followingCount, 'number');
      assert.strictEqual(u.isProtected, true);
      assert.strictEqual(u.isFollowing, false);
      assert.strictEqual(u.requestPending, false);
      assert.strictEqual(u.totalRespects, undefined);
      assert.strictEqual(u.featuredPosts, undefined);
      assert.strictEqual(u.starFriends, undefined);
      assert.strictEqual(u.currentBadge, undefined);
      assert.strictEqual(u.niche, undefined);

      // Authenticated non-approved stranger also sees only shell (name, avatar, username, bio, counts)
      const rStr = await request(server, 'GET', `/api/user/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rStr.status, 200);
      assertPrivateNoStoreHeaders(rStr, '/api/user/:id (stranger)');
      assert.strictEqual(rStr.json.user.name, 'Private Creator');
      assert.strictEqual(rStr.json.user.username, 'secret_creator');
      assert.strictEqual(rStr.json.user.bio, 'Secret creator bio');
      assert(rStr.json.user.profilePic && rStr.json.user.profilePic.includes('secret-avatar.jpg'));
      assert.strictEqual(rStr.json.user.followersCount, 1);
      assert.strictEqual(rStr.json.user.followingCount, 0);
      assert.strictEqual(rStr.json.user.isProtected, true);
      assert.strictEqual(rStr.json.user.isFollowing, false);
      assert.strictEqual(rStr.json.user.featuredPosts, undefined);
      assert.strictEqual(rStr.json.user.starFriends, undefined);

      // Approved follower receives full non-owner profile
      const rFol = await request(server, 'GET', `/api/user/${PROTECTED_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFol.json.user.totalRespects, 42);
      assert.strictEqual(rFol.json.user.isFollowing, true);
      assert.deepStrictEqual(rFol.json.user.featuredPosts, [501]);

      // Blocked user gets 404
      const rBlk = await request(server, 'GET', `/api/user/${PROTECTED_ID}`, { token: 'blocked-token' });
      assert.strictEqual(rBlk.status, 404);
    });

    await check('8. GET /api/user/username/:username returns shell only for stranger, full for owner/follower (+ headers)', async () => {
      const rAnon = await request(server, 'GET', '/api/user/username/secret_creator', { token: null });
      assert.strictEqual(rAnon.status, 200);
      assertPrivateNoStoreHeaders(rAnon, '/api/user/username/:username');
      const u = rAnon.json.user;
      assert.strictEqual(u.bio, 'Secret creator bio');
      assert.strictEqual(u.isProtected, true);
      assert.strictEqual(u.isFollowing, false);
      assert.strictEqual(u.requestPending, false);
      assert.strictEqual(u.totalRespects, undefined);
      assert.strictEqual(u.featuredPosts, undefined);
      assert.strictEqual(u.starFriends, undefined);
      assert.strictEqual(u.city, undefined);

      const rOwn = await request(server, 'GET', '/api/user/username/secret_creator', { token: 'owner-token' });
      assert.strictEqual(rOwn.json.user.totalRespects, 42);
      assert.deepStrictEqual(rOwn.json.user.starFriends, [55]);
    });

    await check('9. GET /api/user/:id/followers hides protected followers list from anon/stranger/admin, allows follower/owner (+ headers)', async () => {
      const rAnon = await request(server, 'GET', `/api/user/${PROTECTED_ID}/followers`, { token: null });
      assertPrivateNoStoreHeaders(rAnon, '/api/user/:id/followers');
      assert.strictEqual(rAnon.status, 403);
      assert.strictEqual((rAnon.json?.followers || []).length, 0);
      const rStr = await request(server, 'GET', `/api/user/${PROTECTED_ID}/followers`, { token: 'stranger-token' });
      assert.strictEqual(rStr.status, 403);
      assert.strictEqual((rStr.json?.followers || []).length, 0);
      const rAdm = await request(server, 'GET', `/api/user/${PROTECTED_ID}/followers`, { token: 'admin-token' });
      assert.strictEqual(rAdm.status, 403);
      const rFol = await request(server, 'GET', `/api/user/${PROTECTED_ID}/followers`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
      assert.strictEqual(rFol.json.followers.length, 1);
      const rOwn = await request(server, 'GET', `/api/user/${PROTECTED_ID}/followers`, { token: 'owner-token' });
      assert.strictEqual(rOwn.status, 200);
      assert.strictEqual(rOwn.json.followers.length, 1);
    });

    await check('10. GET /api/user/:id/following hides protected following list from anon/stranger/admin (+ headers)', async () => {
      FOLLOWS.push({ follower_id: PROTECTED_ID, following_id: FOLLOWER_ID, created_at: new Date() });
      const rAnon = await request(server, 'GET', `/api/user/${PROTECTED_ID}/following`, { token: null });
      assertPrivateNoStoreHeaders(rAnon, '/api/user/:id/following');
      assert.strictEqual(rAnon.status, 403);
      assert.strictEqual((rAnon.json?.following || []).length, 0);
      const rStr = await request(server, 'GET', `/api/user/${PROTECTED_ID}/following`, { token: 'stranger-token' });
      assert.strictEqual(rStr.status, 403);
      assert.strictEqual((rStr.json?.following || []).length, 0);
      const rAdm = await request(server, 'GET', `/api/user/${PROTECTED_ID}/following`, { token: 'admin-token' });
      assert.strictEqual(rAdm.status, 403);
      const rFol = await request(server, 'GET', `/api/user/${PROTECTED_ID}/following`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
      assert.strictEqual(rFol.json.following.length, 1);
      const rOwn = await request(server, 'GET', `/api/user/${PROTECTED_ID}/following`, { token: 'owner-token' });
      assert.strictEqual(rOwn.status, 200);
      FOLLOWS.pop();
    });

    await check('11. GET /api/engagement/comments/:postId blocks comments of protected post for stranger, allows follower (+ headers)', async () => {
      const rStr = await request(server, 'GET', `/api/engagement/comments/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/engagement/comments/:postId');
      assert.strictEqual(rStr.status, 403);
      assert.strictEqual((rStr.json?.comments || []).length, 0);
      const rFol = await request(server, 'GET', `/api/engagement/comments/${PROTECTED_POST_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
      assert.strictEqual(rFol.json.comments.length, 1);
    });

    await check('12. GET /api/engagement/stats/:postId blocks stats of protected post for stranger, allows follower (+ headers)', async () => {
      const rStr = await request(server, 'GET', `/api/engagement/stats/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/engagement/stats/:postId');
      assert.strictEqual(rStr.status, 403);
      const rFol = await request(server, 'GET', `/api/engagement/stats/${PROTECTED_POST_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
      assert.strictEqual(rFol.json.totalRespects, 42);
    });

    await check('13. GET /api/engagement/audio/:audioId/reels excludes protected reels from stranger (+ headers)', async () => {
      const rStr = await request(server, 'GET', '/api/engagement/audio/77/reels', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/engagement/audio/:audioId/reels');
      const ids = (rStr.json?.reels || []).map((x) => x.id);
      assert(!ids.includes(PROTECTED_POST_ID));
      assert(ids.includes(PUBLIC_POST_ID));
    });

    await check('14. GET /api/engagement/badge/:userId hides protected badge/respects for stranger (+ headers)', async () => {
      const rStr = await request(server, 'GET', `/api/engagement/badge/${PROTECTED_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/engagement/badge/:userId');
      assert.strictEqual(rStr.status, 403);
      const rFol = await request(server, 'GET', `/api/engagement/badge/${PROTECTED_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
    });

    await check('15. GET /api/search/posts excludes protected posts from stranger (+ headers)', async () => {
      const rStr = await request(server, 'GET', '/api/search/posts?q=Confidential', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/search/posts');
      assert(!(rStr.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
    });

    await check('16. GET /api/search/users matches profile shell for unfollowed protected accounts (+ headers)', async () => {
      const rStr = await request(server, 'GET', '/api/search/users?q=secret', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/search/users');
      const u = (rStr.json?.users || []).find((x) => x.id === PROTECTED_ID);
      assert(
        u &&
        u.name === 'Private Creator' &&
        u.username === 'secret_creator' &&
        u.bio === 'Secret creator bio' &&
        u.isProtected === true &&
        u.isFollowing === false &&
        u.isVerified === undefined,
        `Unexpected search user shell: ${JSON.stringify(u)}`
      );
      const rFol = await request(server, 'GET', '/api/search/users?q=secret', { token: 'follower-token' });
      const uFol = (rFol.json?.users || []).find((x) => x.id === PROTECTED_ID);
      assert.strictEqual(uFol.bio, 'Secret creator bio');
      assert.strictEqual(uFol.isVerified, true);
      assert.strictEqual(uFol.isFollowing, true);
    });

    await check('17. GET /api/discover/creators excludes protected creators for stranger (+ headers)', async () => {
      const rStr = await request(server, 'GET', '/api/discover/creators', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/discover/creators');
      assert(!(rStr.json?.creators || []).find((x) => x.id === PROTECTED_ID));
      assert((rStr.json?.creators || []).find((x) => x.id === PUBLIC_USER_ID));
    });

    await check('18. GET /api/media/user/:userId & /api/media/:id block protected media for stranger, allow follower (+ headers)', async () => {
      const rStr = await request(server, 'GET', `/api/media/user/${PROTECTED_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/media/user/:userId');
      assert.strictEqual(rStr.status, 403);
      assert.strictEqual((rStr.json?.media || []).length, 0);
      const rSingle = await request(server, 'GET', '/api/media/media-501', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rSingle, '/api/media/:id');
      assert.strictEqual(rSingle.status, 404);
      const rFol = await request(server, 'GET', `/api/media/user/${PROTECTED_ID}`, { token: 'follower-token' });
      assert.strictEqual(rFol.status, 200);
      assert.strictEqual(rFol.json.media.length, 1);
    });

    await check('19. GET /api/bookmarks excludes unfollowed protected posts (+ headers)', async () => {
      const rStr = await request(server, 'GET', '/api/bookmarks', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStr, '/api/bookmarks');
      assert(!(rStr.json?.posts || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      assert((rStr.json?.posts || []).map((p) => p.id).includes(PUBLIC_POST_ID));
    });

    await check('20. GET /api/user/respected-videos & /api/activity/respects-given exclude unfollowed protected posts (+ headers)', async () => {
      const r1 = await request(server, 'GET', '/api/user/respected-videos', { token: 'stranger-token' });
      const r2 = await request(server, 'GET', '/api/activity/respects-given', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(r1, '/api/user/respected-videos');
      assertPrivateNoStoreHeaders(r2, '/api/activity/respects-given');
      assert(!(r1.json?.data || []).map((p) => p.id).includes(PROTECTED_POST_ID));
      assert(!(r2.json?.activity || []).map((p) => p.post_id).includes(PROTECTED_POST_ID));
    });

    await check('21. POST /api/user/follow/:id creates pending request (following:false, requestPending:true) + notification', async () => {
      resetState();
      const r = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert.strictEqual(r.status, 200);
      assertPrivateNoStoreHeaders(r, 'POST /follow/:id');
      assert.strictEqual(r.json.following, false);
      assert.strictEqual(r.json.requestPending, true);
      assert.strictEqual(FOLLOWS.some((f) => f.follower_id === STRANGER_ID && f.following_id === PROTECTED_ID), false);
      assert.strictEqual(FOLLOW_REQUESTS.filter((x) => x.requester_id === STRANGER_ID && x.status === 'pending').length, 1);
      assert.strictEqual(NOTIFICATIONS.some((n) => n.user_id === PROTECTED_ID && n.actor_id === STRANGER_ID && n.type === 'follow_request'), true);
    });

    // ── D. Write guards on engagement mutations ──────────────────────────────
    await check('WRITE GUARDS: stranger blocked on POST respect/comment/share for protected post, follower allowed', async () => {
      resetState();
      const r1 = await request(server, 'POST', `/api/engagement/respect/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      const r2 = await request(server, 'POST', `/api/engagement/comments/${PROTECTED_POST_ID}`, { token: 'stranger-token', body: { text: 'hi' } });
      const r3 = await request(server, 'POST', `/api/engagement/share/${PROTECTED_POST_ID}`, { token: 'stranger-token', body: { platform: 'copy' } });
      assert.strictEqual(r1.status, 403);
      assert.strictEqual(r2.status, 403);
      assert.strictEqual(r3.status, 403);
      assertPrivateNoStoreHeaders(r1, 'POST respect');

      const rf = await request(server, 'POST', `/api/engagement/respect/${PROTECTED_POST_ID}`, { token: 'follower-token' });
      assert.strictEqual(rf.status, 200);
    });

    // ── E. Full Follow-Request Lifecycle & Edge Cases ────────────────────────
    await check('LIFECYCLE: duplicate request, is-following, cancel, list owner-only, approve, remove follower', async () => {
      resetState();
      // 1. Existing follower stays approved
      const rExisting = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'follower-token' });
      assert.strictEqual(rExisting.json.following, true);

      // 2. Stranger requests + duplicate request idempotent
      const rReq1 = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      const notifBeforeDup = NOTIFICATIONS.length;
      const rReq2 = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rReq1.json.requestPending, true);
      assert.strictEqual(rReq2.json.requestPending, true);
      assert.strictEqual(NOTIFICATIONS.length, notifBeforeDup, 'Duplicate request must not resend notification');

      // 3. is-following reflects requestPending: true
      const rStatus = await request(server, 'GET', `/api/user/${PROTECTED_ID}/is-following`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rStatus, 'is-following');
      assert.strictEqual(rStatus.json.isFollowing, false);
      assert.strictEqual(rStatus.json.requestPending, true);

      // 4. Cancel pending request
      const rCancel = await request(server, 'DELETE', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rCancel, 'DELETE /follow/:id');
      assert.strictEqual(rCancel.json.requestPending, false);
      assert.strictEqual(rCancel.json.cancelledRequest, true);
      const rStatusAfterCancel = await request(server, 'GET', `/api/user/${PROTECTED_ID}/is-following`, { token: 'stranger-token' });
      assert.strictEqual(rStatusAfterCancel.json.requestPending, false);

      // 5. Re-request, verify owner inbox vs non-owner inbox, non-owner cannot approve, owner approves
      await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      const rInboxStranger = await request(server, 'GET', '/api/user/follow-requests', { token: 'stranger-token' });
      assertPrivateNoStoreHeaders(rInboxStranger, 'GET /follow-requests');
      assert.strictEqual(rInboxStranger.json.requests.length, 0);

      const rInboxOwner = await request(server, 'GET', '/api/user/follow-requests', { token: 'owner-token' });
      assert.strictEqual(rInboxOwner.json.requests.length, 1);
      const reqId = rInboxOwner.json.requests[0].id;

      const rApproveByStranger = await request(server, 'POST', `/api/user/follow-requests/${reqId}/approve`, { token: 'stranger-token' });
      assert.strictEqual(rApproveByStranger.status, 404);

      const rApproveByOwner = await request(server, 'POST', `/api/user/follow-requests/${reqId}/approve`, { token: 'owner-token' });
      assertPrivateNoStoreHeaders(rApproveByOwner, 'POST /approve');
      assert.strictEqual(rApproveByOwner.status, 200);
      assert.strictEqual(rApproveByOwner.json.approved, true);
      assert.strictEqual(
        NOTIFICATIONS.some((n) => n.user_id === STRANGER_ID && n.actor_id === PROTECTED_ID && n.type === 'follow_request_accepted' && n.message === 'accepted your follow request'),
        true
      );

      // Stranger now has access!
      const rPostNow = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rPostNow.status, 200);

      // 6. Owner removes follower -> access immediately revoked
      const rRemove = await request(server, 'DELETE', `/api/user/followers/${STRANGER_ID}`, { token: 'owner-token' });
      assertPrivateNoStoreHeaders(rRemove, 'DELETE /followers/:id');
      assert.strictEqual(rRemove.status, 200);
      assert.strictEqual(rRemove.json.removed, true);
      const rPostRevoked = await request(server, 'GET', `/api/posts/${PROTECTED_POST_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rPostRevoked.status, 404);
    });

    await check('LIFECYCLE: decline enforces 7-day cooldown (429 REQUEST_COOLDOWN), expires after 7d, and block removes follow & request', async () => {
      resetState();
      // Blocked user cannot request
      const rBlocked = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'blocked-token' });
      assert.strictEqual(rBlocked.status, 403);
      assert.strictEqual(FOLLOW_REQUESTS.length, 0);

      // Stranger sends request -> owner declines
      await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      const reqId = FOLLOW_REQUESTS[0].id;
      const rDec = await request(server, 'POST', `/api/user/follow-requests/${reqId}/decline`, { token: 'owner-token' });
      assertPrivateNoStoreHeaders(rDec, 'POST /decline');
      assert.strictEqual(rDec.status, 200);
      assert.strictEqual(rDec.json.declined, true);
      assert.strictEqual(FOLLOWS.some((f) => f.follower_id === STRANGER_ID && f.following_id === PROTECTED_ID), false);

      // Immediate re-request within 7 days is blocked with 429 REQUEST_COOLDOWN
      const rCooldown = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rCooldown.status, 429);
      assert.strictEqual(rCooldown.json.code, 'REQUEST_COOLDOWN');
      assert.strictEqual(rCooldown.json.requestPending, false);
      assert.strictEqual(FOLLOW_REQUESTS.some((r) => r.requester_id === STRANGER_ID && r.status === 'pending'), false);

      // Once 7-day cooldown has elapsed, re-request succeeds; blocking then removes BOTH follow and pending requests
      FOLLOW_REQUESTS[0].rejected_at = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      FOLLOW_REQUESTS[0].updated_at = FOLLOW_REQUESTS[0].rejected_at;
      const rReReq = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rReReq.status, 200);
      assert.strictEqual(rReReq.json.requestPending, true);
      assert.strictEqual(FOLLOW_REQUESTS.some((r) => r.requester_id === STRANGER_ID && r.status === 'pending'), true);

      const rBlkAction = await request(server, 'POST', `/api/engagement/block/${FOLLOWER_ID}`, { token: 'owner-token' });
      assert.strictEqual(rBlkAction.json.blocked, true);
      assert.strictEqual(FOLLOWS.some((f) => f.follower_id === FOLLOWER_ID && f.following_id === PROTECTED_ID), false);

      const rBlkStranger = await request(server, 'POST', `/api/engagement/block/${STRANGER_ID}`, { token: 'owner-token' });
      assert.strictEqual(rBlkStranger.json.blocked, true);
      assert.strictEqual(FOLLOW_REQUESTS.some((r) => r.requester_id === STRANGER_ID && r.target_id === PROTECTED_ID), false);
    });

    await check('LIFECYCLE: switching protected -> public deletes pending requests without auto-approving or notifying', async () => {
      resetState();
      const rReq = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'autoapprove-token' });
      assert.strictEqual(rReq.status, 200);
      assert.strictEqual(FOLLOW_REQUESTS.filter((r) => r.target_id === PROTECTED_ID && r.status === 'pending').length, 1);
      const followsBefore = FOLLOWS.length;
      const notifCountAfterReq = NOTIFICATIONS.length;

      const rPriv = await request(server, 'PUT', '/api/settings/privacy', {
        token: 'owner-token',
        body: { isPrivate: false },
      });
      assertPrivateNoStoreHeaders(rPriv, 'PUT /api/settings/privacy');
      assert.strictEqual(rPriv.status, 200);
      assert.strictEqual(rPriv.json.privacy.isPrivate, false);
      assert.strictEqual(rPriv.json.clearedPendingCount, 1);
      assert.strictEqual(rPriv.json.autoApprovedCount, undefined);
      assert.strictEqual(FOLLOW_REQUESTS.filter((r) => r.target_id === PROTECTED_ID && r.status === 'pending').length, 0);
      assert.strictEqual(FOLLOWS.length, followsBefore);
      assert.strictEqual(FOLLOWS.some((f) => f.follower_id === AUTOAPPROVE_ID && f.following_id === PROTECTED_ID), false);
      assert.strictEqual(NOTIFICATIONS.length, notifCountAfterReq);
      assert.strictEqual(
        NOTIFICATIONS.some((n) => n.user_id === AUTOAPPROVE_ID && n.actor_id === PROTECTED_ID && n.type === 'follow'),
        false
      );
    });

    await check('SETTINGS SAVEPOINT: PUT /api/settings/privacy succeeds updating is_protected=false when follow_requests table missing (42P01)', async () => {
      resetState();
      const followsBefore = FOLLOWS.length;
      SIMULATE_MISSING_FOLLOW_REQUESTS_TABLE = true;
      const rPriv = await request(server, 'PUT', '/api/settings/privacy', {
        token: 'owner-token',
        body: { isPrivate: false },
      });
      assert.strictEqual(rPriv.status, 200);
      assert.strictEqual(rPriv.json.success, true);
      assert.strictEqual(rPriv.json.privacy.isPrivate, false);
      assert.strictEqual(rPriv.json.clearedPendingCount, 0);
      assert.strictEqual(FOLLOWS.length, followsBefore);
      assert.strictEqual(USERS.find((u) => u.id === PROTECTED_ID).is_protected, false);
    });

    await check('REVERTED SIDE-BEHAVIOR REGRESSION: bookmarks/getPostById/discover/suggestions preserve pre-Stage-1 non-protected behavior', async () => {
      resetState();
      // 1. bookmarks: still returns non-protected DELETED_POST_ID (no extra p.is_deleted filter added)
      const rBm = await request(server, 'GET', '/api/bookmarks', { token: 'stranger-token' });
      const bmIds = (rBm.json?.posts || []).map((p) => p.id);
      assert(bmIds.includes(DELETED_POST_ID), 'bookmarks must keep pre-Stage-1 behavior for non-protected posts');
      assert(!bmIds.includes(PROTECTED_POST_ID));

      // 2. getPostById: blocked user on PUBLIC_POST_ID is NOT rejected by extra block/account_status clause (no regression to public posts)
      USER_BLOCKS.push({ blocker_id: PUBLIC_USER_ID, blocked_id: STRANGER_ID, created_at: new Date() });
      const rPubPost = await request(server, 'GET', `/api/posts/${PUBLIC_POST_ID}`, { token: 'stranger-token' });
      assert.strictEqual(rPubPost.status, 200);
      USER_BLOCKS.pop();

      // 3. discover/creators: preserves 3-type ordering & account_status = 'ACTIVE' while keeping muted user visible (no extra block/mute filter)
      const rDisc = await request(server, 'GET', '/api/discover/creators?type=emerging', { token: 'stranger-token' });
      const discIds = (rDisc.json?.creators || []).map((c) => c.id);
      assert(discIds.includes(PUBLIC_USER_ID));
      assert(discIds.includes(MUTED_ID), 'discover must not add extra mute filter outside private-account enforcement');
      assert(!discIds.includes(PROTECTED_ID));

      // 4. search/suggestions: keeps pre-Stage-1 suggestion behavior without added self/mute/block exclusions
      const rSug = await request(server, 'GET', '/api/search/suggestions?q=Muted', { token: 'stranger-token' });
      assert.strictEqual(rSug.status, 200);
      assert(rSug.json.suggestions.some((s) => s.subtext === '@muted_user'));
    });

    await check('FAIL-CLOSED: missing follow_requests migration (42P01) returns 503 and NEVER inserts into follows', async () => {
      resetState();
      SIMULATE_MISSING_FOLLOW_REQUESTS_TABLE = true;

      const rFollow = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'failclosed-token' });
      assert.strictEqual(rFollow.status, 503);
      assert.strictEqual(rFollow.json.following, false);
      assert.strictEqual(rFollow.json.requestPending, false);
      assert.strictEqual(FOLLOWS.some((f) => f.follower_id === FAILCLOSED_ID && f.following_id === PROTECTED_ID), false);

      const rList = await request(server, 'GET', '/api/user/follow-requests', { token: 'owner-token' });
      assert.strictEqual(rList.status, 503);
      const rApp = await request(server, 'POST', '/api/user/follow-requests/1/approve', { token: 'owner-token' });
      assert.strictEqual(rApp.status, 503);
      const rDec = await request(server, 'POST', '/api/user/follow-requests/1/decline', { token: 'owner-token' });
      assert.strictEqual(rDec.status, 503);
    });

    await check('PUBLIC & CACHE HEADERS: search/suggestions, search/posts, settings/privacy, saved/commented/respected + public account unaffected', async () => {
      resetState();
      const routes = [
        ['GET', `/api/user/respected-posts`, 'stranger-token'],
        ['GET', `/api/user/commented-posts`, 'stranger-token'],
        ['GET', `/api/user/commented-videos`, 'stranger-token'],
        ['GET', `/api/user/saved-posts`, 'stranger-token'],
        ['GET', `/api/user/saved-videos`, 'stranger-token'],
        ['GET', `/api/search/suggestions?q=sec`, 'stranger-token'],
        ['GET', `/api/activity/saved-posts`, 'stranger-token'],
        ['GET', `/api/activity/saved-videos`, 'stranger-token'],
        ['GET', `/api/settings/privacy`, 'owner-token'],
        ['GET', `/api/user/${PUBLIC_USER_ID}/posts`, null],
        ['GET', `/api/user/${PUBLIC_USER_ID}/followers`, null],
      ];
      for (const [m, p, tok] of routes) {
        const r = await request(server, m, p, { token: tok });
        assert.strictEqual(r.status, 200, `${m} ${p} failed with ${r.status}`);
        assertPrivateNoStoreHeaders(r, `${m} ${p}`);
      }
      const rPub = await request(server, 'GET', `/api/user/${PUBLIC_USER_ID}`, { token: null });
      assert.strictEqual(rPub.json.user.totalRespects, 42);
      assert.strictEqual(rPub.json.user.isProtected, false);
    });

    await check('RATE LIMITER: followRequestLimiter throttles >10 requests per 10 minutes per user with 429', async () => {
      resetState();
      let got429At = -1;
      for (let i = 1; i <= 12; i++) {
        const r = await request(server, 'POST', `/api/user/follow/${PROTECTED_ID}`, { token: 'burst-token' });
        if (r.status === 429) {
          got429At = i;
          break;
        }
      }
      assert.strictEqual(got429At, 11, `Expected 429 on 11th request (10 per 10m limit), got 429 at attempt ${got429At}`);
    });
  } finally {
    await new Promise((r) => server.close(r));
  }

  for (const res of results) {
    console.log(`${res.status} | ${res.name}${res.detail ? ' :: ' + res.detail : ''}`);
  }
  const failCount = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSUMMARY: passed=${results.length - failCount}/${results.length}, failed=${failCount}`);
  process.exit(failCount > 0 ? 1 : 0);
})();
