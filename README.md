<div align="center">

<img src="Frontend/public/sahayata-logo.jpg" alt="Sahayata" width="112" />

# Sahayata

**Report what's broken on your street. Follow it until it is fixed, and confirm the fix yourself.**

</div>

Citizens photograph potholes, dead streetlights, overflowing garbage and leaks. Sahayata
groups duplicate reports into one issue, ranks issues by real urgency, and only closes them
when the repair photo passes integrity checks and the people who reported it agree.

Sahayata is an independent project. It is not an official service of any municipal body.

## What it does

**For citizens** (mobile first)
- A live map of what's broken nearby, most urgent first, and a feed of confirmed fixes.
- Report in three steps: photo, pin on the map, type of problem. A local vision model can
  suggest the type from the photo.
- If someone already reported the same problem, you are asked to add your photo to theirs
  instead of filing a duplicate. Every extra report raises its priority.
- Every issue has a public page with its full history, why it has the priority it has, and
  a before/after slider once repaired. Share it.
- When the ward marks your issue fixed, you confirm it or send it back.

**For ward staff** (desktop console)
- A priority-sorted queue with keyboard navigation and a detail panel for assigning,
  starting, resolving, escalating, or closing issues.
- Engineers resolve on site: the repair photo is refused if it was taken more than 100 m
  away, matches the original photo, or was already used to close another issue.
- Reports that look like spam are held for review instead of reaching the map.
- Performance: open and overdue counts, median time to fix, first-time-fix rate, ward
  breakdown and engineer workload.

## How it is built

| Layer | Stack |
| --- | --- |
| Web app | React 18, TypeScript, Vite, Tailwind CSS v4, TanStack Query, React Router, Leaflet |
| API | FastAPI (Python 3.11+), SQLAlchemy 2 async, Pydantic v2 |
| Data | PostgreSQL 16 + PostGIS 3.4, Alembic migrations |
| Vision (optional) | Any Ollama vision model, run locally |

One FastAPI process serves the API, WebSocket live updates, photos and the built web app.
Details on the state machine, clustering, priority and fraud checks are in
[Backend/README.md](Backend/README.md). Visual design rules are in [docs/DESIGN.md](docs/DESIGN.md).

## Run it locally

Prerequisites: Docker Desktop, Python 3.11+, Node 20+.

```powershell
docker compose up -d                                  # PostGIS
cd Backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\python -m app.seed                    # demo wards, accounts and issues
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd Frontend
npm install
npm run dev                                           # http://localhost:5173
```

The Vite dev server proxies `/api`, `/ws` and `/media` to port 8000. Demo accounts are listed
in [Backend/README.md](Backend/README.md).

For a single-server build: `npm run build` in `Frontend/`, then run uvicorn; it serves
`Frontend/dist` itself.

## Status and known gaps

This is v2, rebuilt after the hackathon. Not yet production-ready:

- Ward boundaries and the school/hospital list are approximate demo data for Mumbai.
- Map tiles use OpenStreetMap's public servers, which are for light use only; set
  `VITE_TILE_URL` to a keyed provider before launch.
- Photos are stored on local disk; production needs object storage.
- Issue pages are rendered client-side, so shared links have no per-issue preview image yet.
- No licence has been chosen yet.

The v1 hackathon documents are kept in [docs/archive-v1](docs/archive-v1).
