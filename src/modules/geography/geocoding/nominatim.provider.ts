import { Injectable, Logger } from '@nestjs/common';
import { ExternalServiceError, GeocodeResult, GeocodingProvider } from './geocoding.types';

interface NominatimHit {
  lat: string;
  lon: string;
  display_name: string;
}

/**
 * Nominatim (OpenStreetMap) geocoder.
 *
 * - Timeout: every request is aborted after GEOCODING_TIMEOUT_MS (default 3 s).
 * - Retry: only for timeouts, network errors, 429 and 5xx; at most 2 retries with
 *   exponential backoff. 4xx errors are not retried because repeating them cannot succeed.
 * - Rate limit: Nominatim's usage policy allows at most 1 request per second,
 *   so requests from this process are spaced at least 1.1 s apart.
 * - Nominatim requires an identifying User-Agent.
 */
@Injectable()
export class NominatimGeocodingProvider extends GeocodingProvider {
  private readonly logger = new Logger(NominatimGeocodingProvider.name);
  private readonly baseUrl = process.env.NOMINATIM_BASE_URL ?? 'https://nominatim.openstreetmap.org';
  private readonly userAgent =
    process.env.NOMINATIM_USER_AGENT ?? 'qaryati-student-project (university course)';
  private readonly timeoutMs = Number(process.env.GEOCODING_TIMEOUT_MS ?? 3000);
  private readonly maxRetries = 2;
  private readonly minIntervalMs = 1100;
  private nextAllowedAt = 0;

  async geocode(query: string): Promise<GeocodeResult | null> {
    const url = new URL('/search', this.baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'ps');

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.waitForRateLimit();
      try {
        const response = await fetch(url, {
          headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        if (response.ok) {
          return this.parse((await response.json()) as unknown);
        }
        if (response.status !== 429 && response.status < 500) {
          throw new ExternalServiceError(`Nominatim rejected the request (${response.status})`);
        }
        lastError = new Error(`Nominatim responded with ${response.status}`);
      } catch (error) {
        if (error instanceof ExternalServiceError) {
          throw error;
        }
        lastError = error; // timeout or network failure
      }

      if (attempt < this.maxRetries) {
        const delay = 500 * 2 ** attempt;
        this.logger.warn(`Geocoding attempt ${attempt + 1} failed, retrying in ${delay} ms`);
        await this.sleep(delay);
      }
    }

    throw new ExternalServiceError('Geocoding provider is unavailable', lastError);
  }

  private parse(body: unknown): GeocodeResult | null {
    if (!Array.isArray(body) || body.length === 0) {
      return null;
    }
    const hit = body[0] as NominatimHit;
    const latitude = Number(hit.lat);
    const longitude = Number(hit.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new ExternalServiceError('Nominatim returned invalid coordinates');
    }
    return { latitude, longitude, displayName: hit.display_name, provider: 'nominatim' };
  }

  private async waitForRateLimit() {
    const now = Date.now();
    const wait = Math.max(0, this.nextAllowedAt - now);
    this.nextAllowedAt = Math.max(now, this.nextAllowedAt) + this.minIntervalMs;
    if (wait > 0) {
      await this.sleep(wait);
    }
  }

  protected sleep(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}
