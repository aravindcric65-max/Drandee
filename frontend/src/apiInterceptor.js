import { auth } from './firebase/config';
import { onAuthStateChanged } from 'firebase/auth';

const originalFetch = window.fetch;

// Shared refresh promise — prevents concurrent 401s from each calling getIdToken(true) independently
let refreshPromise = null;

const GET_RETRY_DELAYS_MS = [400, 1000];
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

const sleepWithAbort = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    }
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });

// Wait for Firebase Auth to initialize
export const waitForAuth = () => {
  return new Promise((resolve) => {
    if (auth.currentUser) {
      resolve(auth.currentUser);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
};

/**
 * Drandee API Fetch Interceptor
 * - Attaches Firebase ID tokens to backend requests
 * - Retries idempotent GET requests with exponential backoff on 502/503/504 or transient network errors
 * - Respects AbortSignal and never retries mutations or client 4xx responses
 */
window.fetch = async (...args) => {
  let [resource, config] = args;

  const requestUrl =
    typeof resource === 'string'
      ? resource
      : resource instanceof Request
        ? resource.url
        : (resource && resource.href) ? resource.href : resource?.toString() || '';

  // Exclude Firebase Auth requests from interception completely
  const isFirebaseRequest = requestUrl.includes('identitytoolkit.googleapis.com') ||
                           requestUrl.includes('securetoken.googleapis.com') ||
                           requestUrl.includes('firebaseapp.com') ||
                           requestUrl.includes('accounts.google.com') ||
                           requestUrl.includes('googleapis.com');
  if (isFirebaseRequest) {
    return originalFetch(...args);
  }

  config = config ? { ...config } : {};

  // Determine whether this request targets the Drandee backend.
  // Matches: relative paths (/api/...), localhost dev URLs, same-host requests,
  // AND absolute requests to the configured API origin when REACT_APP_API_URL is set
  // (e.g. https://drandee.onrender.com when the env var is set in Vercel dashboard).
  const configuredApiOrigin = (() => {
    try {
      const raw = process.env.REACT_APP_API_URL;
      if (!raw) return null;
      return new URL(raw).origin;
    } catch {
      return null;
    }
  })();

  const isBackendRequest =
    requestUrl.startsWith('/') ||
    requestUrl.includes('localhost:5000') ||
    requestUrl.includes('localhost:3000') ||
    requestUrl.includes(window.location.host) ||
    (configuredApiOrigin !== null && requestUrl.startsWith(configuredApiOrigin));

  const method = String(config?.method || (resource instanceof Request ? resource.method : 'GET')).toUpperCase();
  const isIdempotentGet = method === 'GET' && !(resource instanceof Request);

  if (isBackendRequest) {
    let token = null;

    // Wait for auth to initialize
    const user = await waitForAuth();

    if (user) {
      try {
        token = await user.getIdToken();
      } catch (firstErr) {
        // First attempt failed (can happen immediately after redirect-based Google sign-in
        // while Firebase is still hydrating the session). Retry once with forceRefresh.
        try {
          token = await user.getIdToken(true);
        } catch (error) {
          console.error(`[API-DEBUG] ${method} ${requestUrl} - Token acquisition FAILED after refresh:`, error.code || error.message);
        }
      }
    }

    // Attach Authorization header
    if (token) {
      const headers = new Headers(config.headers || {});
      if (!headers.get('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      config.headers = headers;
    }
  }

  const maxAttempts = isIdempotentGet ? GET_RETRY_DELAYS_MS.length + 1 : 1;

  // Extracted outside the loop to avoid no-loop-func: handles 401 token refresh once per request
  async function refreshAndRetry() {
    const user = await waitForAuth();
    if (!user) return null;
    if (!refreshPromise) {
      refreshPromise = user.getIdToken(true).finally(() => {
        refreshPromise = null;
      });
    }
    const freshToken = await refreshPromise;
    if (!freshToken) return null;
    const retryHeaders = new Headers(config.headers || {});
    retryHeaders.set('Authorization', `Bearer ${freshToken}`);
    return originalFetch(resource, { ...config, headers: retryHeaders });
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await originalFetch(resource, config);

      // Retry idempotent GET on transient gateway/upstream errors if online and not aborted
      if (
        isIdempotentGet &&
        RETRYABLE_STATUSES.has(response.status) &&
        attempt < maxAttempts - 1 &&
        !config.signal?.aborted &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        await sleepWithAbort(GET_RETRY_DELAYS_MS[attempt], config.signal);
        continue;
      }

      // Handle 401 - retry once with fresh token
      if (response.status === 401 && isBackendRequest) {
        try {
          const retryResponse = await refreshAndRetry();
          if (retryResponse) return retryResponse;
        } catch (refreshError) {
          console.error('[API Auth] Token refresh failed:', refreshError);
          const isNetworkError = refreshError?.code === 'auth/network-request-failed' || refreshError?.message?.includes('network');
          if (isNetworkError) throw refreshError;
          if (!auth.currentUser) {
            if (window.location.pathname !== '/login') {
              window.location.href = '/login';
            }
            throw new Error('Authentication invalid or expired');
          }
          throw refreshError;
        }
      }

      return response;
    } catch (error) {
      if (error?.name === 'AbortError' || config.signal?.aborted) {
        throw error;
      }

      const isTransientNetwork = error?.name === 'TypeError' || error?.message === 'Failed to fetch';
      if (
        isIdempotentGet &&
        isTransientNetwork &&
        attempt < maxAttempts - 1 &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        await sleepWithAbort(GET_RETRY_DELAYS_MS[attempt], config.signal);
        continue;
      }

      console.error(`[API-DEBUG] ${method} ${requestUrl} - FETCH EXCEPTION:`, {
        name: error?.name,
        message: error?.message,
        code: error?.code,
        type: error?.constructor?.name
      });

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('You appear to be offline. Please check your internet connection.');
      }
      if (isTransientNetwork) {
        throw new Error('Unable to connect to the server. Please check that the backend is running.');
      }
      throw error;
    }
  }
};

export default window.fetch;
