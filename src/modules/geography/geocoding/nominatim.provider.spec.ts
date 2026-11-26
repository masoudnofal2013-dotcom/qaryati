import { ExternalServiceError } from './geocoding.types';
import { NominatimGeocodingProvider } from './nominatim.provider';

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe('NominatimGeocodingProvider', () => {
  let provider: NominatimGeocodingProvider;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    provider = new NominatimGeocodingProvider();
    // Skip real waiting (backoff and rate limit) so tests run instantly.
    jest.spyOn(provider as unknown as { sleep: () => Promise<void> }, 'sleep').mockResolvedValue();
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => jest.restoreAllMocks());

  it('returns the first result', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, [{ lat: '31.92', lon: '35.24', display_name: 'Beitin' }]),
    );
    await expect(provider.geocode('Beitin')).resolves.toEqual({
      latitude: 31.92,
      longitude: 35.24,
      displayName: 'Beitin',
      provider: 'nominatim',
    });
  });

  it('returns null when nothing is found', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));
    await expect(provider.geocode('nowhere')).resolves.toBeNull();
  });

  it('retries after a timeout and then succeeds', async () => {
    fetchMock
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockResolvedValueOnce(jsonResponse(200, [{ lat: '1', lon: '2', display_name: 'x' }]));

    await expect(provider.geocode('Beitin')).resolves.toMatchObject({ latitude: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after 3 attempts when the server keeps failing', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, {}));
    await expect(provider.geocode('Beitin')).rejects.toBeInstanceOf(ExternalServiceError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a 4xx error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, {}));
    await expect(provider.geocode('Beitin')).rejects.toBeInstanceOf(ExternalServiceError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends an identifying User-Agent and limits results to Palestine', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));
    await provider.geocode('Beitin');

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.searchParams.get('countrycodes')).toBe('ps');
    expect((init.headers as Record<string, string>)['User-Agent']).toBeTruthy();
  });
});
