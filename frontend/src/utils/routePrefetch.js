import { scheduleIdleTask } from './idle';

const routeImporters = {
  '/feed': () => import('../pages/Home'),
  '/home': () => import('../pages/Home'),
  '/reels': () => import('../pages/Reels'),
  '/theatre': () => import('../pages/Theatre'),
  '/explore': () => import('../pages/Explore'),
  '/search': () => import('../pages/Search'),
  '/upload': () => import('../pages/Upload'),
  '/notifications': () => import('../pages/Notifications'),
  '/profile': () => import('../pages/Profile'),
  '/u': () => import('../pages/Profile'),
  '/post': () => import('../pages/PostDetail'),
  '/settings': () => import('../pages/Settings'),
};

const prefetchedPaths = new Set();

export function prefetchRoute(path) {
  if (!path || typeof path !== 'string') return;
  const clean = path.split('?')[0].split('#')[0];
  const base = clean === '/' ? '/' : `/${clean.split('/').filter(Boolean)[0] || ''}`;
  const importer = routeImporters[base];
  if (!importer || prefetchedPaths.has(base)) return;
  prefetchedPaths.add(base);
  try {
    const p = importer();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        prefetchedPaths.delete(base);
      });
    }
  } catch {
    prefetchedPaths.delete(base);
  }
}

export function schedulePrimaryRoutePrefetch(isAuthenticated = false) {
  const targets = isAuthenticated
    ? ['/feed', '/reels', '/notifications', '/search']
    : ['/explore', '/reels', '/search'];
  let cancelIdle = () => {};
  const runIdle = () => {
    cancelIdle = scheduleIdleTask(() => {
      targets.forEach((routePath) => prefetchRoute(routePath));
    }, 2500);
  };
  if (typeof window !== 'undefined' && document.readyState !== 'complete') {
    const onLoad = () => {
      window.removeEventListener('load', onLoad);
      runIdle();
    };
    window.addEventListener('load', onLoad, { once: true });
    return () => {
      window.removeEventListener('load', onLoad);
      cancelIdle();
    };
  }
  runIdle();
  return () => cancelIdle();
}
