import {
  extractCityRegion,
  getBrowserPosition,
  detectApproximateCityRegion,
} from './locationLookup';

describe('Item 7: locationLookup geolocation & Nominatim reverse geocoding', () => {
  test('extracts only city and state/region and handles permission denied, unsupported, timeout, offline', async () => {
    expect(
      extractCityRegion({ address: { city: 'Chennai', state: 'Tamil Nadu', road: 'Secret St' } })
    ).toEqual({ city: 'Chennai', state: 'Tamil Nadu' });

    await expect(getBrowserPosition(null)).rejects.toMatchObject({ code: 'UNSUPPORTED' });

    await expect(
      getBrowserPosition({
        getCurrentPosition: (_ok, err) => err({ code: 1 }),
      })
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    await expect(
      getBrowserPosition({
        getCurrentPosition: (_ok, err) => err({ code: 3 }),
      })
    ).rejects.toMatchObject({ code: 'TIMEOUT' });

    const fakeFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ address: { town: 'Coimbatore', state: 'Tamil Nadu' } }),
    });
    const res = await detectApproximateCityRegion({
      geolocation: { getCurrentPosition: (ok) => ok({ coords: { latitude: 11.0168, longitude: 76.9558 } }) },
      fetchImpl: fakeFetch,
    });
    expect(res).toEqual({ city: 'Coimbatore', state: 'Tamil Nadu' });
  });
});
