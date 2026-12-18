// Reverse-geocode approximate city & region via Nominatim without ever storing or returning coordinates

const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

export function buildReverseGeocodeUrl(lat, lon) {
  const safeLat = Number(lat).toFixed(4);
  const safeLon = Number(lon).toFixed(4);
  return `${NOMINATIM_REVERSE_URL}?format=jsonv2&lat=${encodeURIComponent(safeLat)}&lon=${encodeURIComponent(safeLon)}&zoom=10&addressdetails=1`;
}

export function extractCityRegion(nominatimPayload) {
  const addr = nominatimPayload?.address || {};
  const city = String(
    addr.city ||
    addr.town ||
    addr.village ||
    addr.suburb ||
    addr.county ||
    addr.state_district ||
    ''
  ).trim().slice(0, 50);
  const state = String(
    addr.state ||
    addr.region ||
    addr.province ||
    ''
  ).trim().slice(0, 50);
  return { city, state };
}

export function getBrowserPosition(geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : null, options = { timeout: 10000, maximumAge: 300000, enableHighAccuracy: false }) {
  return new Promise((resolve, reject) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const err = new Error('You appear to be offline. Connect to the internet to detect your city.');
      err.code = 'OFFLINE';
      reject(err);
      return;
    }
    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      const err = new Error('Location detection is not supported in this browser.');
      err.code = 'UNSUPPORTED';
      reject(err);
      return;
    }
    geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      (geoErr) => {
        const codeNum = geoErr?.code;
        const err = new Error(
          codeNum === 1
            ? 'Location permission denied. You can set your city anytime in Settings.'
            : codeNum === 3
              ? 'Location request timed out. Please try again.'
              : 'Could not determine your approximate location.'
        );
        err.code = codeNum === 1 ? 'PERMISSION_DENIED' : codeNum === 3 ? 'TIMEOUT' : 'POSITION_UNAVAILABLE';
        reject(err);
      },
      options
    );
  });
}

export async function detectApproximateCityRegion({ geolocation, fetchImpl = typeof window !== 'undefined' ? window.fetch.bind(window) : global.fetch } = {}) {
  const coords = await getBrowserPosition(geolocation);
  const res = await fetchImpl(buildReverseGeocodeUrl(coords.latitude, coords.longitude), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    const err = new Error('Could not look up your city right now. Please try again.');
    err.code = 'GEOCODE_FAILED';
    throw err;
  }
  const data = await res.json();
  const { city, state } = extractCityRegion(data);
  if (!city && !state) {
    const err = new Error('Could not determine your city or region from that location.');
    err.code = 'NO_CITY_FOUND';
    throw err;
  }
  return { city, state };
}
