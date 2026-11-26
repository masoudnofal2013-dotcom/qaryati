import { GeocodingService } from './geocoding.service';
import { ExternalServiceError, GeocodingCache, GeocodingProvider } from './geocoding.types';

describe('GeocodingService', () => {
  const result = { latitude: 31.92, longitude: 35.24, displayName: 'Beitin', provider: 'nominatim' };
  let provider: jest.Mocked<GeocodingProvider>;
  let cache: jest.Mocked<GeocodingCache>;
  let service: GeocodingService;

  beforeEach(() => {
    provider = { geocode: jest.fn() };
    cache = { get: jest.fn(), set: jest.fn() };
    service = new GeocodingService(provider, cache);
  });

  it('returns a cached result without calling the provider', async () => {
    cache.get.mockResolvedValue(JSON.stringify(result));
    await expect(service.geocode('Beitin')).resolves.toEqual(result);
    expect(provider.geocode).not.toHaveBeenCalled();
  });

  it('caches "not found" too, so unknown names do not hit the provider again', async () => {
    cache.get.mockResolvedValue(null);
    provider.geocode.mockResolvedValue(null);

    await service.geocode('nowhere');

    expect(cache.set).toHaveBeenCalledWith('geocode:v1:nowhere', 'null', 24 * 60 * 60);
  });

  it('still works when the cache is down', async () => {
    cache.get.mockRejectedValue(new Error('redis down'));
    cache.set.mockRejectedValue(new Error('redis down'));
    provider.geocode.mockResolvedValue(result);

    await expect(service.geocode('Beitin')).resolves.toEqual(result);
  });

  it('passes provider failures to the caller', async () => {
    cache.get.mockResolvedValue(null);
    provider.geocode.mockRejectedValue(new ExternalServiceError('down'));
    await expect(service.geocode('Beitin')).rejects.toBeInstanceOf(ExternalServiceError);
  });
});
