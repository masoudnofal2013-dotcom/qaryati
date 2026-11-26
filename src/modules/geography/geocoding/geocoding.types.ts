export interface GeocodeResult {
  latitude: number;
  longitude: number;
  displayName: string;
  provider: string;
}

/**
 * Abstraction over any geocoding service. The rest of the app depends only on this
 * class, so replacing Nominatim (for example with OpenCage or Google) means writing
 * one new implementation and changing one line in GeographyModule.
 */
export abstract class GeocodingProvider {
  /** Returns the best match, or null when the provider has no result. */
  abstract geocode(query: string): Promise<GeocodeResult | null>;
}

/** Small key/value cache with expiry, so the cache backend can be swapped too. */
export abstract class GeocodingCache {
  abstract get(key: string): Promise<string | null>;
  abstract set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

/** Thrown when the external provider is down, times out, or rejects the request. */
export class ExternalServiceError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ExternalServiceError';
  }
}
