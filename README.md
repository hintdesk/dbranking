# DB Ranking

A monthly database ranking combining three sources with Reciprocal Rank Fusion (RRF). The GitHub Pages site shows the current ranking and its collected history.

## Sources

1. [DB-Engines Ranking](https://db-engines.com/en/ranking) — primary database list, names, models and ranking.
2. [Database Rankings by Brandur](https://db-rankings.brandur.org/) — usage-based ranking.
3. [The Consensus: Most Popular Databases](https://theconsensus.dev/databases.html), retrieved via the [Wayback Machine](https://archive.org/wayback/available?url=https://theconsensus.dev/databases.html) — ranking based on references by software infrastructure companies.

Only databases in DB-Engines and at least one other source are included. Known equivalent names (for example Postgres and PostgreSQL) are matched explicitly. Each source has equal weight; a database's score is **Σ 1 / (60 + source rank)** across the sources where it appears. Missing entries contribute zero. Scores are ordered descending; ties use the DB-Engines rank. Unrecognized alternate names are not guessed.

## Updates and data

The workflow runs at **00:00 UTC on the 15th of each month**, and can also be started in **Actions → Update rankings and publish → Run workflow**. It uses the latest available ranking from each source, which can refer to different periods; Brandur generally publishes the previous month's ranking. Snapshot metadata records the source periods when available and the UTC collection time.

The GitHub Actions update step disables TLS certificate verification for its source requests to work around certificate-chain errors. This permits intercepted or altered responses; local runs and other workflow steps still verify certificates.

After the initial deployment, run the workflow manually to collect the first snapshot; a push deploys existing data but does not collect it. The site stays empty until a snapshot has been collected and published.

A successful run replaces `data/MM.YYYY.json` for the UTC month of collection and commits it to the default branch. For The Consensus, the updater looks up the closest Wayback snapshot through the availability API, then downloads the archived page with a 400 ms timeout for the complete response. The availability API uses the standard 30-second request timeout. If the lookup or download fails, no snapshot is available, or its ranking cannot be parsed, the update uses the manually saved `data/consensus.html`. To provide it to GitHub Actions, add or update that file on the default branch before running the workflow.

Both Wayback and the saved HTML can be stale; keep the saved file current. The snapshot records whether The Consensus came from Wayback or the saved file (`sources.consensus.access`), the archive URL and capture timestamp when applicable, and the source's update time if available. The site identifies the source used. If the file is missing or invalid, or either of the other sources fails, the update fails without changing the existing snapshot. Use only a page you are authorized to save and use.

History starts with the first successful collection; no historical ranks are invented. The site includes all qualifying databases in the latest snapshot. Missing past observations are displayed as gaps.

## GitHub Pages setup

Push this repository to GitHub and under **Settings → Pages → Build and deployment**, select **GitHub Actions**. The workflow publishes on pushes to `main` and after successful scheduled or manual updates. If the default branch is renamed, update the push branch filter in `.github/workflows/ranking.yml`. The repository must allow GitHub Actions to write contents, and branch protection must permit the workflow to push; otherwise the update fails explicitly. Scheduled workflows require Actions to be enabled and may be delayed by GitHub.

## Local development

Requires Node.js 20.19 or newer.

```sh
npm ci
npm test
npm run update
npm run build
```

Serve `_site` with a local HTTP server to view the generated site. `npm run update` requests DB-Engines, Brandur, and Wayback, and may use the saved HTML for The Consensus.
