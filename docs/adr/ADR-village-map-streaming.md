# ADR: Streaming the village map as GeoJSON

- Status: Accepted
- Date: 2026-12-05
- Area: Villages, geography (member 2)
- Endpoint: `GET /api/v1/villages/geojson`

## Context

A map needs every village that has coordinates at once, so pagination does not fit. Reading
all rows and serializing one large object makes memory grow with the data, and the client
receives nothing until the whole response is built.

## Decision

1. **GeoJSON `FeatureCollection`** of points, `[longitude, latitude]`: map libraries and
   tools read it directly.
2. **Streamed** with `StreamableFile` from an async generator. Villages are read in batches
   of 500 using **keyset pagination** on the primary key, so a batch costs the same however
   far into the table it is, and the next batch is read only when the client is ready.
3. Visitors and contributors get public villages only; the rule is applied to every batch.
4. The first batch is read **before** the response starts, so a database failure is still a
   normal error response.
5. The route is registered before `villages/:id` (covered by an end-to-end test).

## Alternatives considered

- **Load everything, then respond.** Simpler and finishes sooner, but memory grows with the
  number of villages (it ran out of memory with a 64 MB heap at 100,000 villages).
- **Paginated GeoJSON.** Every map client would have to fetch and merge pages.
- **A database cursor in one transaction.** A consistent snapshot, but it holds a
  connection for as long as the slowest client takes to download.
- **PostGIS / vector tiles.** The right tool for very large maps; too much for this size.

## Consequences and trade-offs

- The first bytes arrive almost immediately and memory needs stay bounded.
- **Total time is longer** than loading everything (about 30 % at 100,000 villages),
  because there are many small queries (see the [measurements](../performance-bonus-features.md)).
- Batches are separate queries: a village created or hidden during a download may or may
  not appear. Each village appears at most once.
- A failure after the first batch cannot change the status code: the response is cut off
  and the JSON stays incomplete, so the client detects it when parsing.
- Query speed depends on up-to-date table statistics. Right after a large import, before
  autovacuum runs `ANALYZE`, batches are several times slower.
- No `Content-Length`, no caching, and no bounding-box filter yet.
