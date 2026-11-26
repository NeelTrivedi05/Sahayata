# Sahayata API

One FastAPI server for the whole product: REST API, WebSocket live updates, photo
storage, background jobs, and (in production) the built React app. Data lives in
Postgres + PostGIS.

## Run it locally

Prerequisites: Python 3.11+, Docker Desktop.

```powershell
docker compose up -d                       # from the repo root: PostGIS on :5432
cd Backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
.\.venv\Scripts\alembic upgrade head       # create the schema
.\.venv\Scripts\python -m app.seed         # wards, sites, demo accounts and issues
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

Demo accounts (all fictional, password `sahayata-demo-2026` or `SEED_PASSWORD`):
`admin@`, `officer.hw@`, `engineer.hw@`, `engineer2.hw@`, `riya@`, `kabir@`, `anaya@` — all `@sahayata.dev`.

| Check | Command |
| --- | --- |
| Lint | `ruff check .` |
| Types | `mypy app` |
| Unit tests | `pytest` |
| Integration tests | `$env:TEST_DATABASE_URL="postgresql+asyncpg://sahayata:sahayata@localhost:5432/sahayata_test"; pytest` |

## How it works

```
app/
  domain/      pure rules, no I/O, fully unit-tested
    lifecycle.py   the issue state machine (single source of truth)
    priority.py    0-100 score with an explainable breakdown
    trust.py       spam scoring for reports, integrity checks for repair photos
    imaging.py     photo validation, EXIF read, EXIF-stripped re-encode, 64-bit dHash
  services/    workflows over the database
    issues.py      intake + clustering, transitions, evidence, periodic jobs
    spatial.py     PostGIS queries (ST_DWithin, ST_Distance, ST_Covers) and bit_count
    vision.py      optional local Ollama vision model (suggestions only)
  api/         HTTP layer: schemas, auth dependencies, routes
  db/models.py SQLAlchemy models
alembic/       migrations
```

### Issue lifecycle

An **issue** is one real-world problem; each citizen's submission is a **report** attached
to it. Clustering and prioritising are automatic on every report, so they are not states.

| Action | From | To | Who |
| --- | --- | --- | --- |
| assign | open, assigned, reopened | assigned | officer, admin |
| start | assigned, reopened | in_progress | the assigned engineer |
| resolve | in_progress | resolved | the assigned engineer, with an on-site photo |
| confirm / dispute | resolved | verified / reopened | a citizen who reported it |
| approve_fix / reject_fix | resolved | verified / reopened | officer, admin |
| auto_verify | resolved | verified | system, after 72 h with clean evidence and no dispute |
| reject | open, assigned, reopened | rejected | officer, admin (spam, duplicate, ...) |
| restore | rejected | open | officer, admin |

Every change appends a row to `issue_events`. A database trigger blocks UPDATE and
DELETE on that table, so the history cannot be edited.

### Duplicate clustering

A new report is compared with active issues of the same category within 50 m
(`ST_DWithin` on a GIST index). If a candidate's photos are within 12 bits (dHash
Hamming distance), the report joins that issue. If it is nearby but the photos differ,
the API answers `409 possible_duplicate` with the candidates and the citizen chooses
(`attachTo` or `forceNew`).

### Priority (0-100)

severity by category (0-40) + reports in the cluster (0-20, logarithmic) + distance to
the nearest school/hospital from PostGIS (0-20, linear within 500 m) + age against the
category SLA (0-25, climbs fast once overdue) + reopens (0-10) + officer escalation (5).
Recomputed on every change and every 5 minutes.

### Spam and fake-resolution checks

Reports are scored on: rate per hour/day, new-account bursts, photo GPS far from the
claimed spot, photos older than a week, the same photo reused for a different place
(Hamming distance computed in Postgres with `bit_count`), and the reporter's trust score.
At 60+ the report is held for officer review and does not count.

Repair photos are refused if the engineer's device is more than 100 m from the issue,
if the photo matches the citizen's original, or if it already closed another issue.
A local vision model, when configured, gives a second opinion; it never blocks on its
own, and the app shows when it was unavailable instead of inventing a confidence.

### Privacy

Stored photos are re-encoded without EXIF. The public API never exposes reporter names,
held reports, spam flags or engineer GPS.

## Known gaps

- Ward lookup uses approximate ward centres until real BMC ward boundaries are imported.
- Sensitive sites are a small demo list; import schools/hospitals from OpenStreetMap
  before launch.
- Photos are stored on local disk; production needs object storage (S3/R2).
- Live updates and rate limits are in-process: correct for one server, not for several.
