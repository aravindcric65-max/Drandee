/**
 * safeFetch — defensive JSON body parser for fetch() responses.
 * Reads raw text first so 204/empty responses, non-OK HTML error pages,
 * or proxy fallbacks never throw "Unexpected end of JSON input".
 */
export async function safeJson(response, fallback = null) {
  if (!response) return fallback;
  if (typeof response.text === 'function') {
    let text = '';
    try {
      text = await response.text();
    } catch {
      return fallback;
    }
    if (!text || !text.trim()) return fallback;
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  }
  if (typeof response.json === 'function') {
    try {
      const parsed = await response.json();
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}
