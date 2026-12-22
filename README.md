# DB Ranking

A monthly database ranking combining three sources with Reciprocal Rank Fusion (RRF). The GitHub Pages site shows the current ranking and its collected history.

## Sources

1. [DB-Engines Ranking](https://db-engines.com/en/ranking) — primary database list, names, models and ranking.
2. [Database Rankings by Brandur](https://db-rankings.brandur.org/) — usage-based ranking.
3. [The Consensus: Most Popular Databases](https://theconsensus.dev/databases.html) — ranking based on references by software infrastructure companies, with `data/consensus.html` as a fallback.

Only databases in DB-Engines and at least one other source are included. Known equivalent names (for example Postgres and PostgreSQL) are matched explicitly. Each source has equal weight; a database's score is **Σ 1 / (60 + source rank)** across the sources where it appears. Missing entries contribute zero. Scores are ordered descending; ties use the DB-Engines rank. Unrecognized alternate names are not guessed.

## Updates and data

The workflow runs at **00:00 UTC on the 15th of each month**, and can also be started in **Actions → Update rankings and publish → Run workflow**. It uses the latest available ranking from each source, which can refer to different periods; Brandur generally publishes the previous month's ranking. Snapshot metadata records the source periods when available and the UTC collection time.

The GitHub Actions update step disables TLS certificate verification for DB-Engines and Brandur to work around certificate-chain errors. This permits intercepted or altered responses; The Consensus and local runs still verify certificates. Set `DBRANKING_INSECURE_TLS=1` for the update process only if the same workaround is needed locally.

Run the workflow manually to collect and publish the first snapshot. Pushing changes does not trigger an update or deployment; the site is published after a successful scheduled or manual update.

A successful run replaces `data/MM.YYYY.json` for the UTC month of collection and commits it to the default branch. The updater requests The Consensus using `curl_cffi`, impersonating Chrome with a 30-second timeout. If the request fails or its ranking cannot be parsed, it uses `data/consensus.html`. Add or update this file on the default branch to provide a fallback for GitHub Actions.

The saved HTML can be stale; keep it current. The snapshot records `sources.consensus.access` as `direct` or `file` and the source's update time if available. If both the live request and the saved file fail, or either of the other sources fails, the update fails without changing the existing snapshot. Use only a page you are authorized to save and use.

History starts with the first successful collection; no historical ranks are invented. The site includes all qualifying databases in the latest snapshot. Missing past observations are displayed as gaps.

## GitHub Pages setup

Push this repository to GitHub and under **Settings → Pages → Build and deployment**, select **GitHub Actions**. The workflow publishes after successful scheduled or manual updates. The repository must allow GitHub Actions to write contents, and branch protection must permit the workflow to push; otherwise the update fails explicitly. Scheduled workflows require Actions to be enabled and may be delayed by GitHub.

## Local development

Requires Python 3.12 or newer with `pip`. Node.js 20.19 or newer is optional for the browser JavaScript test.

```sh
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
python -m scripts.update
python -m scripts.build
```

Serve `_site` with a local HTTP server to view the generated site. The update requests all three sources and uses the saved HTML if The Consensus is unavailable or invalid. Run `npm test` separately to test the unchanged browser-side history code.
