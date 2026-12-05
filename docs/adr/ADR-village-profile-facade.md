# ADR: One request for the village page (Facade)

- Status: Accepted
- Date: 2026-12-05
- Area: Villages (member 2)
- Endpoint: `GET /api/v1/villages/{id}/profile`

## Context

Showing one village needs seven requests: the village (with names and nearby places),
population, historical events, landmarks, heritage items, economic activities and public
facilities. Each request pays for its own round trip, rate-limit check and, with a token,
user lookup. Each section also has its own visibility rules, including review fields that
must be removed from population records for visitors.

## Decision

1. A **Facade** module, `village-profile`, composes the existing services. It reads no
   content table itself, so every visibility rule stays in the module that owns the data.
2. The village is read first and decides the 404. The six sections are then read **in
   parallel**.
3. Each section holds at most **10 items plus the total**. Population holds the 10 most
   recent years, newest first. More pages stay on the single-resource endpoints.
4. The facade sits above the content modules: it depends on them and none depends on it.
   Their only change is exporting their service.

## Alternatives considered

- **Query all tables directly in the new module.** Fewer queries, but it copies seven sets
  of visibility rules; one forgotten filter would leak unverified data. Rejected.
- **One large raw SQL query with JSON aggregation.** Fastest on paper, same duplication
  problem, and hard to maintain. Rejected.
- **`?include=` on `GET /villages/{id}`.** Mixes two responses in one endpoint and makes
  the village module depend on every content module. Rejected.
- **GraphQL.** Solves the general problem, but adds a second API style to the project.

## Consequences and trade-offs

- One round trip instead of seven, one rate-limit unit instead of seven.
- The database does about the **same work**: the gain is in round trips and request
  overhead, not in queries. On localhost it is no faster than seven requests sent in
  parallel by a visitor (see the [measurements](../performance-bonus-features.md)).
- One profile request uses several database connections at once.
- The sections are separate queries, not one snapshot: a write in between may show in one
  section and not another.
- If any section fails, the whole request fails; there is no partial page.
- The response shape depends on six modules: a change in one changes the profile too.
