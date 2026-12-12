# WLMS Master Data Integration — DBA Agent

## Current source and honest status

The current WLMS PostgreSQL database stores records in `app_records(entity,id,data)`. The existing `Species` entity is the first Master Data source. The browser species learning catalogue is currently a static reference library; it is not itself the authoritative database. The new adapter connects the DBA Agent to the persisted `Species` entity using bounded, parameterized, read-only SQL.

This is an internal WLMS Master Species connector, not yet a live connection to a separate DNPWC, government, GBIF, or other external master database. External feeds require a verified source/API, data-sharing permission, licensing review, field mapping, and a synchronization schedule.

## Agent capabilities added

- Search by scientific name, English common name, Nepali/local name, and stored synonym text.
- Return stable WLMS Species record ID, taxonomy group, available conservation-status field, provenance URL, and review status.
- Limit each result set to 25 rows; enforce a 3-second statement timeout and 1-second lock timeout.
- Use a read-only transaction and bound query parameters.
- Return no wildlife observation coordinates, farmer details, camera metadata, or private media references.
- Explicitly disclose that external registries are not synchronized and that conservation status may be stale or absent.

## Master Data contract

Each curated Species record should progressively adopt these fields:

- `scientific_name` (canonical accepted scientific name; required after curation)
- `commonName.en`, `commonName.np` (display names)
- `synonyms` (reviewed aliases, not unverified model guesses)
- `taxonomic_group` and parent taxon identifiers
- `conservation_status`, `status_source`, `status_assessed_on`
- `source`, `source_url`, `source_publication_date`, `source_page`
- `review_status`, `reviewed_by`, `reviewed_at`, `record_version`

Keep accepted names separate from synonyms. Do not overwrite an old taxonomic decision: preserve version history and provenance. National/local names can vary by language and region.

## Future external master database connection

Use a separate integration identity and a staging/synchronization pipeline:

1. Approved source registry: official endpoint or licensed dataset, terms, update cadence, contact and attribution.
2. Connector: outbound HTTPS/API or scheduled file import; credentials in secret storage only.
3. Staging: raw source snapshot plus checksum, retrieval time, source version and licence.
4. Mapping: deterministic field mapping into a staging table; never write directly into live Species records.
5. Reconciliation: exact identifiers and scientific names first; fuzzy name matching creates suggestions only.
6. Review: taxonomy/data steward approves additions, synonym links, merges and status changes.
7. Publish: approved, versioned changes are written to Master Species and audited.
8. Monitoring: sync run, source freshness, rejected rows, conflicts and provenance are visible to administrators.

Do not scrape sites or infer an official connection from a public webpage. Do not silently treat GBIF/iNaturalist observations as authoritative government taxonomy or conservation assessments.

## Permission boundaries

- DBA observer: aggregate operational diagnostics only.
- DBA Master Data search: read-only access to curated Species metadata.
- Application role: existing application permissions only; no new schema ownership.
- Future sync worker: separate credential, staging-only write access.
- Master-data curator: explicit approval for publish operations.
- DBA agent: no arbitrary SQL, no autonomous merges, no automatic deletion, and no direct production writes.

## Verification

`server/test/master-data.test.js` checks parameterization, read-only transactions, bounded results and connection release. Before production use, run tests against a disposable PostgreSQL 16 database and verify the deployed `Species` JSON field conventions against actual curated records. External integration remains a separate gated milestone.
