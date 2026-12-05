# Basketball purchase ledger

The basketball ledger is available at `/basketball/actual-purchases`. It supports selecting an existing recommendation batch, manual tickets, and device-local image reading. Saved records use the existing `actual_purchases` D1 table with a separate basketball account namespace. The football ledger migrations already create this table. No additional migration is needed.

This GitHub integration intentionally starts with an empty `data/basketball-history-index.json`. It contains no production recommendation snapshots, results, ticket images, or private purchases. Until real history is synchronized, recommendation selectors have no archived batches and unmatched outcomes remain pending.

The standard `/api/basketball/history` route reads the index and projects records through the basketball settlement module. Future authorized archive synchronization can populate its `records`, `results`, `attempts`, and `updatedAt` fields without changing the route. Keep the original record IDs, source hashes, capture timestamps, recommendation selections, and odds. Do not recreate historical recommendations from current odds.

The private `/api/basketball/actual-purchases` endpoint validates purchase identities, ticket amounts, selections, and purchase-time lines and SP. It uses verified results in the same history index to recalculate purchased tickets. Missing results stay pending, conflicting identities require review, and confirmed misses can settle an accumulator before other legs finish.

The recommendation model, live match fetching, and scheduled collection workflows are outside this ledger-only integration. Existing GitHub football model and cloud-handoff code remain unchanged.
