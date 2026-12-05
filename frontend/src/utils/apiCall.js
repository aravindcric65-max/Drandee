/**
 * Shared authenticated fetch helper for settings and other pages.
 * Returns parsed JSON on success, { success: false, error: string } on failure.
 */
export async function apiCall(endpoint, method = 'GET', body = null) {
  try {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`/api${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
    });
    if (!res.ok) {
      let errBody = {};
      try { errBody = await res.json(); } catch (_) {}
      return { success: false, error: errBody.error || res.statusText || 'Request failed', status: res.status };
    }
    return res.json();
  } catch (err) {
    return { success: false, error: err.message || 'Network error' };
  }
}
