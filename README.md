# Sunday Line

Find great local roads to drive and ride, and organize meets with your car or bike group. Over 306,000 roads scored, in all 50 states.

[![Every scored road in the country drawn in on a map, then one road opened to show its scores](docs/media/sunday-line.webp)](https://sundayline.app/about#film)

**[Watch the two-minute film](https://sundayline.app/about#film)**

**Live:** [sundayline.app](https://sundayline.app)

**Work in progress.** Built so far: the road data script, the map and list, road pages, share previews, sign-in, road ratings, profiles with garages and photos, follows, groups with roles and invite links, group spots, messages, events, notifications, and roads for all 50 states.

## How roads are scored

Every road comes from OpenStreetMap. A driving model takes each road twice (slowing for corners, braking in, accelerating out): on its curves alone, capped at 55 mph like the five real race tracks it's compared with, and never over the speed limit.

- **Twisty:** cornering, braking, and direction changes the curves ask for, compared with those tracks. The limit doesn't change it.
- **Speed:** how much the speed limit holds you back: high when the curves already set the pace.
- **Pavement:** how smooth and sound the pavement is likely to be: measured roughness and cracking where FHWA HPMS has them (most state highways), seven states' own pavement surveys where it doesn't, members' ratings (3 or more, two thirds agreeing), and people's checks. Roads nobody measured show "not measured" and their pavement counts as so-so (55 of 100), never raising a score. Members' reported limits (2 or more agreeing) count as posted limits.
- **Overall:** needs both Twisty and Speed (a very twisty road isn't marked down much for a low limit), then Pavement, flow, elevation, quiet, and scenery.

Driver's roads must be paved, mostly 30 mph or faster, and not inside a park or off-road area. Every kind of public road counts, city streets and interstates included. See [docs/plan.md](docs/plan.md) for the full design.

## Running it

```
npm install
npm run dev            # http://localhost:3210

python -m venv .venv && .venv/Scripts/pip install -r pipeline/requirements.txt
python -m pipeline all --region shreveport   # download, score, report, export
python -m pipeline states                    # write regions/states/<abbr>.toml (50 states + DC)
python -m pipeline state --region ar --cleanup   # one state end to end, then delete its raw inputs
python -m pipeline tiles                     # merge every region into public/data/us
```

Set `SUNDAY_LINE_DATA` to keep downloads, caches, and outputs on another drive (default: `data/`).

## Checks

```
npm run check          # lint, types, app tests, and a production build
npm run lint           # ESLint only
python -m pytest -q pipeline/tests

npx supabase start     # a local database with every migration (needs Docker)
npx supabase test db   # the database tests (supabase/tests/database)
npm run db:types       # rebuild lib/database.types.ts after a new migration
npm run db:schema      # rebuild supabase/schema.sql, every table, function and policy as it stands now
```

GitHub Actions runs all of these on every push to main and on pull requests (`.github/workflows/tests.yml`), plus a type check of the push sender. A site health check runs every three hours.

## Deploying

- **Site:** Vercel builds and deploys every push to `main`, so run `npm run check` first. Pull requests get preview builds.
- **Database:** new files in `supabase/migrations` go live with `npx supabase db push`, after `npx supabase test db` passes locally. Then run `npm run db:types` and `npm run db:schema` and commit the results.
- **Push sender:** `npx supabase functions deploy push`. Its secrets are set with `npx supabase secrets set` (see `.env.example`).
- **Road data:** `python -m pipeline tiles` (with `SUNDAY_LINE_DATA` set) writes `public/data/us`. `python scripts/publish_cells.py` publishes the zoomed-in road squares to the sunday-line-data GitHub Pages site; then commit the small files left in `public/data/us`, which ship with the site. `python scripts/build_demo.py` then brings the demo page's roads up to date.

## Data and licenses

- Code: MIT (see [LICENSE](LICENSE)).
- Road data © OpenStreetMap contributors, ODbL. The scored road list in `public/data` is a derived database, also under the ODbL.
- Base map: OpenFreeMap, © OpenMapTiles. Satellite: USGS The National Map.
- Elevation: USGS 3DEP. Aerial photos: USDA NAIP. Land cover: ESA WorldCover 2021 (CC BY 4.0). Road owner, traffic, and roughness: FHWA HPMS 2024, with 2025 pavement measurements. State pavement surveys: NCDOT, SCDOT (2022), Ohio DOT, MoDOT, WSDOT, TDOT, KYTC, and VDOT. Speed limit signs: Louisiana DOTD open data, SCDOT, WVDOH, and MoDOT. Speed limit records: NCDOT, Ohio DOT, PennDOT, TDOT, MaineDOT, and VDOT. Dirt roads on public land: US Forest Service and National Park Service. Buildings and places: Overture Maps Foundation.
- The curvature approach follows the published method of the Curvature project, written independently.
- Fonts: Barlow (SIL Open Font License).

More projects by Ethan: https://mancolabs.dev/lab/

Built with Claude Code. I designed, directed, reviewed, and tested it.
