// Loaded by `npm run test:geocoding:live`. Turns on the opt-in live geocoding tests
// (real Nominatim and Redis) the same way on every shell, without `$env:` or `export`.
process.env.GEOCODING_LIVE_TEST = '1';
