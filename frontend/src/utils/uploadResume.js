export const UPLOAD_RESUME_PREFIX = 'drandee_upload:';
export const MAX_RESUME_SESSIONS = 2;

function getDefaultStorage() {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage || null;
  } catch {
    return null;
  }
}

export function getResumeStorageKey(checksum) {
  return `${UPLOAD_RESUME_PREFIX}${String(checksum || '').trim().toLowerCase()}`;
}

function listAllResumeEntries(storage) {
  const entries = [];
  if (!storage || typeof storage.length !== 'number') return entries;

  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && key.startsWith(UPLOAD_RESUME_PREFIX)) {
      keys.push(key);
    }
  }

  for (const key of keys) {
    try {
      const raw = storage.getItem(key);
      if (!raw) {
        storage.removeItem(key);
        continue;
      }
      const parsed = JSON.parse(raw);
      entries.push({ key, data: parsed });
    } catch {
      try {
        storage.removeItem(key);
      } catch {
        // ignore storage delete failures
      }
    }
  }
  return entries;
}

/**
 * Prunes expired resume keys and enforces the max 2 newest sessions cap.
 */
export function pruneUploadResumes({ now = Date.now(), storage = getDefaultStorage() } = {}) {
  if (!storage) return;
  const entries = listAllResumeEntries(storage);
  const valid = [];

  for (const entry of entries) {
    const d = entry.data;
    const expMs = d?.expiresAt ? Date.parse(d.expiresAt) : NaN;
    if (!d || d.v !== 1 || !d.publicId || !Number.isFinite(expMs) || expMs < now) {
      try {
        storage.removeItem(entry.key);
      } catch {
        // ignore storage error
      }
    } else {
      valid.push(entry);
    }
  }

  if (valid.length <= MAX_RESUME_SESSIONS) return;

  valid.sort((a, b) => {
    const tsA = Date.parse(a.data.updatedAt || a.data.createdAt || '') || 0;
    const tsB = Date.parse(b.data.updatedAt || b.data.createdAt || '') || 0;
    return tsB - tsA;
  });

  for (let i = MAX_RESUME_SESSIONS; i < valid.length; i += 1) {
    try {
      storage.removeItem(valid[i].key);
    } catch {
      // ignore storage error
    }
  }
}

/**
 * Loads a stored resume entry for `checksum` and validates sizeBytes, lastModified, and expiresAt.
 * Discards the entry automatically if any guard fails.
 */
export function loadUploadResume({
  checksum,
  sizeBytes,
  lastModified = null,
  now = Date.now(),
  storage = getDefaultStorage(),
} = {}) {
  if (!storage || !checksum) return null;
  const key = getResumeStorageKey(checksum);

  let parsed = null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    parsed = JSON.parse(raw);
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }

  const removeInvalid = () => {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  };

  if (!parsed || parsed.v !== 1 || !parsed.publicId) {
    return removeInvalid();
  }

  if (sizeBytes !== undefined && sizeBytes !== null && Number(parsed.sizeBytes) !== Number(sizeBytes)) {
    return removeInvalid();
  }

  if (
    lastModified !== undefined &&
    lastModified !== null &&
    Number(parsed.lastModified) !== Number(lastModified)
  ) {
    return removeInvalid();
  }

  const expMs = parsed.expiresAt ? Date.parse(parsed.expiresAt) : NaN;
  if (!Number.isFinite(expMs) || expMs < now) {
    return removeInvalid();
  }

  return parsed;
}

/**
 * Persists a resume session record under drandee_upload:<checksum>, keeping only the newest 2 sessions.
 */
export function saveUploadResume(record, { now = Date.now(), storage = getDefaultStorage() } = {}) {
  if (!storage || !record?.checksum || !record?.publicId) return null;
  const checksum = String(record.checksum).trim().toLowerCase();
  const key = getResumeStorageKey(checksum);

  let existingCreatedAt = null;
  try {
    const prevRaw = storage.getItem(key);
    if (prevRaw) {
      const prev = JSON.parse(prevRaw);
      if (prev?.createdAt) existingCreatedAt = prev.createdAt;
    }
  } catch {
    existingCreatedAt = null;
  }

  const nowIso = new Date(now).toISOString();
  const payload = {
    v: 1,
    publicId: String(record.publicId),
    fileName: String(record.fileName || ''),
    sizeBytes: Number(record.sizeBytes || 0),
    lastModified: record.lastModified != null ? Number(record.lastModified) : 0,
    mimeType: String(record.mimeType || ''),
    checksum,
    chunkSize: Number(record.chunkSize || 5242880),
    chunksTotal: Number(record.chunksTotal || 1),
    chunksDone: Array.isArray(record.chunksDone) ? record.chunksDone : [],
    mediaId: record.mediaId || null,
    createdAt: record.createdAt || existingCreatedAt || nowIso,
    updatedAt: nowIso,
    expiresAt: record.expiresAt || new Date(now + 24 * 60 * 60 * 1000).toISOString(),
  };

  try {
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Prune and retry once on quota exceeded
    pruneUploadResumes({ now, storage });
    try {
      storage.setItem(key, JSON.stringify(payload));
    } catch {
      return null;
    }
  }

  pruneUploadResumes({ now, storage });
  return payload;
}

export function removeUploadResume(checksum, { storage = getDefaultStorage() } = {}) {
  if (!storage || !checksum) return;
  try {
    storage.removeItem(getResumeStorageKey(checksum));
  } catch {
    // ignore storage removal failure
  }
}

export function listUploadResumes({ now = Date.now(), storage = getDefaultStorage() } = {}) {
  if (!storage) return [];
  pruneUploadResumes({ now, storage });
  const entries = listAllResumeEntries(storage);
  return entries
    .map((entry) => entry.data)
    .filter((d) => d && d.v === 1 && d.publicId)
    .sort((a, b) => {
      const tsA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const tsB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return tsB - tsA;
    })
    .map((d) => {
      const total = Math.max(1, Number(d.chunksTotal || 1));
      const doneCount = Array.isArray(d.chunksDone) ? d.chunksDone.length : Number(d.chunksDone || 0);
      const percent = Math.min(99, Math.max(0, Math.round((doneCount / total) * 100)));
      return { ...d, percent };
    });
}
