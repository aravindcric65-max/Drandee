const activeLocks = new Set();

function syncDocumentLockState() {
  if (typeof document === 'undefined' || !document.body) return;
  if (activeLocks.size > 0) {
    document.body.classList.add('scroll-lock-active', 'upload-camera-locked');
    document.body.dataset.scrollLocks = Array.from(activeLocks).join(',');
  } else {
    document.body.classList.remove('scroll-lock-active', 'upload-camera-locked');
    delete document.body.dataset.scrollLocks;
  }
}

export function lockScroll(reason = 'modal') {
  const key = String(reason || 'modal').trim();
  if (!key) return;
  activeLocks.add(key);
  syncDocumentLockState();
}

export function unlockScroll(reason = 'modal') {
  const key = String(reason || 'modal').trim();
  if (!key) return;
  activeLocks.delete(key);
  syncDocumentLockState();
}

export function unlockAllScroll() {
  activeLocks.clear();
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.remove('scroll-lock-active', 'upload-camera-locked', 'upload-scroll-enabled');
    delete document.body.dataset.scrollLocks;
  }
}

export function getActiveScrollLocks() {
  return Array.from(activeLocks);
}

export function isScrollLocked(reason) {
  if (reason) return activeLocks.has(String(reason));
  return activeLocks.size > 0;
}
