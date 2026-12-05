# Football real-purchase ledger

This integration adds account-private football purchase records and browser-local ticket image reading to the GitHub application. The source baseline is `e2d2de56adf0ea1a0a97f86b20280b159d875fd8`, with the ledger imported from Site source `812cc4629a4bef450fe219947a716caa979ddd5d`.

The page is `/actual-purchases`. Visitors can select a recommended batch, enter a manual ticket, or select, drop, and paste a ticket image. Images stay on the device. Saving requires a signed-in account and explicit ticket review. Private records use the existing `DB` binding, keyed by the authenticated user ID.

Apply Drizzle migrations `0008_majestic_prism.sql` and `0009_peaceful_warpath.sql` when deploying to a database that has migrations through `0007_shallow_madrox.sql`. This source integration does not execute production migrations or publish a Site.

The existing prediction model, recommendation generation, cloud handoff, historic snapshots, and source validation remain at the GitHub baseline. A small `purchase-matches` projection exposes existing match evidence for ticket matching. The ledger-specific settlement module preserves the imported ticket behavior without replacing recommendation generation. Manual refresh checks due records using the existing result-source service and keeps unavailable results pending.

No real purchase records, ticket photos, or new historical data are included. OCR libraries and model files are served from `public/ocr`; `prebuild` regenerates those assets from pinned dependencies.

Validation uses the real ledger UI and private API with mocked account, image recognition, and result responses. Fixtures are synthetic. Local builds may reuse installed dependencies through a temporary directory junction, which is excluded from Git.
