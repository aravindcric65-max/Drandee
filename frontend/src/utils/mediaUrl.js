/**
 * resolveMediaUrl — converts any media path returned by the API
 * to an absolute URL the browser can fetch.
 *
 * Rules:
 *  1. null / undefined / '' → null
 *  2. Already absolute (http:// or https://) → unchanged
 *  3. Relative path → prepend window.location.origin
 *     (/uploads/* is proxied by Vercel → Render via vercel.json)
 */
export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
}
