import { Injectable, Logger } from '@nestjs/common';
import { GeocodeResult, GeocodingCache, GeocodingProvider } from './geocoding.types';

const FOUND_TTL_SECONDS = 7 * 24 * 60 * 60; // village locations practically never change
const NOT_FOUND_TTL_SECONDS = 24 * 60 * 60; // retry unknown names once a day

/**
 * Geocoding with a cache in front of the provider.
 * Cache failures are logged and ignored, so Redis being down never breaks geocoding.
 * Provider failures (ExternalServiceError) are passed to the caller.
 */
@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);

  constructor(
    private readonly provider: GeocodingProvider,
    private readonly cache: GeocodingCache,
  ) {}

  async geocode(query: string): Promise<GeocodeResult | null> {
    const key = `geocode:v1:${query.trim().toLowerCase()}`;

    const cached = await this.safeGet(key);
    if (cached !== null) {
      return JSON.parse(cached) as GeocodeResult | null;
    }

    const result = await this.provider.geocode(query);
    await this.safeSet(key, JSON.stringify(result), result ? FOUND_TTL_SECONDS : NOT_FOUND_TTL_SECONDS);
    return result;
  }

  private async safeGet(key: string) {
    try {
      return await this.cache.get(key);
    } catch (error) {
      this.logger.warn(`Geocoding cache read failed: ${(error as Error).message}`);
      return null;
    }
  }

  private async safeSet(key: string, value: string, ttlSeconds: number) {
    try {
      await this.cache.set(key, value, ttlSeconds);
    } catch (error) {
      this.logger.warn(`Geocoding cache write failed: ${(error as Error).message}`);
    }
  }
}
