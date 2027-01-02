# Driving roads and meets app: plan for approval

Date: 2026-11-18. Status: waiting for Ethan's approval. Nothing built, no accounts touched.

Working title below is "the app" until you pick a name.

---

## 1. Twelve names

| # | Name | What it evokes |
|---|------|----------------|
| 1 | **Sunday Line** | The unhurried Sunday morning drive, and the line you pick through a corner. Calm, not about speed. |
| 2 | **Two-Lane Society** | Two-lane backroads plus the club feel of a meet. |
| 3 | **Twistline** | The squiggle a great road draws on a map. |
| 4 | **Gearpin** | A dropped map pin for people who care about gears. |
| 5 | **Blacktop Almanac** | A well-thumbed reference book of good pavement. |
| 6 | **Contour Club** | Roads that follow the land's contours, and the people who drive them together. |
| 7 | **Apex Atlas** | Every corner's apex, collected into a book of maps. |
| 8 | **Wayfold** | Roads that fold over hills and around lakes. |
| 9 | **Hairpin Social** | Tight turns and a gathering afterward. |
| 10 | **Ribbon Roads** | The "ribbon of road" image: flowing, scenic, unrolling ahead. |
| 11 | **Throttle & Pine** | Throttle plus the Piney Woods where it starts; local roots that still travel. |
| 12 | **Backroad Bureau** | A tongue-in-cheek official office of good backroads. |

**My pick: Sunday Line.** Short, easy to say, works for cars and bikes, and leans "enjoy the road" rather than "go fast," which fits the terms of use. Runner-up: Two-Lane Society. I have not checked trademarks or domains yet; I will check your pick before naming the repo.

---

## 2. Plan at a glance

**Stack**
- **Web app:** Next.js (App Router, TypeScript) on **Vercel**, connected to a public GitHub repo `ethanmanco/<name>`. Vercel gives a preview link for every branch and runs the server-side preview images (`@vercel/og`).
- **Map:** MapLibre GL JS. Base map tiles from **OpenFreeMap** (free, no key, OpenStreetMap data in the OpenMapTiles schema). Our road lines are drawn on top from our own database. Fallback if OpenFreeMap ever goes away: a self-hosted Protomaps PMTiles file of the region.
- **Backend:** Supabase: Postgres + PostGIS (road geometry), pgRouting (snapping a submitted stretch to real roads), Supabase Auth (email magic link), row level security on every table.
- **Data script:** Python 3.12 (pyosmium, shapely, pyproj, numpy, rasterio, psycopg). Re-runnable.
- **Tests:** pgTAP for database rules (`supabase test db` on a local Supabase in Docker), Vitest for scoring and API, Playwright for the app and share previews.
- **Code license:** MIT. Derived road data: ODbL (see section 8).

**Works anywhere:** every region is a config file (`regions/shreveport.toml`): bounding box, which OpenStreetMap extracts to download, elevation source, units (mph and miles here, km elsewhere), timezone, and speed-limit estimate table. Adding a region later means adding a config file and running the script; no code changes.

**Starting region:** northwest Louisiana, east Texas, south Arkansas. Box: longitude -95.6 to -92.0, latitude 31.0 to 34.0 (roughly Tyler to Monroe, Natchitoches and Toledo Bend to Hope and Arkadelphia). Source extracts: Geofabrik's Louisiana, Texas, and Arkansas files, clipped to the box once and cached.

**Build order (matches your steps, each its own small commits)**
1. This plan. Wait for approval.
2. Data script, run for the Shreveport region. Output a GeoJSON file plus a table of the **top 20 candidate roads** with scores and posted speed limits. I also include a "top 10 within about an hour of Shreveport" list since those are the ones you can check from memory. No interface yet. Wait for your check. (This step needs no accounts.)
3. Map and list (homepage).
4. Sharing and preview cards.
5. Accounts and community contributions.
6. Groups.
7. Meets.
8. README with screenshots, publish.

You create the Supabase and Vercel projects yourself when we reach step 3 (they are your accounts); I write the setup steps.

---

## 3. How road scoring works

*Revised 2026-11-18 after your review of the first top 20 (scoring v2). The aim is a road that is fun to drive: one that really works the car, at legal speeds.*

Curve detection is our own implementation of the **published approach** of the open-source Curvature project (Adam Franco): measure the radius of each curve and weight tight curves more than broad ones. No Curvature code is read into or copied into this project (it is GPL); the README credits the approach. On top of that sits a driving model borrowed from race engineering.

### 3.1 Which roads are considered
- Included: OpenStreetMap `highway` = primary, secondary, tertiary, unclassified, with a name or route number (unnamed ways are often private, military, or logging roads; the community can still submit them).
- Excluded: motorway, trunk, link ramps, residential, service, tracks, one-way carriageways, roundabouts, anything with `access=private` or `access=no`.
- Ways join into continuous roads when they share a route number (or name), then split wherever a straight longer than 1 mile breaks them up. Each piece is one candidate if it is at least 2 km long and has enough curvature.

### 3.2 The driving model (why tracks work a car)
Race tracks are built around a mix of corner types, braking zones into slower corners, quick left-right changes, and elevation. A lap simulator measures that by driving a virtual car around the course. We do the same on every road, with road rules:
- The road is re-measured every 10 m and each point's curve radius is taken across 60 m of road, so small wobbles in how the road is mapped do not read as corners.
- A virtual driver **never exceeds the speed limit**, slows for each curve so cornering stays under 0.5 g, brakes at up to 0.5 g, and accelerates at 0.3 g.
- From that speed trace come the track measures: average cornering load, braking zones, and left-right changes (esses), plus the average speed you can legally carry.
- **Calibration against real tracks:** Laguna Seca, Road Atlanta, Lime Rock, Barber, and COTA are run through the same model with a 55 mph cap (track outlines from OpenStreetMap; all five came out at their real lengths). Matching their average scores about 70 on Twisty. For comparison, the Tail of the Dragon (posted 30 mph) scores 63 Twisty and 0 Speed; the Pig Trail (AR 23) scores 48 and 62.
- The modeled speeds are a scoring tool only. **The app never shows them**, so nothing reads as a suggested speed.

### 3.3 The factors (each 0 to 100)

| Factor | How it is measured |
|---|---|
| **Twisty** | From the speed trace: 60% average cornering load, 25% braking zones, 15% esses, relative to the track average. |
| **Speed** | The average speed the virtual driver can legally carry: 35 mph scores 0, 65 mph scores 100. Rewards roads with sweepers you can take near the limit. |
| **Flow** | Interruptions per km: junctions with other drivable roads (driveways ignored), stop signs, signals, rail crossings. Tracks have none. |
| **Elevation** | Climb plus descent per km from a bare-earth model; bridges skipped so the model's dips under them don't fake hills. |
| **Paved surface** | From the `surface` tag. Untagged roads count as likely paved and are labeled so. |
| **Quiet road type** | Unclassified and tertiary roads above secondary and primary; minus 20 for more than two lanes. |
| **Scenic** | Average tree cover within 150 m (ESA WorldCover satellite land cover), share of the road near water or wetland, time inside protected areas (national forests, parks), and a scenic byway bonus. |

### 3.4 Overall score and categories
- **Overall** = 60% Twisty and Speed together + 15% Flow + 10% Elevation + 5% Surface + 5% Quiet + 5% Scenic.
- Twisty and Speed count equally and are **combined** (geometric mean), so a road needs both: a twisty road you have to crawl through, or a fast road with no corners, can't ride on one of them. Other weightings were compared; the top 20 barely changes between them, so speed-limit accuracy matters far more than the exact weights.
- **Driver's roads** (the main list and the default map view): paved, and a speed limit of at least 40 mph on at least 80% of the stretch.
- **Most scenic**: a separate list sorted by Scenic, any speed. Roads under 40 mph still appear there, in search, and on the map when the filter is off.
- Length is not scored; stretches under 3 km (1.9 mi) are only on the driver's list, from 1 mile, and after the longer ones (plan 76).
- All numbers live in `pipeline/scoring.toml`; every road records the scoring version.

### 3.5 Speed limits (and how accurate they are)
Order of sources, each labeled in the app:
1. **Posted**: OpenStreetMap `maxspeed`.
2. **Estimated from similar roads**: for unposted state and US routes, the limit most similar numbered routes in the same state are posted at in OpenStreetMap.
3. **State default**: for other unposted roads, the state's legal default (Texas 60 mph off state routes, Louisiana 55, Arkansas 55 assumed). Local signs can be lower.

Only about 1 in 10 candidate roads here has a posted limit in OpenStreetMap. An internal check against Texas and Louisiana DOT speed-limit data (read for comparison only; their terms forbid redistribution, so none of it goes into the app or the repo) shows:
- Louisiana state routes: our value matches 95% of the time.
- Texas: after switching numbered routes to "similar roads," exact match went from 4% to 64%, and the 40 mph cutoff agrees 97% of the time.
- Not covered by any DOT data: Louisiana parish roads and Arkansas county roads, where the state default may be too high.

Ways to get more accurate:
- **Community speed reports** (planned for the contributions step): members report the posted limit they saw; two matching reports replace the estimate and show as "posted (reported by members)."
- **Ask the DOTs for permission** (Ethan's call): TxDOT allows distribution with written consent, and LaDOTD offers a release agreement. With either, their official limits could be loaded directly. ARDOT publishes speed-limit and curve-advisory sign data with no stated license, so it would need a request too.
- **Mapillary** street-level sign detections (free, CC BY-SA, needs a free account and token) as a later option.

### 3.6 Labels
- Map-found roads: **Candidate**.
- User-submitted roads: **Community submitted**.
- Either becomes **Verified** once 3 different members verify it and verifies outnumber flags (a submitter's own vote does not count). 3 flags that outnumber verifies mark it **Flagged: not worth it**, hidden by default but still listed when the filter is off.

### 3.7 Re-running the data script
`python -m pipeline fetch|score|load|score-pending --region shreveport`
- Downloads extracts and elevation tiles only when newer ones exist.
- On reload, a new candidate is matched to an existing road by geometry overlap (at least 80%), so ratings, notes, and verifications stay attached when OpenStreetMap ways get split or renumbered.
- Roads that no longer qualify are marked retired, never deleted (their community data stays).
- `score-pending` fills in scores for community submissions (see 4.4). It runs on a scheduled GitHub Action every hour, same Python code, so there is one scoring implementation.

### 3.8 Elevation and land cover sources
- US regions: **USGS 3DEP 1 arc-second** (about 30 m), public domain, and bare-earth, which matters here: a surface model would read pine canopy as hills.
- Outside the US: Copernicus GLO-30 as the documented fallback (free with attribution; it is a surface model, so forested roads read a little rough, noted in the README).
- Land cover for forest and water: **ESA WorldCover 10 m (2021)**, CC BY 4.0, global. Added in step 2 because OpenStreetMap barely maps forest in this region.

---

## 4. Database schema and row level security

### 4.1 Principles
- RLS is on for every table, with no exceptions. Anything not explicitly allowed is denied.
- Secrets (invite token hashes, meet-link token hashes, check-in secrets, attempt counters) live in a separate `private` schema that **is not exposed through the Supabase API at all**. Only specific security-definer functions touch it.
- Tokens are stored as SHA-256 hashes, never in plain text. An invite or private meet link is shown once when created; if lost, make a new one.
- RLS is row level, so data with different visibility lives in different tables. Example: a meet's title and date are in `meets`, its exact location is in `meet_locations` with stricter rules.
- Helper functions (security definer, `search_path` locked, stable): `is_member(group_id)`, `is_admin(group_id)` (owner or admin), `is_owner(group_id)`, `is_organizer(meet_id)` (meet creator or group admin), `meet_location_visible(meet_id)`. These avoid RLS recursion on `group_members`.
- The share-preview server uses only the public anon key, never the service-role key. It physically cannot read more than an anonymous visitor can.
- No table stores a user's own location. "Center on me" runs in the browser only and never sends coordinates anywhere.

### 4.2 Tables

```
profiles        id (= auth user), display_name, vehicle_note, created_at
regions         id, slug, name, bbox, units, timezone, data_updated_at
roads           id, short_id, region_id, name, ref, geom LineString,
                length_m, source (osm | community),
                status (candidate | community_submitted | verified | flagged | retired),
                score_overall, score_twisty, score_scenic, score_elevation,
                score_flow, score_quiet, score_surface  (0-100, null while pending),
                climb_m, elev_profile (distance/elevation pairs), surface_summary,
                paved, highway_class, speed_min, speed_max,
                speed_estimated (none | partial | all), scenery_tags,
                osm_way_ids, scoring_version, submitted_by, description,
                created_at, updated_at
road_votes      road_id, user_id, vote (verify | flag), reason, created_at
road_ratings    road_id, user_id, stars (1-5, optional), vehicle (car | motorcycle),
                drove_it, updated_at
road_notes      id, road_id, user_id, kind (pavement | traffic | direction | general),
                body, created_at, updated_at
road_network    edge geometry for pgRouting (eligible road classes only); service role
basemap_context simplified water, forest, and major-road shapes for preview images
groups          id, short_id, name, description, visibility (public | private),
                home_area (free text like "Shreveport, LA"), owner_id,
                members_can_create_meets, created_at
group_members   group_id, user_id, role (owner | admin | member), joined_at
join_requests   id, group_id, user_id, message, status, decided_by, decided_at, created_at
group_invites   id, group_id, created_by, label, expires_at, max_uses, use_count,
                revoked_at, created_at
group_spots     id, group_id, name, spot_type (meetup | scenic | food | gas |
                track_venue | custom), custom_type, notes, geom Point,
                created_by, created_at
meets           id, short_id, group_id, title, description,
                category (meet | cruise | track_and_legal), starts_at, ends_at,
                timezone, hide_location_after_end, created_by, created_at
meet_locations  meet_id, place_name, address_text, geom Point
meet_links      id, meet_id, created_by, revoked_at, created_at
rsvps           meet_id, user_id, status (going | maybe | no), via_link, updated_at
checkins        meet_id, user_id, via_link, checked_in_at

private.invite_tokens      invite_id, token_hash
private.meet_link_tokens   link_id, token_hash
private.checkin_secrets    meet_id, secret (32 random bytes)
private.checkin_attempts   meet_id, user_id, window_start, failures
```

### 4.3 Row level security rules

| Table | Read | Create | Change | Delete |
|---|---|---|---|---|
| profiles | anyone | automatic on sign-up | self | self (delete account) |
| regions, road_network, basemap_context | anyone (network: functions only) | data script | data script | data script |
| roads | anyone | signed-in users, community submissions only; a trigger forces scores empty and status "community submitted" | submitter: name and description only (column-level grant); scores and status: data script and triggers only | submitter, community roads only |
| road_votes, road_ratings, road_notes | anyone | self | self | self |
| groups | public: anyone. private: members only | signed-in user, who becomes owner (trigger adds the owner row) | owner and admins; visibility and ownership transfer: owner only | owner |
| group_members | members of that group only | never directly: only via create group, approve request, redeem invite | owner sets roles (function) | yourself (leave, unless owner); admins remove members; owner removes admins; nobody removes the owner |
| join_requests | the requester and the group's admins | signed-in user, public group, not already a member | admins, via `decide_join_request` | requester withdraws |
| group_invites | owner and admins | admins, via `create_invite` | admins (revoke) | admins |
| group_spots | **members only** | members | creator or admins | creator or admins |
| meets | public group: anyone. private group: members only | owner and admins (members too if the group allows it) | organizer | organizer |
| meet_locations | **members only**, and only while `meet_location_visible` (if hidden after the meet ends, organizers only) | organizer | organizer | organizer |
| meet_links | organizers | organizers, via `create_meet_link` | organizers (revoke) | organizers |
| rsvps | members of the group, plus your own row | self, if a member (link holders via `rsvp_by_link`) | self | self |
| checkins | organizers, plus your own row | only through `check_in` with a valid code | nobody | organizers |
| private.* | not reachable through the API | | | |

### 4.4 Functions (security definer, each re-checks the caller)

| Function | Who | Returns |
|---|---|---|
| `roads_in_view(bbox, filters, sort, zoom)` | anyone | road lines simplified for the zoom level, plus list fields, max 500 |
| `trace_stretch(start, end, via?)` | signed in | a line that follows real roads between tapped points (pgRouting) |
| `group_summary(group_id)` | anyone, public groups only | member count, upcoming meet count |
| `create_invite(group_id, expires_at?, max_uses?)` | admins | the token, once |
| `invite_preview(token)` | anyone | group name only |
| `redeem_invite(token)` | signed in | joins the group if the link is valid, unexpired, unrevoked, under its use limit (row lock so the limit holds) |
| `request_to_join`, `decide_join_request` | signed in / admins | |
| `set_member_role`, `transfer_ownership` | owner | |
| `create_meet_link(meet_id)` | organizers | the token, once |
| `meet_link_preview(token)` | anyone | meet title and date only (used by the share card, so the card renderer never even receives a location) |
| `meet_by_link(token)` | anyone holding the link | meet details including location, unless hidden after the end |
| `rsvp_by_link(token, status)` | signed in | |
| `checkin_code(meet_id)` | organizers, from 1 hour before start until 2 hours after end | current code and seconds left |
| `check_in(meet_id, code)` / `check_in_by_link(token, code)` | signed in members / link holders | |

### 4.5 Tokens and codes (cannot be guessed)
- **Invite links and private meet links:** 128 random bits, 22 characters, URL-safe. Example shape: `/j/Xq3...` and `/p/Xq3...`. Stored hashed.
- **Public short IDs** (roads, public groups, meets): 10 random characters. Public content anyway; a private group's or meet's short ID reveals nothing, because RLS checks membership, not secrecy of the ID.
- **Check-in code:** 6 characters from a 32-character alphabet with no look-alike characters (no 0/O, 1/I/L), computed from the meet's secret and the current minute (same idea as authenticator apps). Current and previous minute accepted. 5 wrong tries per person per meet per 10 minutes, then a cooldown. Only valid around the meet time. Odds of guessing it: about 1 in a billion per try with 5 tries allowed every 10 minutes.
- **QR code:** encodes a link to the check-in page with the code filled in, so scanning with the phone camera works without an in-app scanner.

---

## 5. Sharing and preview cards

- Share button: calls the phone's share menu (Web Share API) where available, otherwise copies the link and says "Link copied."
- Clean links: `/r/<id>` road, `/g/<id>` group, `/m/<id>` meet, `/j/<token>` private group invite, `/p/<token>` private meet link.
- Preview images are made on the server (`/og/...` routes), so iMessage, WhatsApp, Discord, Facebook, and others show them without running JavaScript.
  - **Road:** the road's shape drawn on a styled map made from our own `basemap_context` data (water, forest, nearby roads), with name, length, Twisty and Scenic scores, and "© OpenStreetMap contributors."
  - **Public group / meet:** name, and date for meets, in the app's style.
  - **Private group invite / private meet link:** name only, plus date for meets. Never location, spots, or members.
  - **Private group or meet reached by its plain short ID** (no token): a generic card with no name.
- **No preview card ever contains a location**, public or private. Simple and safe.
- Private link pages carry `noindex` so search engines skip them.

---

## 6. Security and privacy tests

All automated and run in CI on every push.

**Database (pgTAP), as three users: anonymous, signed-in non-member, member**
- Non-member and anonymous read 0 rows from: `group_spots`, `group_members`, `meet_locations`, `group_invites`, `meet_links`, `rsvps`, `checkins` of a private group, even when filtering by the exact known IDs.
- Private group row and its meets are invisible to non-members by ID.
- `private` schema is unreachable through the API.
- Location hidden after a meet ends, for members and link holders, when the organizer chose that.
- Invites: expired, revoked, and used-up links fail; the use limit holds under concurrent redemption.
- Role rules: admin cannot remove the owner or another admin; members cannot approve requests; nobody can write scores or status directly.
- Every security-definer function called by a non-member with real private IDs returns nothing.

**API (Vitest against the local Supabase REST endpoint)**: the same checks through the actual HTTP API that the app uses, including direct table queries with guessed and real IDs.

**Share previews (Playwright / HTTP)**: preview pages and images for private groups and meets contain no location, spot, or member text, by short ID or by token; wrong or revoked tokens give the generic card.

**Guessing**: token length and randomness checks; check-in rate limit trips after 5 wrong codes; codes expire after the window.

**No stored user location**: a schema test fails if any table gains a column meant for user position, and a Playwright test confirms "center on me" sends no coordinates over the network.

---

## 7. Layout sketch

**Phone (the main target)**

```
+-------------------------------+
| SUNDAY LINE        [Filter][o]|   o = account / settings
+-------------------------------+
|                               |
|     MAP: road lines colored   |
|     by score (cool = low,     |
|     warm = high)              |
|                       [+][-]  |
|  (c) OpenStreetMap contrib.   |
+===============================+
|          ----------           |   drag up for the full list
| 184 roads in view   Sort: v   |
| [Both][Cars][Bikes] [Twisty]  |
|-------------------------------|
| (92) Road name      Candidate |
|      Twisty 88  Scenic 71     |
|      14.2 mi   45 mph posted  |
|-------------------------------|
| (89) Road name       Verified |
|      Twisty 80  Scenic 90     |
|      9.8 mi   about 55 mph    |
|               (estimated)     |
+-------------------------------+
| Roads | Groups | Meets |  Me  |
+-------------------------------+
```

**Road detail (phone: full sheet; desktop: replaces the list column)**

```
< Back                      [Share]
Road name               Candidate
14.2 mi   45 mph posted
Overall 92   Twisty 88   Scenic 71
[elevation profile chart]
  "Climbs 180 ft total, high point 410 ft"   (text for screen readers)
Surface: asphalt   Flow: few stops
Community: 4.6 stars (12)  7 drove it
Best direction: "Eastbound, morning light" (note)
[Get directions to west end] [east end]
  -> opens Apple Maps / Google Maps / Waze, your pick
Notes: pavement / traffic / direction
[Rate] [I drove it] [Verify] [Not worth it]
(c) OpenStreetMap contributors
```

**Desktop**

```
+------------------------------------------------------------------+
| SUNDAY LINE    Roads  Groups  Meets               [Sign in]      |
+----------------------+-------------------------------------------+
| Filters (chips)      |                                           |
| Sort: Overall v      |                                           |
|----------------------|                 MAP                       |
| 1 (92) Road name     |    hovering a list item highlights its    |
| 2 (89) Road name     |    line; clicking a line opens detail     |
| 3 (87) Road name     |                                           |
| ...                  |                     (c) OpenStreetMap ... |
+----------------------+-------------------------------------------+
```

**Organizer check-in screen**

```
+-------------------------------+
| Check-in: Meet title          |
|                               |
|        K 7 P 4 M Q            |
|      [   QR CODE   ]          |
|   new code in 0:42            |
|-------------------------------|
| Checked in (14)   Going (21)  |
|  Name ..... 6:42 pm           |
+-------------------------------+
```

**Other screens:** Groups (mine, discover public), Group page (about, meets, members and spots for members, invite links for admins, join requests), Meet page (details, RSVP, location for those allowed, check-in), Submit a road (tap start and end on the map, the line snaps to real roads, add description), Settings and about.

**Accessibility:** the list is the full equivalent of the map (every road, every score, posted speed, status, all reachable by keyboard and screen reader). Scores are always shown as numbers, never color alone; the color ramp is color-blind safe. The detail panel manages focus and closes with Escape. Elevation profile has a text summary. Touch targets at least 44 px.

**Copy rules:** nothing suggests using the app while driving ("Plan your drive before you head out," never "use while driving"). Nothing detects or blocks it either. No em dashes anywhere.

---

## 8. Licenses, credits, terms

- **"© OpenStreetMap contributors"** on the map, the road detail panel, every preview image, the about page, the README, and data downloads.
- **ODbL:** our scored road table is a derived database of OpenStreetMap. Each data run publishes the derived candidate roads as a GeoJSON download (GitHub release asset) under ODbL, as the license requires. Community ratings and notes are a separate database and are not part of it.
- **Base map:** OpenFreeMap tiles, OpenStreetMap data (ODbL) in the OpenMapTiles schema (credited "© OpenMapTiles"). Exact license lines confirmed and recorded in the README when wired up.
- **Elevation:** USGS 3DEP, public domain (credited anyway).
- **Curvature project:** credited as the source of the approach; independent implementation, no GPL code.
- **Terms of use** (plain language, on the about page and shown once at sign-up): you are responsible for following traffic laws; illegal driving activity is prohibited; you use the app and attend meets at your own risk; you own and control what you post; contact email for legal notices. This is a plain draft, not legal advice.
- **About / settings:** "Star on GitHub" (repo link), "More projects by Ethan" (https://mancolabs.dev/lab/), terms, OpenStreetMap credit, contact email.
- **README:** what it is, screenshots, how scoring works, data sources and licenses, future ideas (native apps, turn-by-turn navigation, live location sharing, push notifications on iPhone without installing, more regions), link to https://mancolabs.dev/lab/, and: "Built with Claude Code. I designed, directed, reviewed, and tested it."

---

## 9. Decisions (my picks; change any)

1. **Name:** Sunday Line.
2. **Legal contact email:** ethanmanco@gmail.com (decided 2026-11-18: a personal project, nothing tied to Manco Labs).
3. **Hosting:** Vercel + Next.js. Links start as `<name>.vercel.app`; a `mancolabs.dev` subdomain can come later.
4. **Sign-in:** email magic link. Note: Supabase's built-in email sender allows only a few emails per hour, fine for a demo; real use needs a free SMTP service (for example Resend).
5. **Who creates meets:** the organizer and moderators who have the "create events" permission (see section 11).
6. **Verification:** 3 members to verify.
7. **Public groups:** joining needs admin approval (per your spec). Private groups: the invite link is the approval.
8. **Repo:** public `ethanmanco/<name>`, pushed as ethanmanco, then gh switched back.

## 10. Known limits

- Supabase free projects pause after about a week with no traffic; a portfolio visitor may hit a paused project. Upgrading or a weekly keep-alive ping fixes it (your call later).
- Rural stop signs and surfaces are often untagged in OpenStreetMap, so Flow and Surface lean on estimates; labeled as such.
- Community submissions show up immediately but their scores fill in within the hour (scheduled scoring job).
- No moderation and no report button, per your rules; the legal contact email is the only channel for notices.

---

## 11. Additions from your 2026-11-18 review

### 11.1 Better road checks (built in the data script)
- **Gravel detection from aerial photos.** Most rural roads here have no surface tag in OpenStreetMap, and many are gravel. The script samples small clips of USDA NAIP aerial imagery (public domain, about 1 m per pixel, with infrared) along every road, reads the color of the open ground at the centerline, and learns from the roads whose surface is tagged. It reports its own accuracy. Roads it thinks are gravel leave the Driver's roads list and go to a **Gravel / rally** list (off by default in the app). Roads mapped as paved but that look like gravel are flagged.
- **Neighborhood detection.** Buildings within 60 m of the road (Overture Maps buildings, which include Microsoft and Google footprints) plus driveways. At 10 or more homes per km (a house about every 100 m), the road is treated as a neighborhood street and leaves the main list. The typical rural road here has about 4.
- **Off-road parks, motor venues, parks, and fee areas.** Areas from OpenStreetMap plus places from Overture Maps (ATV parks, race tracks). A road inside one, or within 400 m of an off-road or motor venue, leaves the main list; roads inside parks are labeled "may charge entry."
- **Loose gravel on paved roads** can't be seen from the air, so it becomes part of community ratings (11.4).
- **Local list** uses miles: driver's roads within 50 miles of home, adjustable in the region file and as a slider in the app.

### 11.2 Fast road checking (built)
`review/index.html` is a road-check page: list on the left, map on the right, a Satellite button, Street View and Google Maps links, and one-tap verdicts (Good, Gravel, Neighborhood, Off-road or private, Too slow, Not sure) with keyboard shortcuts. Verdicts export to a file that the scoring uses as corrections and the gravel detector uses as extra training data. In the app, the same idea becomes the community **Verify** flow.

### 11.3 The map look
- **OpenStreetMap is the data, not the look.** The map you saw through the report links is the OpenStreetMap website's own style. Our map draws the same data with our own style, and every layer is ours to change: road colors and widths per road type, water, forest, parks, labels, fonts, and our scored roads on top. The review page already uses a first custom theme (charcoal ground, muted forest, deep blue water, quiet gray roads, scored roads glowing from blue through amber to red).
- **Satellite view:** USGS aerial imagery (public domain, free, no key, US only) as a toggle, with our labels and road lines on top. For regions outside the US later: Sentinel-2 cloudless imagery (10 m, free) is the fallback.
- No paid map APIs are needed for either.

### 11.4 Road ratings (community)
Signed-in members rate a road they drove on: **Fun** (1 to 5 stars), **Pavement condition** (smooth, some patches, rough, loose gravel on the surface), **Traffic** (empty, light, busy), plus "I drove it," car or motorcycle, best direction, and a note. Once a road has enough ratings, Fun and Pavement condition feed its Overall score, and a road that members mark "loose gravel" gets a warning chip.
Members can also **report the posted speed limit** they saw; two matching reports replace our estimate.

### 11.5 Profiles
- **Profile page:** display name, banner image, avatar, a short bio, "What I drive" (one or more vehicles with year, make, model, and a photo), and a gallery of photos and GIFs.
- **Preset avatars:** original illustrated cars and bikes by body style (roadster, hot hatch, muscle car, JDM coupe, truck, sport bike, cruiser, adventure bike, and so on), in several colors. **Car brand logos are not included**: they are trademarks, and using them as avatars could draw a takedown, even on a portfolio project. Users can upload their own picture instead.
- **Uploads:** JPEG, PNG, WebP, and GIF. Banner and avatar up to 5 MB; gallery images and GIFs up to 8 MB each, 24 per profile. Stored in Supabase Storage. Supabase's free plan includes 1 GB of file storage, which covers a portfolio launch; heavy use would need the paid plan.
- **Privacy:** profiles are public by default with a "private profile" switch (only followers see the gallery and vehicles). EXIF data, including GPS location, is stripped from uploaded photos before they are stored, since phone photos often carry the spot they were taken.

### 11.6 Follows and messages
- **Follow** anyone. Followers and following lists show on profiles (hidden for private profiles).
- **Direct messages** between two people, and **group chats** for each car or bike group (members only). Text, emoji, and GIFs from the user's own uploads; real-time via Supabase Realtime.
- **Who can message me:** everyone, people I follow, or nobody. **Block:** a blocked person can't message you, see your private profile, or find you in search. These are controls each user has over their own space; there is still no moderation of content and no report button, per your rules. The legal contact email stays the channel for legal notices.

### 11.7 Groups: organizer and moderators
- **Roles:** organizer (the creator), moderators, members. ("Owner" and "admin" in sections 4 to 7 now read as organizer and moderator.)
- **Moderators** can approve join requests and remove any member. They can't remove the organizer, and only the organizer can remove a moderator.
- **The organizer** adds and removes moderators and chooses each moderator's permissions: approve requests, remove members, create events, create private events, manage invite links, manage spots. The organizer can hand the organizer role to someone else.
- **Private events:** visible only to group members (or people holding the event's private link). Created by the organizer and moderators with that permission.
- **Event notifications:** when an event is created, changed, or canceled, every member gets an in-app notification and an email (each member can turn email off), plus a reminder the day before for people who RSVP'd Going or Maybe. Email goes through a free sending service (for example Resend, free for 3,000 emails a month), which you'd sign up for. Browser push notifications come later; on iPhones they only work when the site is added to the home screen.

### 11.8 New tables and their rules

```
profiles (added)    banner_path, avatar_path, avatar_preset, bio, is_private, dm_policy (everyone | following | nobody)
vehicles            id, user_id, kind (car | motorcycle), year, make, model, photo_path, sort
profile_media       id, user_id, path, kind (image | gif), caption, sort, created_at
follows             follower_id, followee_id, created_at
blocks              blocker_id, blocked_id, created_at
conversations       id, kind (direct | group), group_id (for group chats), created_at
conversation_members conversation_id, user_id, last_read_at
messages            id, conversation_id, sender_id, body, media_path, created_at, edited_at, deleted_at
notifications       id, user_id, kind, payload, read_at, created_at
notification_prefs  user_id, email_events, email_messages
group_members (changed) role (organizer | moderator | member), permissions (set of: approve, remove, events, private_events, invites, spots)
road_ratings (changed)  fun (1-5), pavement (smooth | patchy | rough | loose_gravel), traffic (empty | light | busy), vehicle, drove_it, direction_note
speed_reports       road_id, user_id, posted_limit, reported_at
```

| Table | Read | Write |
|---|---|---|
| vehicles, profile_media | anyone, or only followers when the profile is private; never someone you blocked or who blocked you | owner only |
| follows | anyone (hidden for private profiles except to the person) | the follower adds and removes their own |
| blocks | only the blocker | only the blocker |
| conversations, conversation_members, messages | **only members of that conversation**; group chats only current group members | send only as yourself, only into conversations you belong to; direct messages only if the recipient's message setting allows it and neither has blocked the other (checked in the database) |
| notifications | only the recipient | created by database functions only; recipient marks read |
| group_members | members of that group | role and permission changes only through functions that check the organizer or a moderator's permission |
| Storage: avatars, banners, profile media | public files, except a private profile's gallery (followers only, through signed links) | each user writes only inside their own folder |
| Storage: message media | conversation members only (signed links) | sender only |

Security tests add: a non-member can't read a group chat or a direct conversation by guessing its ID; a blocked person can't send a message; a private profile's gallery can't be fetched by a non-follower; a moderator without the permission can't create a private event or remove another moderator.

### 11.9 Build order (updated)
After you okay the road list: map and list, sharing, accounts and road ratings, **profiles and follows**, groups (with moderators), events and notifications, **messages and group chats**. Each step still lands in small commits.

### 11.10 Map and list (built 2026-11-18)
The road list is served as a static file (`public/data/<region>/roads.json`, written by `python -m pipeline export`) instead of from Supabase. Roads are public and change only when the data script runs, so a file is faster, free, and keeps working if a free Supabase project pauses. Supabase arrives with sign-in, ratings, groups, and meets; member ratings will be read from the database and joined to these roads by road ID.

### 11.11 Pavement score (added 2026-11-18, after your second road check)
Your check of the top 20 found 6 gravel roads and 9 rough ones, all county or parish roads. Aerial photos alone missed them. Changes:
- **Federal road data (FHWA HPMS 2024, public domain)** is matched to every road: who maintains it (state, county, city), surface type (Arkansas reports unpaved county roads), posted speed limits (about a quarter of Texas road sections), traffic counts, and measured roughness where the state samples it.
- **Pavement score (0 to 100)** starts from who maintains the road: state highways 85, Louisiana parish roads 60, Arkansas county roads 55, Texas county roads 40 (from your check: 2 of 16 Texas county roads near the top were good, 5 of 8 parish roads). Busy county roads (1,000+ cars a day) get +15, measured smooth or rough pavement +10 or -10, aerial photos that look like gravel subtract. Your checks always win.
- **Driver's roads need Pavement 55 or more.** Lower roads go to "Needs a check" with the reason, so a quick Street View look (or the community Verify flow later) can bring them back.
- **Overall weights (v3):** Twisty 28, Speed 28, Pavement 16, Flow 12, Elevation 10, Quiet 4, Scenic 2.
- **Quiet** now uses traffic counts where the state has them.
- The road-check page has a new "Rough pavement" verdict.


### 11.12 Usernames (added 2026-11-19, your request)
- **Every profile has a unique username**: 3 to 20 lowercase letters, numbers, or underscores. "Mango" and "mango" count as the same name. A short list of names is reserved (admin, support, sundayline, and similar).
- It is the handle for profile links (`/u/<username>`), follows, and messages later. The display name stays free-form and optional; it falls back to the username.
- People can change their username; the old one is then free for someone else.
- The database enforces all of this, so no app can skip the rules. The profile page checks availability as you type.
- Existing profiles got a username from their display name.

### 11.13 Keeping a phone app possible
If Sunday Line takes off, a phone app (likely React Native with Expo, one codebase for iPhone and Android) should reuse everything except the screens. What keeps that open:
- **Rules live in the database.** Who can read or change what, unique usernames, and limits are enforced by Supabase, not by website code. A phone app talks to the same database and gets the same rules.
- **No website-only server code for data.** The site reads and writes Supabase directly with the public key. Anything that must run on a server goes in a Supabase Edge Function, which a phone app can call too, not in a Next.js API route.
- **Road data is one static file** (`roads.json`) that a phone app can download as is.
- **Shared logic stays plain TypeScript** (`lib/roads.ts`, `lib/polyline.ts`, scoring labels) with no browser-only code, so it can move into a shared package.
- **Links use stable paths** (`/road/<id>`, later `/u/<username>`, groups, meets) so they can open the app directly later.

Things a phone app will need first:
- **Sign-in by code.** Email links open a browser, not the app, so the 6-digit code matters on phones. That needs a custom email sender (see `docs/setup.md` step 5).
- **In-app account deletion.** Apple and Google both require it. The website should get "Delete my account" before then (an Edge Function, since removing the sign-in record needs a server key).
- **A decision on reporting.** Apple's and Google's store rules for apps with user posts require a way to report objectionable content and block abusive users. That conflicts with the "no report button" rule for the website. A block feature is already planned. Reporting would need your call before an app store submission; the website is not affected.

### 11.14 Profiles and follows (built 2026-11-19)
- **Profile:** username, display name, avatar (an uploaded photo or one of 72 original drawings: 8 body styles in 9 colors, no brand logos), banner, bio up to 300 characters, and a private switch. Public page at `/u/<username>`, editing at `/me`.
- **Cropping (added 2026-11-19):** picking a profile photo or banner opens a crop step: drag to move, pinch, scroll, or slider to zoom, arrow keys and +/- for keyboard users. Banners are 5:2 (1500 by 600), a little taller than the first 3:1 version.
- **Garage:** up to 10 cars or motorcycles with year, make (optional), model, and a photo. The old one-line "what I drive" moved into the garage.
- **Photos:** up to 24 photos or GIFs, each up to 8 MB, with captions.
- **Follows:** public profiles follow instantly. **Following a private profile sends a request the owner approves** (my call: if anyone could follow and then see, the private switch would mean nothing). Switching to public approves everyone waiting. Owners can remove followers. Counts are always public; the lists follow the same privacy as the garage.
- **Private profiles** hide the garage, photos, and follow lists from anyone but approved followers. Name, picture, banner, bio, and road ratings stay public.
- **Blocking** is private to the blocker. It removes follows both ways, stops new ones in either direction, and hides the garage and photos from the blocked person even on a public profile.
- **Files:** avatars and banners are public files. Garage and gallery photos are not: each view gets a link that expires in an hour, and storage checks the same rules as the database before handing one out. Everyone can only write inside their own folder, with caps on file size, type, and count.
- **Photo privacy:** photos are redrawn in the browser before upload, which strips GPS and camera data (tested with a GPS-tagged photo). GIFs are kept as is so they still move; the GIF format has no place for GPS. A person who skips this step could only leak their own data.
- **Database tests:** 40 new checks (76 in total) cover all of the above.

Not built yet: search for people, account deletion, and the "who can message me" setting (comes with messages).

### 11.15 Garage photos, re-cropping, groups, and messages (built 2026-11-19)
- **Garage photos:** up to 8 photos per vehicle, swipeable on the profile. The first is the cover; "Make cover" changes it.
- **Re-cropping:** when you upload a profile photo or banner, the uncropped version (already resized and stripped of location data) is kept privately with the chosen crop. "Adjust crop" reopens it, so you never upload again just to reframe. Only you can open your uncropped pictures.
- **Groups:** public or private. Public groups are listed and searchable; the organizer picks "anyone can join" or "they ask, you approve." Private groups are invisible to non-members and grow through invite links.
  - Roles: one organizer, moderators, members. The organizer gives each moderator any of: approve join requests, remove members, make invite links. Moderators can remove members but never other moderators or the organizer. The organizer hands off the role before leaving.
  - Invite links: 128 random bits, shown once, stored only as a hash. Optional end date and use limit; revocable.
  - Share previews never name a private group, and invite pages use a generic title.
- **Messages:** direct messages and a chat for every group, with photos and GIFs, live updates, unread counts, and edit or delete for your own messages.
  - "Who can message me": everyone, people I follow, or nobody. Checked on every message. People you message first can always reply.
  - Blocking stops direct messages both ways. In group chats, messages from people you blocked are folded away on your screen.
  - Chat photos are only readable by people in that conversation.
- **Database tests:** 152 in total (67 new), including that outsiders can't read or post in a conversation by guessing its ID, invite links stop at their limit, and moderators can't do what they weren't given.

Still to come (next step): events with RSVPs, private events, spots, and notifications. Moderator permissions for events and spots are already in the database.

### 11.16 Group pages, spots, and the public review (built 2026-11-19)
- **Group pages** have a picture and a banner (organizer only, cropped and re-croppable like profiles). Group pictures are private files: only people who can see the group get a link, so a private group's pictures never leak.
- **Spots** are places people save. Two kinds:
  - **A place:** a pin for a meetup spot, scenic stop, food, gas, parking, a track, or other. Meetup spots will be what events point to.
  - **A road:** tap a road on the map, keep the whole road or slide a start and an end. Suggested roads (our scored list) are highlighted and picked first. Any other road works too: tapping it traces that named road from the base map (OpenFreeMap, OpenStreetMap data) as far as the loaded map goes. Unnamed roads, trails, or anything the trace gets wrong can be drawn by tapping points along it, with undo. The chosen stretch is saved with its own line, so it keeps drawing even if the road data changes (for example when the app expands to the whole country).
- **Your library** (`/spots`) has every spot you made, personal or added to groups. Add a spot to a group with one tap (a copy for that group).
- **On your profile:** show all your spots, only ones you pick, only your own spots from groups you pick, or none. Private profiles still limit them to approved followers. Group membership alone never puts someone's group spots on their profile.
- **Group spots:** members suggest, managers accept or decline. Managers are the organizer and moderators with the new "spots" permission. Declining or removing a spot from a group leaves it in its owner's library.
- **The public map:** the owner, or a group's spot manager, can submit a spot. Automatic checks:
  - account at least a week old
  - no links, email addresses, or phone numbers
  - no words on a review list (a short starter list in the database; more can be added in the Supabase SQL editor without putting them in the repo)
  - inside the United States
  - not "other" for places
  - not a near-duplicate of a public spot or an overlapping stretch of the same road
  - no more than 5 submissions a day

  Passing all of them puts the spot on the map right away. Anything else waits at `/admin/spots`, which only the site admin (your account) can open. You approve or turn down with an optional note the person sees, and you can take any public spot off the map. Editing a public spot runs the checks again.
- **On the main map**, public spots show as colored dots (places) and dashed blue lines (roads), with a tap-for-details card and directions.
- **Phones:** a "Full map" button hides the list so the map fills the screen.
- **Database tests:** 188 in total (36 new), including that outsiders never see a private group's spots or pictures, nobody can put a spot on the public map directly, and only the site admin reviews.

If the review queue gets busy later, options include: trusted members whose submissions skip review, more automatic checks, or letting group organizers with a good track record publish directly.

### 11.17 Map layers and private-group spots (built 2026-11-20)
- **Map layers:** a Spots button on the main map shows public spots, your groups' spots (each group can be switched on or off), or both. The choice is remembered in this browser only.
- **Private-group spots never show on profiles**, in any display mode. Only public groups can be picked for "from groups I pick." Enforced in the database.
- **Phones:** the full-map control is a small arrow at the bottom right of the map.

### 11.18 Group events (built 2026-11-20)
- **Who:** the organizer and moderators with the "events" permission create, edit, cancel, and delete events. Members see them and RSVP (going, maybe, can't make it). Nobody outside the group sees anything.
- **Where:** a spot: one of the group's spots, one of the creator's own spots, or a public spot. A copy of the spot is kept with the event, so the event keeps its location even if the spot changes.
- **Hidden until:** right away, 1 hour, 3 hours, 1 day, 2 days, or 1 week before, or a custom number of hours. Until then only event managers see the location; members see when it will be shared. The location lives in its own table so the rule is enforced by the database, not the page.
- **Group chat posts** (each optional): when created (plus cancellations and time changes), a reminder 1 day, 2 days, or 1 week before, and the day of (8 AM in the event's time zone, or an hour before an early start). When a hidden location is released, a post says it's out without naming the place. Posts come from "Sunday Line," not a person; nobody can post as Sunday Line.
- **Timing:** a pg_cron job runs every 5 minutes. A reminder whose moment has already passed when an event is created or moved is skipped rather than sent late.
- **Fix found while testing:** two permission checks treated "unknown" as "allowed" (a Postgres NULL). One was already live: someone outside a group could remove a regular member. Both are fixed and covered by tests; the live one was patched as soon as it was found.
- **Database tests:** 214 in total.

Not built yet: email or push notifications for events (in-app chat posts only), and events visible outside the group.

### 11.19 People, a livelier map, and pages with their map (built 2026-11-20)
- **Find people** (`/people`, the person-plus icon in the top bar): search by name or @username, and "People you may know": people in your groups and followers you don't follow back. Search runs in the database and never returns someone who blocked you or whom you blocked.
- **Map layers:** "My spots" joins public spots and each of your groups, with shortcuts for only mine, only groups, only public, or all.
- **Adding from the map:** a + button (bottom right of the map) opens "Add a road" and "Add a place". The spot editor opens over the map at the view you were looking at. After saving, the map shows your spots and flies to the new one.
- **Phones:** the map takes more of the screen, with the top roads in view as swipeable cards along the bottom. Swiping lights up each road; tapping opens it. "Roads" in the top bar gives way to the logo (which goes to the same place) to make room for People and Messages.
- **Profiles and groups with their map:** on wide screens (1100 px and up), the page sits on the left and a map of its spots on the right; "Show on map" on a spot zooms there. On phones a "Map" button flips to a full-screen map with a back button to the page. Group pages show accepted spots to members and only public-map spots to everyone else; profiles show what the owner chose.
- **Filters:** the one-line description under the road views is gone (it's a tooltip on each button now).

### 11.20 One map for everything (built 2026-11-20)
The map is the app. The road list, a road, a profile, a group, and an event all open on the same map instead of separate pages, so moving between them never leaves the map. Ordinary pages (groups list, messages, people, your settings, about) stay full pages.
- **Wide screens:** a panel on the left (wider for profiles, groups, and events), the map on the right.
- **Phones (portrait):** the map fills the screen. Pages come up as a sheet: halfway by default, with a handle to go full height and a Map button to tuck it down. On the home screen the list is behind "List and filters"; the road and spot cards along the bottom do most of the work. No more arrow; the + stays.
- **Phones on their side:** like a wide screen, page on the left, map on the right, no cards.
- **A page's spots take over the map** while it's open (a profile's chosen spots, a group's spots, an event's location), with "Show everything" to bring the rest back.
- **Adding a spot happens on the main map:** pick the place or tap the road right there; the settings sit in the panel or sheet. Group pages use the same map for their "Add a spot".
- **One "Show" control** covers roads (Driver's roads, Scenic, Gravel, All, or Off) and spots (Mine, Public, each group). The list, the cards, and the map all follow it. "Closest first" mixes roads and spots by distance from you or the home town; score sorts list roads first, then spots by distance.
- **Buttons, not underlined text:** action links became small buttons, and spot cards open the spot on the map when tapped, with Directions as one button.
- **Group pictures** show in the inbox and group chat headers.

Domain for email: not needed yet. Free stopgap when friends join: send sign-in email through Gmail with an app password. Proper fix: a domain (about $10 a year, at cost through Cloudflare) plus Resend's free plan.

### 11.21 One spot, many groups (built 2026-11-21)

- **No more copies.** Adding a spot to a group used to copy it, so the same place showed twice in All. Now a spot is one row owned by its creator, and a `spot_groups` link table says which groups it's in, each with its own status (suggested or accepted). The migration folded existing copies (same owner, name, and place) back into one spot that keeps all its groups.
- **Rules kept:** members see a group's accepted spots plus their own suggestions; managers see all suggestions. A spot in any private group never shows on a profile, even with "All my spots". Visitors see only the public-map spots a public group shared.
- **Your spots is on the main map** like profiles and groups. Each spot's groups show as chips (tap to take it out); "Add to a group" puts the same spot in another group.

### 11.22 Nationwide pipeline, Arkansas first (built 2026-11-21)

- The pipeline runs one state at a time: `python -m pipeline states` writes a region file per state, and `python -m pipeline state --region ar --cleanup` downloads, scores, exports, and deletes the state's raw inputs. `SUNDAY_LINE_DATA` moves the data folder to another drive. A home town is optional.
- Arkansas took 24.7 minutes, peaked at 2.4 GB of disk, and kept 30 MB. It added 2,855 roads (1,136 driver's roads). The site now covers Arkansas and the Shreveport area.
- Estimate for the lower 48 plus DC: 15 to 25 hours, about 160 GB downloaded (one state at a time), Texas needs about 18 GB at its peak. Alaska needs its own plan.
- Open decisions: speed limits outside TX/LA/AR show as "estimated"; county road pavement baselines exist only for TX/LA/AR; the aerial-photo gravel check is skipped for state runs.

### 11.23 Spot taps and the road panel (built 2026-11-21)

- Tapping a road spot finds the scored road it sits on (its saved road, or for a hand-drawn line, a scored road it follows at least 60% of the way within 45 m) and offers "Road stats". The card also links to the person who added it and the groups it's in (only groups the viewer can see).
- The road panel's All roads and Share bar sits outside the scrolling part, so nothing shows above it on iPhones, and every road opens scrolled to the top.

### 11.24 Editing spots works (fixed 2026-11-21)

- Every spot edit failed because the editor sends the spot's kind, which wasn't in the columns people may update. Now it is (the shape check still applies). The save error says what actually went wrong instead of always blaming the name.

### 11.25 Spots open like roads; privacy rules (built 2026-11-21)

- Tapping a spot (map, list, or card) selects it like a road: a white outline on the map, and on the home map the panel opens its details. A road-spot on a scored road opens that road's full stats with a "Saved spot" box on top (who added it, its groups, how much of the road it covers). Pages (profiles, groups, Your spots) highlight the spot's card instead. The map popup is gone. Back and forward move between spots.
- Road-spots on scored roads show the road's score in lists and cards instead of a dot.
- A spot's groups are all private or all public. Spots are picked for the profile one by one ("Show on profile"); the old all/groups/none modes were folded into those picks. Spots in a private group can't be picked. Approved followers of a private profile see its picks.
- Scores for a trimmed stretch: not yet. The scores are for the whole road; the box says so. Stretch scores need the pipeline to save per-section data (see 11.26 if built).

### 11.26 Scores for a stretch, spot colors, quiet star link (built 2026-11-21)

- The pipeline saves each road's simulated drive in 16 equal sections (distance, time, cornering load x time, speed scrubbed, left-right changes). The app adds up the sections a saved stretch covers and runs the pipeline's own Twisty and Speed formulas (constants in index.json "stretch"); Elevation comes from the road's height profile, calibrated to its measured climb and descent; Overall is recomputed with the stretch's Twisty, Speed, and Elevation and the road's Pavement, Flow, Quiet, and Scenic. Whole-road sums match each road's scores within 1 point (checked on Delaware's 251 roads; pipeline test added).
- States finished before this are re-run after the all-states run (`scripts/rerun_without_bins.py`, now in scripts/archive). Hawaii's box is fixed to the main islands (its extract reaches Midway; 11.5 GB land-cover grid).
- Spots use one cool gradient (teal, sky, lavender) instead of category colors, so they read apart from the warm Driver's road ramp. Road spots draw the gradient along their length.
- A quiet "Star it on GitHub" line sits at the bottom of the account page (the About page has the main button).

### 11.27 Scoring roads on request (built 2026-11-21)

- A road-spot that isn't on a scored road shows "Score this road" to its owner. That queues it (`road_scores`, 20 requests a day per person). Anyone who can see the spot sees its score, so a spot on the public map carries its score; changing the line clears it.
- `.github/workflows/score-roads.yml` runs hourly (free on a public repo) and on demand: `python -m pipeline.score_queue` claims up to 20 requests and scores each with `pipeline/score_line.py`, which fetches only that road's corridor: OpenStreetMap through the Overpass API (classes, posted limits, surface, lanes, signs, signals, crossings, side roads, woods and water), federal HPMS sections (owner, roughness, traffic, unpaved, FHWA limits), and USGS 3DEP elevation (bridges skipped, as in the pipeline). Then the pipeline's own drive model and formulas. Scenery is estimated from map data instead of satellite land cover. About 40 to 60 seconds a road.
- Checked against Old Jena Road: Overall 60 vs the pipeline's 61; Pavement equal; Twisty and Speed within 5 (the saved line is simplified). That road's pipeline elevation was flat because it runs past the Shreveport region's DEM tiles; the on-request USGS profile is right, and the Louisiana state run fixes the pipeline copy.
- Setup: one repository secret, SUPABASE_SECRET_KEY (the project's secret key). Without it the workflow does nothing.

### 11.28 Car and bike photo profile pictures (built 2026-11-21)

- "Pick a drawing" is replaced by "Pick a car or bike": 200 CC0 and public-domain photos (147 cars, 25 trucks, 28 motorcycles) found through Openverse, cropped to 256 px WebP (2.7 MB total), in public/avatars/library with index.json and CREDITS.md. Search by make, model, or decade, or tap a kind (Classics, Muscle, 80s, 90s, 2000s, JDM, Euro, Sports cars, Supercars, Hypercars, Trucks and SUVs, Rally and race, Bikes). The picked photo's credit shows under the grid.
- Saved as avatar_preset "lib:<id>" (the database allows only letters, numbers, and dashes). Old drawings still render for anyone who had one. No brand logos (trademarks). 38 photos had readable licence plates, which were blurred. Scripts in scripts/archive/avatars.
- Thin spots: motorcycles (28), and no usable C8 Corvette, NASCAR, monster truck, or adventure bike under these licenses.

### 11.29 Public groups on profile spots (built 2026-11-21)

- Spot cards on a profile show "In <group>" links for the public groups each spot is in (accepted links only). `profile_spot_public_groups(p_user)` only covers spots the viewer can see on that profile; private groups never appear.

### 11.30 Roads for the whole country (published 2026-11-22)

- Every state but Alaska, plus DC and the Shreveport area: 115,854 roads in 934 squares, about 205 MB in `public/data/us`, every road with drive sections for stretch scores.
- Lessons from the run: Geofabrik moved its state files into per-state folders and briefly answers "not found" while it posts each day's files, so state map downloads wait and retry (elevation tiles do not, since ocean tiles never exist). Rare native crashes are one-offs: re-run the step that failed. Run the pipeline with the project's `.venv` Python.
- Speed limits outside Texas, Louisiana and Arkansas are mostly estimated, and county pavement baselines exist only for those three states.
- Not done: Alaska needs its own plan.

### 11.31 Road squares on GitHub Pages (2026-11-22)

- Vercel's free plan takes at most 100 MB of static files per deploy, and the national road squares are about 200 MB. The squares (`cells/`) now live in the public repo ethanmanco/sunday-line-data and load from https://ethanmanco.github.io/sunday-line-data (open CORS, free, 1 GB site limit). The small files (index.json, road-cells.json, top.json, blocks/, about 6.5 MB) stay on Vercel.
- Updating data: `python -m pipeline tiles`, then `python scripts/publish_cells.py` (pushes as ethanmanco; replaces the data repo's history with one commit), then commit the small files here.
- Developing: `.env.development.local` sets `NEXT_PUBLIC_CELLS_BASE=/data/us` to read local squares.

### 11.32 Find a town (built 2026-11-22)

- A search box on the map (top left; next to "List" on phones) finds any of 31,686 US cities, towns and Census places, or a state. Picking a town moves the map there (about 40 by 35 miles) and measures distances from it; the x clears it back to the map center. A state fits the map to the state.
- The list is a static file, `public/data/places.json` (1.3 MB, about 0.5 MB compressed, loaded when the box is first used), built by `scripts/build_places.py` from the Census 2024 Gazetteer and ACS 2019-2023 populations (public domain). Search runs in the browser, so nothing typed is sent anywhere, and the chosen town is kept in memory only, like a location.
- Accepts "Jena", "jena la", "Jena, LA", "Springfield, Missouri"; ranks bigger places first. Alaska and Puerto Rico are left out (no road data).

### 11.33 Every public road counts (2026-11-22)

- Your call: city roads can be fun too, so nothing is left out for being in a city. Candidates now include residential streets, living streets, named service roads, and divided highways (interstates and expressways), not only primary to unclassified roads. Ramps, dirt tracks, private roads, one-way city street pairs, and unnamed driveways and parking aisles stay out.
- Driver's roads: speed limit at least 35 mph on 80% of the stretch (was 40). "Runs through a neighborhood" no longer keeps a road off the list; homes per km and built-up share are still recorded. Parks, fee areas, off-road venues, pavement and surface rules are unchanged.
- The curvature rule is unchanged (at least 2 km with 300 m of weighted curve, split at mile-long straights), so a straight city grid still finds nothing. That rule is what the app is for.
- Speed score: 25 mph average scores 0 (was 35), so 35 mph roads can rank. Scoring version 4-draft.
- Estimated limits count too (your call, 2026-11-22): a road with no posted limit that we estimate at about 35 mph makes Driver's roads. In West Virginia that is about half of the 3,550 driver's roads. The option of requiring 40 for estimated limits was offered and declined.
- Unposted city streets get 25 mph (living streets and service roads 15), never a state's rural default. Many rural roads are mapped as "residential", so that applies only where at least 12% of the land within 100 m is built up (ESA WorldCover) or the road passes 10 or more homes per km; elsewhere they get the rural default. In Louisiana most "residential" roads are rural parish roads (median 2.7 homes per km), which now count like any other parish road. The first Louisiana test lost 14 good rural roads before this fix. Unposted interstates use the state's typical posted limit, else 65 mph. A built-up city street with no known owner counts as city-kept for Pavement.
- Divided highways are two one-way halves on the map; both chain, and the curvier half is kept when the two run within 150 m of each other with the same route number or name.
- Published in steps: Louisiana first (2026-11-22, your ask, to see the Shreveport additions: 28 to 105 driver's roads within 25 miles), merged with every other state's earlier data; the other states follow when the rebuild finishes. The old Shreveport-area region output is left out of the merge, since the Louisiana, Texas and Arkansas state runs cover it.
- Geofabrik points its "latest" links at the day's files before posting them (404 or 503 for a while each evening), so state map downloads fall back to the previous days' dated files.

### 11.34 Landmarks on the map (2026-11-22)

- Your ask: show what's around the roads. The map now labels national parks and monuments, state parks and forests, national forests, wilderness areas and wildlife refuges (each with a tree icon, sorted by name because the tiles' park types are inconsistent), mountain peaks and passes with elevation in feet, volcanoes (own icon and color), viewpoints (zoom 12 and closer), and lake and reservoir names. Park outlines are drawn from zoom 7.
- Everything comes from the OpenFreeMap tiles the map already uses (OpenStreetMap data, already credited), so there is no new service, key, or cost. Icons are drawn in the browser.
- Zooms: peaks and volcanoes from 7 (the tiles have no peaks before that), only the most prominent peaks until 11; passes from 11. Park names were raised the same day on your note that they covered the roads: national parks from 9 (was 5), national forests and state parks from 10 (were 7 and 8), wilderness and refuges from 11 (was 9).
- When labels collide, volcanoes win, then national parks, then other peaks; a park's name always shows with its icon or not at all, never a lone icon. Labels stay visible over the satellite view.
- Not in the tiles: waterfalls. Doing those would mean adding them to our own data.

### 11.35 Driver's roads need 30 Overall (2026-11-22)

- Your call: a driver's road scoring under 30 Overall moves to All, with the reason "overall score under 30". `min_overall = 30` in `pipeline/scoring.toml`; applied when building and again when merging squares (`pipeline/tiles.py`), so states built before the rule follow it. A road a person checked as good stays. At the time: 56 of 22,450 driver's roads nationally, 29 in Louisiana (another 126 there score in the 30s).

### 11.36 Making a picked road longer (2026-11-22)

- Your ask: when adding a road, "Longer at the north end" / "south end" (or east and west; named by compass so you know which end is which) continue the road past that end. The map moves to that end at zoom 14 (the base map only carries every road name there), finds the base map road running out of the end by where it runs, not by name, and follows it as far as the loaded map goes; press again to go farther. It works from what's shown, trimmed or not.
- The divided-road rules from tracing apply: no U-turns, and anything running beside the road you already have is the other side, not more road.
- A suggested road that's made longer becomes your own road line; its scores stay with the original, and Score this road can score the longer one.
- Checked on the real map: Clyde Fant traced to 3.9 mi grew to 6.8 mi (one side end to end) in four presses, never doubling back. Tests use real map pieces for Clyde Fant and Arthur Ray Teague.

### 11.37 Reviews: how far you'd drive, not stars (2026-11-22)

- Your point: 5 stars mixes "great for Shreveport" with "great anywhere". Reviews now ask "How far would you drive for it?" (Skip it, Fun if you're nearby, Worth a detour, Worth a road trip), which means the same in every state, plus a separate "One of the best roads around here" tick for local gems. The summary shows the most common answer ("Worth a detour, say 3 of 4") and how many call it a local best.
- Other options considered: stars with written meanings (still invites grading on a local curve), or two scores (local and national; twice the work for every review). No live ratings existed, so the old 1 to 5 "fun" column was replaced outright.
- Every part of a review is optional: it can be just a flag, just pavement, or just a note.

### 11.38 Flags and road checks (2026-11-22)

- Review flags: Gravel or dirt road, Private/gated/no entry, Closed or doesn't go through, Police often here. "Poor quality" is Pavement: "Poor, broken up".
- Three members flagging the same thing (police excepted, it's information only) put the road in a check queue at /admin/roads (linked from your profile next to Spot review). Your own flags (as @mango, the site admin) are accepted the moment you save. "It's fine" dismisses a check; three newer flags bring it back. Accepted checks apply in the app right away: gravel moves the road to Gravel; private, closed, or poor pavement move it off Driver's roads, with the reason shown.
- Not yet: feeding accepted checks into the data pipeline's verdicts, so a rebuild keeps them in the data itself (the app keeps applying them meanwhile).

### 11.39 Heads-ups (2026-11-22)

- My recommendation, since there are few members yet: short-lived notes on the map, called heads-ups. Kinds and how long each lasts: Police and Animal 1 hour, Crash and Stalled car 2 hours, Something on the road 3 hours, Oil or spill 4 hours, Road work and Flooding 12 hours.
- Post from + then Heads-up, tap where it is (tap again to move it), pick the kind, optional note (120 characters). Others can say "Still there" (restarts its time) or "Gone" (two of those end it); the poster can take it down. Expired ones are deleted after a day (hourly job).
- Privacy: heads-ups show without the poster's name, and the table can't be read directly; the app reads them through a function that leaves out who posted. A limit of 20 a day per member. Copy never suggests posting while driving, and nothing checks or blocks it.

### 11.40 Notifications (2026-11-22)

- Your ask: a bell in the top bar with a list at /notifications. It covers follow requests (Accept or Decline right there), new followers, accepted requests; group invites (Join or Decline), join requests (to organizers and moderators who approve), approvals; new events (the whole group), time changes, cancellations, reminders, and the location going out (people going or maybe); new messages (one line per chat, counting up, cleared when you read the chat); Score this road finished; a public spot approved or not; group spot suggestions and acceptances; and "Your flag helped mark X as gravel" when a road check you contributed to is accepted. As site admin you also hear when a road check or a public spot is waiting.
- Direct group invites are new: group settings have "Invite a member" by username (needs the invites permission). Until now groups only had invite links.
- Rows are written only by the database (triggers and functions), so they always match what happened, and nobody is told about anything done by someone they blocked or who blocked them. Opening the page marks everything read; requests and invites keep their buttons until answered. The bell updates live. Read ones are deleted after 60 days, all after 120 (daily job).
- Not yet: email or phone push for notifications (needs the email sender set up for this, and a push service).


### 11.41 Phone card highlight (2026-11-22)

- Your note: on phones the road a card shows can hide behind the cards or the town search. In phone layout only, the road gets a soft glow underneath (it keeps its own color). Revised the same day on your second note: narrower and fainter, since a wide blurred line folds over itself on tight curves, and the other roads no longer dim. Cards light a road only after a swipe. The map doesn't move on its own: the cards list what's in view, so panning would reshuffle them mid-swipe. Desktop is unchanged.
- Phones: dragging the sheet down while a road is open goes back to all roads with nothing highlighted, keeping the same map view.

### 11.42 Account pages in the map panel (2026-11-22)

- Your ask: Groups, People, About, Notifications, Messages, and your profile now open in the map's left panel on desktop, in place of the list, with the map beside them (they moved into `app/(map)`; addresses are unchanged). A chat fills the panel with the message box at the bottom. On phones they open as a full-height sheet over the map.

### 11.43 Installable, with web push (2026-11-22)

- Your ask, after the app-store question: the site is installable (web app manifest, icons from the brand mark, a service worker that doesn't cache pages so the site is always current). On Android Chrome it offers Install; on iPhone it's Share, then Add to Home Screen.
- Web push: the Notifications page has "Turn on notifications" for this device. Every new notification is then also a phone or desktop notification; tapping it opens the right page. A chat pushes once until it's read. iPhones (iOS 16.4 and later) get pushes only from the Home Screen app, and the page says so.
- How it's sent: a trigger on new notifications calls a Supabase Edge Function (`supabase/functions/push`) through pg_net. The function needs no login to call, because it only claims real, unsent, unread notifications (each once, within 15 minutes) through `claim_push`, which only the service role can run. Dead devices are dropped. Push keys: the public key is in `lib/config.ts`; the private key is a Supabase function secret (copy in the gitignored `.env.local`). Signing out removes the device.
- App stores later: once regular phone users ask for it and the report-button question is decided (see 11.13).

### 11.44 Spot and phone fixes (2026-11-22)

- Your notes: (1) phones lose the map's +/- buttons (pinch to zoom; hidden on touch screens only). (2) A spot could only be in groups of one kind. Now a spot can join a private group any time, but can't join a public group once it's in a private one, so a private group's place still never reaches a public group (replaces the all-public-or-all-private rule from 11.25). (3) Only roads go on the public map; places (pins) stay with their owner, groups, and profile. A public road changed into a place comes off. There were no public places when this shipped. (4) Phones: swiping Notifications, Messages, profile, Groups, People, or About down goes back to the full map.


### 11.45 iPhone app top, profile, admin queues, photo galleries (2026-11-22)

- iPhone app, fifth try (your call): the blur is iOS's and stays, so in the installed iPhone app only the top bar is 20px taller in portrait (tuned on his iPhone: 28 too low, 8 let the blur halfway over the logo text; none in landscape) and its contents sit lower (--ios-edge); the blur covers plain dark bar. Full height to the bottom is kept.
- iPhone app, fourth try (same day): the blur looked the same through every status bar setting, so it's iOS 26's own top-edge blur. Now an invisible strip is pinned across the top edge in the installed app only (position: fixed, full width, status-bar height, the top bar's background clipped to text so it paints nothing). WebKit skips the blur when an opaque fixed box sits under the top edge; this is the one fix another project confirmed on an iPhone (gravesisme/planestro#574). Also fixed: a phone-only rule had wiped the top bar's status-bar padding. CSS and markup only: close and reopen the app, no re-adding.
- iPhone app, third try (same day): leaving the status bar key out made iOS reserve the status bar strip, so the app stopped short at the bottom and the blur stayed. Back to full screen (black-translucent + viewport-fit=cover), and the top bar is pinned (position: sticky) with a solid background: reports say iOS 26 then fills the status bar with that color instead of blurring. Needs remove and re-add. Map credit: centered, no dark box; on phones it's the compact (i) form that shows on load and folds away after the first drag (OSM's license needs it on the map; full credits are on About). Phone cards moved up a little to clear it.
- iPhone app, second try (same day): since iOS 26.1, the black-translucent status bar style itself makes iOS draw a blur over the top of installed web apps, and the page can't remove it. Following Apple's advice (WebKit bug 317153), the style key is gone: the status bar is solid, in the color of the page's top edge (the dark top bar). The safe-area padding below stays for the bottom home bar and is harmless at the top. Needs remove and re-add on the phone.
- First try: newer iOS draws installed web apps under the status bar and blurs what's behind it, which blurred the top half of the top bar. The app now fills the screen on purpose (viewport-fit=cover, black-translucent status bar): the top bar's dark background reaches up behind the status bar and its contents sit just below it (env(safe-area-inset-top)), so the blur covers plain dark color. Bottom items (cards, buttons, sheet, map credit) clear the home bar. Both spaces are zero on other devices; desktop is unchanged.
- Profile: the avatar in the top bar opens your profile as others see it (Instagram style), with Edit profile (the old /me page) and Your spots buttons. Recommendation taken for phones: Your spots lives on your profile next to Edit profile. The profile's Spots tab still shows only what others see.
- Site admin: spot review and road checks moved from the profile page to a collapsed box at the bottom of Notifications, showing what's waiting and links to the full review pages.
- Photos: vehicle photo strips have previous/next arrows on desktop (phones swipe), and the full-screen viewer is a gallery (arrows, arrow keys, swipe, "2 / 3") for garage photos and the Photos tab.

### 11.46 Phone polish and the Scenic floor (2026-11-23)

- Your notes: (1) the map credit's (i) sits at the right once the credit folds away, a few pixels below the cards, with no focus ring when tapped. (2) Phones: when the map moves and the card under your thumb is no longer the highlighted road, the highlight clears. (3) Tapping the logo while already on the map is a soft refresh: closes what's open, clears highlights, closes the sheet, back to the starting view, and lets go of the tap. (4) Phones: a group's Chat tab opens the sheet to full height with the tabs at the top and the message box at the bottom edge. (5) The Scenic list only shows roads scoring Scenic 50 and up (below that they don't look scenic).
- Install button: a download icon in the top bar of the mobile website only (not the installed app, not desktop). Android Chrome opens its own install prompt; iPhone, where a site can't start the install, shows the three steps (Share, Add to Home Screen, keep Open as Web App on). To fit it, Groups is an icon on phones (desktop keeps the word) and the icons sit a little closer.

### 11.47 Desktop group chat fills the panel (2026-11-23)

- Your note: a group's chat on desktop had empty space under it. The chat now fills the map panel down to its bottom edge.
- Your follow-up: it still meant scrolling down to reach it. Now the chat takes whatever height is left under the group's header and tabs, so the message box sits at the panel's bottom edge with nothing to scroll, on desktop and in the phone sheet. Long chats scroll inside the chat. On a very short window the chat keeps a usable height and the page scrolls instead.

### 11.48 Spot colors say whose a spot is (2026-11-23)

- Your call ("Build it"): spot colors stop being a single gradient and start meaning something. All are cool colors, so they never read as a road score (the warm Driver's road ramp).
  - Your own spots are teal.
  - Each group gets its own color from a palette of seven (Sky, Blue, Indigo, Violet, Cyan, Green, Ice). A new group gets the color its creator's groups use least; organizers can change it under Manage, Group settings, Spot color.
  - Spots on the public map are light slate.
- Road spots: the center line keeps the road's score color when the road is a rated one (your own on-request score, else the road's Overall); the owners' colors are the outline. A road in several of your groups wears one band per color, side by side.
- Places: the map pin is split into equal slices of its owners' colors. The list badge and spot page use the same colors (a ring around score badges, slices on dots).
- Save on road pages: next to Share, saves the whole road to Your spots or straight into one of your groups (suggested if you can't add spots there yourself). One spot per road, so saving it to more groups reuses it; trim it to a stretch later from Your spots. Only roads go on the public map, so places still can't be submitted there.
- Database: groups.color (0 to 6), picked by a trigger at creation, organizers update it.

### 11.49 Map credit centered under the cards (2026-11-23)

- Your note: the (i) and its credit text sit centered in the gap between the cards and the bottom of the screen (on an iPhone, 22px above and below). MapLibre's own 10px margin under it is dropped on phones.

### 11.50 The map starts on the mainland (2026-11-23)

- Your note: the starting view and the logo's reset no longer include Hawaii. They frame the lower 48, centered over the middle of the country. Hawaii's roads are still on the map; pan or search to get there.

### 11.51 The installed app's top: search, messages, you (2026-11-23)

- Your pick from the prototypes (K, "Messages icon + you"): the installed phone app has no top bar. The map runs up under the status bar like Google Maps, with a floating search (the logo on its left goes home, the same soft refresh as before), a round messages button with its unread count, and your avatar with the notification count on it, like Instagram. Under them: Driver's roads, Scenic, Gravel and List as pills.
- Tapping your avatar opens a menu: Your profile, Edit profile, Notifications (with the count), Your spots, Groups, People, About and map credits. Signed out, it shows Groups, People, About and Sign in.
- Only in the installed app held upright, and only on map pages (sign in and site admin keep the top bar). Turned sideways, desktop and the mobile website are unchanged. To try it in a phone browser, add ?app=1 to the address (?app=0 turns it off).
- The search is still the town and city search for now; searching roads, groups and people from it (prototype H) is a later step.
- Your note: the iPhone's blur under the status bar reached the middle of the search text. The installed iPhone app moves the search, pills and avatar menu 14px lower, so the text starts where the old top bar's did (the spot you called perfect, 11.45). Other phones are unchanged.

### 11.52 Spot outlines: rings, thinner, hollow when unrated (2026-11-23)

- Your notes from the phone: the side-by-side color bands looked off. They split apart at the ends, crossed over where a spot loops back (Fern Avenue's median), an unrated spot (Clyde Fant) looked like a solid fat line next to the rated ones, and all spots felt thick.
- Now each owner color is a ring around the line, yours innermost, so ends and loops close cleanly. Rated spots keep the score color in the center; unrated spots have a dark center (hollow), so they read as "not rated yet". Thinner: the center is 2 to 4px and each ring adds 1.5 to 2.5px a side (zoomed out to in), down from 8 to 16px for the whole spot.
- Colors follow the Show choices: with Mine off, your spots drop the teal ring; with a group off, that group's color goes away. A spot with nothing left on shows the light slate public color.

### 11.53 Spot list markers line up (2026-11-23)

- Your note: in Your spots, names sat right against rated roads' score badges, which were much bigger than the plain spot dots. Every marker now sits in the same 52px column: score badges are smaller (36 by 22) with room for their owner ring, and all names start at the same spot.

### 11.54 No contact autofill in the search (2026-11-23)

- Your note: iPhone kept offering to fill in your contact card in the search. Safari ignores autocomplete=off and guesses from the field's words, so "Find a town or city" looked like an address form. The search now reads "Find a place", has its own name, and turns off autocorrect and spell check (place names were getting "fixed").
- The installed app sometimes showing solid bars at the top and bottom between pages matches a known iOS 26 bug in Home Screen apps (WebKit bug 301994, reopened, no working fix yet). Closing and reopening the app clears it. Nothing changed in the app for this.

### 11.55 The map starts on you (2026-11-23)

- Your note: grab the location the first time the app opens and center on it, with no tap if possible. Opening the home map now asks the phone for your location right away (the system prompt is the one tap the browser requires). Allow, and the map centers on you about 50 miles across, with distances measured from you. After that it centers on you every time you open the app, without asking, while location is allowed. If you say no it never asks again on its own; the locate button still works.
- Links to a road, spot or page keep their own view, and a search or tap made while the location loads wins. Only "already asked" is saved on the device; the location itself stays in the page's memory, as before. About updated to say so.

### 11.56 All roads flies back out (2026-11-23)

- Your note: "All roads" closed a road but left the map zoomed in on it. Now All roads (on a road or a spot) closes it and flies the map smoothly back out: to the area around you, at the same zoom the app opens at, if your location is set (your own location, a point you set, or a town you searched); otherwise to the whole mainland (no Alaska or Hawaii), fitted between the search and the list on phones and on desktop. The list then shows every road in that view.
- The logo still returns to the full map as before; no Back button. The location stays in the page's memory only.
- Tested on a phone (website and installed-app layouts) and on desktop, with location set and not set.

### 11.57 No profile choice for private-group spots (2026-11-23)

- Your note: adding a spot in a private group still offered "Show on my profile". A private group's spots never show on a profile (the database already turns it off), so the spot form now leaves the checkbox out and says the spot stays off your profile. This covers adding a spot from a private group's page and editing a spot that's in a private group from Your spots.

### 11.58 Score a road from Your spots (2026-11-23)

- Your question: Your spots showed "Submit to public map" but no way to score a road. "Score this road" had only ever been on the spot's own card (open the spot on the map), so it was easy to miss. Your spots now shows it too, on a road you picked off the map or drew, then "Waiting to be scored" or "Being scored", then "Scored 72" (opens the spot with its scores). Suggested roads already have scores and show nothing extra.
- Recommendation taken: scoring stays separate from the public map. A score is seen only by people who can already see the spot (you, your groups, your profile), and the public map is a bigger step with a review, so tying the two together would make people publish just to get a number.

### 11.59 Score and publish roads from a group page (2026-11-23)

- Your note: members should be able to score a group's roads from the group page, and public groups should have "Submit to public map" there (not private groups). The road may not be in your own spots, but whoever asks gets the notification when it's scored.
- Any member can ask for a score on a road the group has accepted (not one only suggested), with the same 20-a-day limit. The notification now reads "<road> has its scores", since it may not be your road.
- "Submit to public map" shows on a public group's roads for its spot managers and for the road's owner. Private groups don't show it, and the database now refuses it there too unless the road's owner does it (owners still decide about their own roads, from Your spots).
- The note beside "Score this road" on a spot's card has a 12px gap and wraps in its own column beside the button instead of under it.

### 11.60 Editing a scored road keeps its score (2026-11-23)

- Your note: renaming a road you'd scored cleared its score. The editor sent the road's line again on every save, and any new line clears a score. Now saving a road you didn't change (name, notes, profile) leaves its line alone, so the score stays. If you change the road itself (draw, trim, extend, pick another), the editor warns that its score will be cleared and needs scoring again.
- Tested on the local database: renaming a scored drawn road kept the same line and its score; undoing a point showed the warning.

### 11.61 Swiping down a group or profile goes home (2026-11-23)

- Your note: minimizing a group or profile page should just go back to the default view. On phones (browser and installed app), swiping a group's or a person's page down to the bottom now opens the home map, like the account pages already did, instead of leaving a thin strip with the page's name. Dragging to half or full still stays on the page. Event pages and Your spots keep the strip.

### 11.62 @mentions in chats (2026-11-23)

- Your note: be able to @ usernames in messages and chats. Typing @ in a direct or group chat shows the people in that chat (by name or username, up to six); tap one, or use the arrow keys and Enter or Tab, to put in their @username. Escape closes the list.
- Mentions of people in the chat show as links to their profiles, and your own @username is highlighted when someone mentions you.
- The person mentioned gets "<name> mentioned you in <group>" (or "mentioned you in a message" in a direct chat) instead of the usual new-messages note, so one message never makes two notifications. Reading the chat clears it.
- Only people in the chat can be mentioned and told. Blocks hold both ways: nobody across a block is suggested or told. Email addresses and @ inside words don't count, and one message tells at most 20 people.
- Mentions are found when a message is sent; editing a message later to add a mention doesn't notify anyone.

### 11.63 Map styles (2026-11-23)

- Your note: prototype map themes inspired by Forza Horizon and Burnout Paradise maps. After three rounds of prototypes you kept Relief, Golden Hour, Evergreen, Moonlight, Soft Neon, Road Atlas and Trail Map (dropped: Terrain, Night Satellite, Ink, Blueprint, Alpine, Riso Print).
- More options now has a Map style picker with those seven plus Night (the map as it was). Relief is the default: the night map with the hills shaded in. The choice stays on the device, and the map repaints in place without reloading; spots, heads-ups and the satellite switch keep working in every style.
- Every style except Night shades hills from the free Terrain Tiles on AWS Open Data, credited on the map and on About. Road Atlas adds green dots beside roads scoring 70 or more, the old atlas mark for a scenic route.
- Points, badges and collectibles are a proposal for review (Rep, road-sign levels and badges, landmark stamps, barn finds); nothing is built for them yet.

### 11.64 Grey driver picture for profiles without one (2026-11-23)

- Your note: profiles with no profile picture get a default grey driver avatar. Instead of the first letter of the name, they now show a grey driver in a helmet behind the wheel, everywhere a profile picture shows (profiles, chats, the @ list, people lists).
- Groups without a picture keep their first letter.

### 11.65 Scenic score v2 (2026-11-23)

- Your note: roads right next to the ocean didn't score as scenic, and other things like that could make the Scenic score more accurate. The first score only counted trees, water (any pond), protected land and scenic byways, so ocean roads with no trees, deserts, red rock, and alpine passes scored low (Pacific Coast Highway at Laguna Beach 38, Monument Valley 35, Valley of Fire 12).
- Scenic v2 is a separate pass over the finished exports (pipeline/scenic.py) and adds: Terrain (how much the land rises and falls within 1.5 km, USGS elevation), Big water (open water filling a fifth of the land within 1 km, counted in full only when water also fills about 40% of the land within 3 km, as along the ocean, the Great Lakes and lakes like Tahoe; a small lake counts partly and a pond hardly at all), Open country (desert, rock, grassland, shrubs, snow, counted only where the land rises and falls, so flat farmland and prairie don't), Views (road above the land around it), and a Built-up penalty (buildings and pavement within 150 m; an ocean view loses less of it).
- The parts combine so any one striking thing makes a road scenic and more of them add up without passing 100. Weights were tuned against a check list (pipeline/scenic_refs.toml) of 34 famous scenic drives and 15 flat farmland and suburb areas, and a random sample of 1,500 roads so the Scenic list grows only a little (22% of roads to 29%). Run scripts/scenic_check.py to see the table.
- Results on the check list: famous drives average 60 to 97 (Big Sur 95, Going-to-the-Sun 97, Beartooth 91, Valley of Fire 75, Monument Valley 71, Big Bend's River Road 60), except Lake Mead's Northshore Road (24, open desert a few miles from the lake). Flat farmland and suburbs average 2 to 25. Suburban wooded roads drop (Cobbs Creek Parkway 61 to 17); flat pine forest with ponds drops a little (about 60 to 48).
- South Dakota as a test: the Scenic list grows from 26 roads to 192, mostly the Black Hills and Badlands (148). Roads by the eastern prairie lakes mostly land at 45 to 60 (South Shore Drive at Clear Lake 43 to 56); a few causeway roads with lakes on both sides reach the low 70s.
- Road pages list the new parts (along the coast or a big lake, mountains or hills around, open desert or range country). Overall moves at most 2 points (Scenic is 2% of it).
- Known gap: the Natchez Trace Parkway isn't marked as park land or a byway in our data, so it stays about 44.
- Viewpoints, cliffs and waterfalls from OpenStreetMap would need the state map files again (most were cleaned up), so they're left for later.

### 11.66 Site stats for the admin (2026-11-23)

- Your note: a dashboard on your profile with stats about the website: traffic and other useful or fun things to watch. Only admins can see it.
- Site stats lives at /admin/stats. Open it from Site stats in the You menu, under Account on Edit profile, or from the site admin box at the bottom of Notifications. Anyone else gets Not found, and the database refuses them too (admin_stats checks the site admin list).
- Shows: visits and active members today and this week; a day by day chart (visits, page views, active members, new members, road reviews, heads-ups, spots, messages) with 7, 30 or 90 days and a table view; people (accounts, private profiles, follows, garages, photos, push notifications on); most viewed pages and roads; most reviewed roads; spots, heads-ups and road checks; groups, drives, RSVPs, messages and notifications; top contributors (public things only: reviews, heads-ups, public spots); the most common makes in garages.
- Traffic: there was no analytics before. Instead of a third-party tracker, the app now keeps an anonymous count: each page shown adds one to (day, kind of page), and road pages also to (day, road). A visit is one browser session. Nothing about the visitor is kept: no account, IP address, device, location, cookie or referrer, and ids, usernames and invite links in the address are never kept. Browsers with Do Not Track or Global Privacy Control aren't counted, and the page has a switch to leave your own visits out on that device. Road counts are deleted after 120 days, page counts after 400.
- Active members are counted from what the app already keeps (signed in, rated, posted, voted, saved, followed, joined, or read a chat that day). Only totals are shown; no message text, locations, private spots or group members.
- The counter can't tell people apart, so it shows visits, not unique visitors. Vercel Web Analytics (also cookieless) could add unique visitors, countries and referrers later if wanted; it would need turning on in Vercel and a line on About.
- Days run on UTC time.

### 11.67 Google listing and a faster phone load (2026-11-23)

- Your note: Google listed the site with an http address and no icon, and PageSpeed scored phones 34 for performance (main content after 6.9 seconds, the page frozen about 4 seconds while it loads).
- Listing: the site already sends http to https; nothing told Google the official address. Now every page names its https address (canonical), robots.txt points to a sitemap of the main pages and the top-rated roads, and private pages (account, messages, invite links, admin) stay out of search. A favicon.ico (16, 32 and 48 px from the app icon) sits where Google looks for one. Google picks these up on its next crawl; Search Console can ask for it sooner.
- Phone load: the road cards waited for the page's scripts, the road data file (900 KB) and a database call before showing, and phones first drew the desktop layout. Now the data index and the top 24 roads are in the page itself, and the home map has the phone layout from the first paint (CSS decides before the scripts run). In a phone test (slow 4G, 4x slower processor) the first road card shows at about 1.3 seconds instead of 6.1. The full list and the map load after, as before.
- Pages opened on request (a road, a profile) don't carry the seed; they load as before.

### 11.68 Site stats: unique visitors, more time windows, more chart options (2026-11-23)

- Your note: add unique visitors with Vercel Analytics, give more options for the time window, and make the graph with more options.
- Vercel Web Analytics is added to every page (cookieless). It gets the same cleaned-up addresses as our own counter: group, drive, chat, profile and invite ids become placeholders, the ?part and #part are dropped (they can hold spot ids), and admin pages send nothing. Road pages keep the road (roads are public). Do Not Track, Global Privacy Control and "don't count my visits on this device" turn it off too. Vercel only gets a referrer when the visitor came from another site.
- Site stats asks Vercel for unique visitors (total, per day, week or month), where visitors came from, and phones vs computers, through an admin-only route (/api/admin/visitors) that checks you're the site admin first; the Vercel token stays on the server. Until it's connected, the Traffic section shows the three setup steps.
- To connect it: turn on Web Analytics in the sunday-line project on Vercel, make a Vercel access token, add it as VERCEL_ANALYTICS_TOKEN (plus VERCEL_ANALYTICS_TEAM if the project is under a team), and redeploy. The free plan keeps one month of Vercel data, so unique visitors stop at a month back; our own counts go back further.
- Time windows: Today, 7 days, 14 days, 30 days, 90 days, 6 months, 1 year, All time, or Pick dates (from and to). The headline numbers follow the window.
- The chart: pick what to show (unique visitors, visits, page views, active members, new members, reviews, heads-ups, spots, messages), group by day, week or month, bars or line, each period or a running total, compare with the same length of time just before (dashed line, with up or down %), an average line, or every chart at once (tap one to open it). Tap or hover a bar for its number; the table view follows the options.
- Active members (and unique visitors) count each person once per day, week or month, so they have no running total.

### 11.69 Recent reviews and road hazards for the admin (2026-11-23)

- Your note: as admin, a spot in the notifications you can collapse that shows when people give reviews, and one for road hazards too; it might be removed or grown into something bigger (like their stats) later.
- At the bottom of Notifications, under the review queues, two boxes only you see: "recent reviews" (how many this week) and "road hazards (heads-ups)" (how many are up now). Each opens and closes, and stays the way you left it on that device.
- Recent reviews: the 25 newest or most recently edited road reviews, with the road (linked), how far they'd drive for it, best around here, pavement, traffic, flags, the note, who wrote it (linked) and when. Reviews are already public with their author, so this needed nothing new in the database.
- Road hazards: the 30 newest heads-ups, up now or ended (ended ones are deleted a day later), with the kind, the note, the nearest town (worked out on your device from the town list), whether it's up and for how long, and the still there and gone votes. Like on the map, it never says who posted one; the new database function (admin_recent_heads_ups) doesn't return the poster at all and refuses everyone but the site admin.
- It's one self-contained piece (components/AdminActivity.tsx) so it can be removed, or grown into a stats view, without touching the rest.

### 11.70 Installed iPhone app: no black strip at the bottom after coming back (2026-11-24)

- Your note: the Home Screen app sometimes isn't full screen: the top is fine but the very bottom is black. It happens most when the app has been open a while and you come back to it.
- Cause: a known iOS bug in installed web apps. After the app has been in the background, iOS can hand the page a shorter screen than it really has until the app is closed and opened again. Other apps hit the same thing (bulwarkmail/webmail#1226).
- Fix (components/ViewportHeal.tsx, installed iPhone app only): the app remembers its tallest height at each width. When it's shown again, or a text box closes, and the screen is shorter than that, it hides and shows the page once, which makes iOS measure the screen again. Scroll positions are put back, so nothing jumps. It does nothing while you're typing, and nothing on the website or on other phones.
- No re-adding needed: close and reopen the app once to get the update.

### 11.71 Your location after a drive (2026-11-24)

- Your note: driving to a road with the Home Screen app, your dot stayed where you left from, and the center-on-me button didn't move it.
- Cause: once the app had your location, the button only re-centered on that saved spot and never asked the phone again. The phone was also allowed to answer with a location up to 10 minutes old.
- Now the button centers on the last spot right away, then always asks the phone for a fresh fix (GPS, nothing saved), and moves the map if you've moved more than about 100 m. If GPS is slow it takes the phone's rough location from the last minute instead.
- Coming back to the app with your location on updates your dot and distances quietly; the map stays where it is. Opening the app accepts a location up to a minute old (was 10).
- Still only in the page's memory: never sent anywhere or saved. Nothing follows you continuously.

### 11.72 Site stats days run on Central time (2026-11-24)

- Your note: Site stats showed all 99 page views and 54 visits as today and none on earlier days, though you'd seen views the day before.
- The counts were right; the days were UTC. UTC's day turns over at 6 pm Central (7 pm in summer), and the counter went live at 11:15 pm Central on Nov 23, already Nov 24 in UTC, so every view so far was filed under Nov 24.
- Recommendation taken (your pick): days now run on Central time. The counter files each view under the Central date, and the stats ("today", 7 days, the chart, date ranges) are built in Central time; the Vercel visitors range uses Central dates too. Views already counted stay on the day they were filed under, since the counter keeps only the day.
- Also from your note: the Vercel token goes in Vercel's environment variables (Settings, Environment Variables, Production), not GitHub's Actions secrets, then a redeploy. The GitHub secret isn't used and can be deleted.

### 11.73 Group invites show who you're inviting (2026-11-24)

- Your note: in a group's Invite a member, typing the @username should drop down a list with the display name, username and profile picture, so you invite the right person.
- Typing two or more letters (with or without the @) lists up to 8 matching people under the box, each with their picture, name and @username, using the same people search as the People page (blocked people never show). People already in the group say so.
- Tap one (or use the arrow keys and Enter) to fill in their @username; a line under the box then shows "Inviting" with their picture and name. Typing a username by hand and pressing Invite still works as before.

### 11.74 Site stats by the hour (2026-11-24)

- Your ask: group the Over time chart by hour.
- The page-view counter kept only the day, so it now also keeps a count per hour (Central time) and kind of page. Still anonymous: nothing about who, where, or what device. Hourly counts are deleted after 90 days. About now says the hour instead of the day.
- Group by has an Hour option for windows of 14 days or less (Today picks it on its own). Sign-ups, reviews, heads-ups, spots, messages and active members have their own times, so their past hours show too; page views and visits by the hour start when this went live (Nov 24, about 3 PM). Hours later today show as no data. Unique visitors from Vercel come by the day, so they sit out the hourly chart.

### 11.75 New message button, and messages to private profiles wait for a follow (2026-11-24)

- Your note: a + in Messages to start a chat with people you've never messaged; you can message people you don't follow, but they only see it when they accept your follow request; public accounts get messages from anyone. Follows don't go both ways, so recommendation taken:
- Public profiles: a new chat lands in their inbox right away (their "Who can message me" setting still applies, as before).
- Private profiles: a chat from someone who isn't their approved follower, and whom they don't follow, waits. Your first message also sends them a follow request (if you haven't). They don't see the chat, its messages, or a message notification until they accept; then it shows up with everything you sent and one "new messages" notification. If they decline, it never shows and nobody is told. Going public shows all waiting chats; following you (or asking to) shows yours.
- Your side: the chat and the inbox row say Waiting, with "They'll see your messages when they accept your follow request."
- Once a chat has shown up it stays, even if a follow ends later. Blocks still stop everything.
- The + opens a picker: search anyone by name or @username (blocked people never show); with no search it lists people you follow and who follow you. Each row has the picture, name and @username, and says when messages would wait or when they aren't taking messages from you.
- Database tests: supabase/tests/database/message_requests.test.sql (22 checks).

### 11.76 Better push notifications (2026-11-24)

- Your note: pushes read "Sunday Line / from Sunday Line / alex asked to follow you" every time. The top line is the app's name and the "from" line is added by iOS for Home Screen web apps; neither can change. The bold title was always "Sunday Line" from our sender.
- Titles now say who or what it's about, and the text says what happened: "Alex / Asked to follow you", "Night Crew / Alex: Ride Sunday?", "Sunday at Big Bend / Canceled", "Road check waiting / Old Jena Road (gravel or dirt)".
- Message and mention pushes show the start of the latest message (up to about 140 characters), or "Sent a photo", like iMessage. It shows on the lock screen.
- The installed app's icon shows the bell's number, set by each push and kept up to date while the app is open; it clears when everything is read.
- iOS doesn't show pictures or buttons in web app notifications, so those stay as they are.

### 11.77 Event times in pushes (2026-11-24)

- Your go-ahead on the gap found in 11.76: pushes were written on the server in UTC, so a 9 AM Central drive could read 3 PM.
- Event pushes now use the event's own time zone and name it: "Coming up: Sun, Nov 29, 9:00 AM CST". The list in the app already showed the right time and is unchanged.

### 11.78 Bounties and rep (2026-11-24)

- Your note: a Bounties section listing the nearest roads that need a check for the most rep (Moon Lake Road near Bossier scores 55 but sits in Needs a check), with rep that adds to the app's credibility and doesn't invite fake accounts or misinformation. Recommendation taken: rep is paid for being right, never for agreeing.
- Rep: flags still need three members to reach the site admin's road check queue, and nobody earns anything until the admin accepts the check. Accepting pays everyone whose review flags it: a bounty pays a fifth of the road's Overall score (Moon Lake Road 11), other checks 5. A check that's turned down (or an accepted one undone) costs each flagger 3; poor pavement, being opinion, costs nothing. Flags made after a check is settled earn nothing, and nothing is paid twice.
- Against farming: accounts earn only for flags made once they're a week old, at most 50 points a day; their flags still count toward the queue. Extra accounts can't confirm their own flags (only the admin accepts), and wrong answers lose rep. No public leaderboard.
- Trusted checker: 5 or more confirmed checks and at least 80% right. Shown on profiles (next to rep and how often their checks were right) and next to their reviews on road pages.
- Bounties: a new list view (Bounties chip and app pill) of roads whose surface needs a check, best first, each with its rep. A road page that needs a check has a Bounty box saying what to check, and that a locked gate or No trespassing sign is a full answer (never go past one), answered after the drive.
- New flag "Paved, I checked it", offered only on roads that need a check: accepted, it moves the road onto Driver's roads. Before this a check could only take a road off a list.
- The admin queue shows what each check pays and charges. The "your flag helped" notification (and push) adds the rep.
- Also fixed: a road page opened from a link showed the road as the data files have it, without members' accepted checks (private, gravel and so on); it now applies them like the map does.
- Local: supabase/seed.sql adds two test members (tester, dupper) after a local reset. Database tests: supabase/tests/database/rep.test.sql (21 checks).

### 11.79 Find a road (2026-11-24)

- Your note: "Find a place" only searched towns. Search roads too; an address should open the road it's on, if we have it; towns stay on top ("dallas" is Dallas, TX before roads starting with Dallas); still no autofill.
- The tile step now writes each state's road names to a small file next to the road squares on GitHub Pages (names-XX.json: name, nearest town, position, score, square; 16 MB for all states, Texas about 380 KB compressed). The search box loads only the states in view, or the state typed ("Moon Lake Rd, LA"), and searches on the device like the town search; nothing typed leaves it.
- Results: towns and states first, then up to five roads (every word typed matches the start of a word in the name, in any order; "Rd" and "Road", "Hwy" and "Highway", "CR" and "County Road" match each other), nearest first.
- A street address ("1234 Moon Lake Rd, Bossier City, LA") lists the road with that name within 25 miles of the town first, marked "The road at this address", then the town. Most homes are on streets we don't score, so then only the town shows.
- No "address", "street", "city" or "town" in the box's label or placeholder ("Find a place or road"), so iOS doesn't offer to autofill.

### 11.80 Street map when a blocker blocks it (2026-11-24)

- Your note: on desktop Firefox the street map was gone; only the road lines and hill shading showed.
- Cause: on 2026-11-24 the EasyPrivacy filter list (on by default in uBlock Origin, and used by Brave) added a rule blocking tiles.openfreemap.org/planet, where every street tile comes from. It blanks every site that uses OpenFreeMap; it's reported upstream (easylist/easylist issue 26522).
- Fix: before a map is made, the app asks OpenFreeMap for its tile list. A blocked request fails at once; then the map loads the same tiles through this site (/streets, a rewrite to OpenFreeMap in next.config.ts). Browsers that aren't blocked still get the tiles straight from OpenFreeMap, so the site's bandwidth only carries blocked visitors.
- Checked in Firefox with uBlock Origin: blank before, full street map after.

### 11.81 Fixes from the project review (2026-11-24)

- Your note: look over the whole project for what needs improving. Three reviews (security and privacy, the app, data and operations) found no leak of private data; these are the fixes from the "fix now" list.
- Push notifications: the sender couldn't read messages, events or notifications, so pushes went out without the message text, the event's time zone, or the count on the app icon. The database now hands those over with the notification (claim_push).
- Meet locations: a spot in a private group can no longer be a public group's meet spot (the same rule as adding it to the group), since the meet spot is copied to everyone who joins.
- Rep: each flag is timed when it's added, not when the review was last saved, so re-saving a review can't make a new account's flag count as a week old, or bring a dismissed check back. Who was flagging a check when it reached the queue is remembered, so taking a flag off before a dismissal still costs the 3 points; undoing an accepted check takes back what it paid from everyone it paid.
- Opening a road on a weak signal: if its full data can't load, the panel says so with Try again, instead of the whole page going blank. Error pages catch anything else.
- Road links after rebuilds: a road's ID comes from the OSM nodes at its ends, so a rebuild that joins or trims a road changes it; the last one changed about 12,900. Each release now records where every vanished road went (the new road sharing the most of its OSM ways; pipeline/moves.py, moved.json), and old links redirect there. Backfilled from earlier releases: 12,533 old IDs redirect (97% to a road of the same name); 401 roads were dropped outright. No member's review, check or public spot pointed at an old ID.
- Posted speeds: a road was labeled "posted" with up to a quarter of it estimated, and its range could include the estimate. Now "posted" means at least 95% posted, the range comes from the posted stretches only, the FHWA line shows only on posted roads, and a state's default-speed law only on default roads. This takes effect with the next rebuild.
- The admin stats test no longer depends on whatever else is in the local database.

### 11.82 Speed, messages, accessibility and operations (2026-11-25)

- Your note: the "worth doing soon" list from the 11.81 review.
- Phones: road squares loaded while panning are now let go past 64 (a dense one is about 2 MB), keeping the ones in view and the open road's; squares load nearest the middle of the view first. The road list is rebuilt only when the view moves onto different squares, not on every pan, and "Show more" starts over only when the filters change.
- Messages: coming back to the app fetches what came in or changed while it was in the background and reconnects live updates. A chat that can't load offline says so with Try again, instead of "isn't available".
- Notifications: road names come from a small endpoint (/api/road-names), not the 1.8 MB road index and whole road squares.
- Accessibility: a closed sheet is hidden from screen readers and Tab; the You menu keeps focus steady and returns it to its button; fine print is lighter (4.5:1 contrast or better on every panel); direction links are 44 px tall; text boxes are 16 px on touch screens so iOS doesn't zoom; score names and the Candidate chip open their explanation on tap (phones can't hover); the map credit button shows a focus ring for keyboard users.
- Road score queue: one bad road no longer stops the run, and a job that dies on its last try is marked failed instead of staying "scoring" forever.
- National rebuild (scripts/rebuild_national.py): stops at the first failure (a state that didn't export, Scenic, a missing state, tiles) and says so; runs the Scenic v2 pass itself (states already at the current version are skipped); no longer tries Shreveport.
- Backups: scripts/backup_db.ps1 saves the live database (structure, all app tables, accounts, roles) to E:\sunday-line-backups\<date>, keeping the newest 8. A Windows task runs it Sundays at 3 AM (or when the PC is next on). Photos in Storage aren't included.
- Tests run on GitHub on every push (types, app tests, pipeline tests, database tests). A health check runs every three hours (the site, its road data, the road squares on GitHub Pages, the push sender and database); if anything fails, GitHub emails you.

### 11.83 Keep a road for no signal (2026-11-25)

- Your note: save a road for offline use, since good roads often have no signal.
- A download button next to Save on each road's page keeps that road on the device: its square (all its details), the street map, labels and terrain shading along it (zoomed in, a ring of tiles around the road; zoomed out, just the road's own tiles), and the app's own files. Tap again to remove it; files another kept road still uses stay. A short 2-mile road in Texas takes about 6 MB, half of it the road square, which holds every road nearby.
- The service worker (public/sw.js) now answers when the network doesn't: pages and data still come from the network first (within 6 seconds), so the site stays current; offline it opens the saved home page, and the map uses the kept tiles.
- With no signal, the home list shows "Roads kept on this device" at the top (raised on phones). Phones often report being online with no data getting through, so the app asks the site itself whether it can be reached.
- Kept roads are listed in this browser's storage only; nothing about them is sent anywhere.
- Checked in Chromium with the network fully off: the app opened, listed the kept road, and opened it with the street map, labels and terrain. Not yet checked on an iPhone.

### 11.84 Private members' reviews: public, but anonymous (2026-11-25)

- Your decision: private members' reviews stay public but anonymous.
- A review's row (with its author) is readable only by people who can see that member's profile (public members, approved followers, themselves) and the site admin. Everyone still reads every review's text through road_reviews(), which leaves the author off when you can't see their profile, and every review still counts in a road's summary (road_community now runs as its owner; it has no authors in it). Speed reports follow the same rule.
- Before this, anyone could list a private member's reviews through the database, which showed where they drive.

### 11.85 Day route builder (2026-11-25)

- Your ask: a day route builder.
- On a road's page, "Add to day route" (in Get directions). /route lists the roads, up to 20, with up and down, drive it the other way, remove, "Shortest order" (from your location if it's set; each next road is the one with an end nearest where the last one finished), "Keep all offline", and Clear. A "Route (N)" chip on the home map opens it, and the route's roads show on the map.
- Directions: one Google Maps link with each road's two ends as stops, from wherever the phone is. A link holds 9 stops plus the destination, so longer routes come in parts of five roads. Apple Maps and Waze can't take several stops from a link; each road keeps its own directions for them.
- The route stays in this browser's storage; nothing about it is sent anywhere.

### 11.86 Heads-ups on your saved roads (2026-11-25)

- Your ask: heads-up alerts on saved roads.
- When someone posts a heads-up within about 250 m of a road in your spots, you get a notification (and a push, if they're on): "Something on the road reported on Lake Loop". It says nothing about who posted it, and your own heads-ups don't notify you. The database measures from the heads-up to the saved road's line (private.decode_line, private.meters_to_line).

### 11.87 Meets with a route (2026-11-25)

- Your ask: meets with a route.
- An event can hold the roads the group will drive, in order (event_roads, set with set_event_route by event managers, up to 20). In the event form: "Use my day route", remove roads, or clear. Members see the route at the same time as the location (event_location_visible); people outside the group never do.
- The event page lists the route, draws it on the map, opens it in Google Maps starting from the meet spot, and can copy it to your own day route.

### 11.88 Roads I've driven (2026-11-25)

- Your ask: roads I've driven.
- A Driven tab on profiles: the roads someone's reviews say "I drove it" on, newest first, with dates, and "Show on the map" (the 40 most recent). Private profiles show it only to approved followers, like the garage and photos (roads_driven()).

### 11.89 The profile menu closes the list (2026-11-25)

- Your note: in the installed app, tapping your picture (the menu with notifications, groups and people) should close the road list if it's open.
- It does now, on the home map: the list tucks away and the menu opens over the map. Checked in the installed-app layout (?app=1) on a phone-sized screen.

### 11.90 Road list pills: double tap or hold opens the list (2026-11-25)

- Your ask: double tapping Driver's roads, Scenic, Gravel, or Bounties (installed app) opens the list, and a long press too.
- A single tap still just picks the list, with no wait. A second tap on the same pill within 0.35 s, or holding a pill for half a second, also opens the road list full. Moving your finger (scrolling the pills) cancels a hold, and the pills no longer bring up the phone's copy menu or zoom on a double tap.

### 11.91 Your menu opens on top of any sheet (2026-11-25)

- Your report: on the iPhone app, tapping your picture with a list (or a road, group, and so on) half open put the menu behind it.
- Why: the menu was inside the floating top bar, which sits below the sheet, so no sheet but the home list (closed by 11.89) ever got out of the way.
- Now the menu opens on the page itself, over everything, with the rest dimmed. Closing it leaves whatever was open exactly as it was. The 11.89 step that closed the list is gone, so it works the same everywhere.

### 11.92 No slurs in usernames (2026-11-26)

- Your ask: you can't create a username with slurs; curse words are okay.
- The database refuses them (private.username_has_slur, check username_not_allowed), so no app or script can get around it. The profile form says "That username isn't allowed." as you type and won't save (lib/usernameWords.ts, the same lists).
- Covered: racial and ethnic slurs, anti-gay and anti-trans slurs, and "retard". Number swaps count as letters (n1gg3r), repeated letters still match, and underscores don't split a word. Short ones that turn up inside ordinary words ("spicy", "raccoon", "Montenegro", "Japan") only count on their own or set off by underscores, so a few run-together forms get through; that's the trade for not blocking ordinary names.
- Curse words stay allowed. Display names, bios, and everything else people write are still not checked.
- Every live username passed the rule before it went on (13 checked).

### 11.93 Profiles and groups: quick fixes (2026-11-27)

- Your ask: go over profiles and groups for usability; you picked the quick-fixes batch from the suggestions.
- Profile tabs fit on a phone. The follower and following counts are buttons that open those lists (tap again or Close to go back), so those two tabs are gone. Visitors don't see tabs with nothing in them; you still see all four on your own profile, so you know where to add things.
- A group's header is laid out like a profile: Join (or Ask to join, Requested, Leave, Organizer) sits beside the picture, and a back arrow on the banner goes to all groups. Tabs spread across the width, so Manage no longer runs off the edge.
- Profile photos are a tight three-across grid. Captions show in the full-screen viewer instead of under each square.
- Tap a profile's or group's banner or uploaded picture to see it full screen.
- A group's member list shows each member's first car under their name ("1986 Audi Quattro +1"). The database decides whose garage you may see, same as on their profile.
- Fixed in passing: the member list nested a list item inside another one (a React warning).

### 11.94 Faster photos (2026-11-27)

- Your ask: the faster-photos suggestion from the profile and group review.
- Gallery photos get a small copy (480 px, thumb-<name> beside the photo) made in the browser at upload. Profile photo grids and your gallery editor show the small copy; tapping still opens the full photo. A photo that's already small keeps no copy, and GIFs keep none (they'd stop moving). If a copy is missing the grid shows the full photo, so nothing breaks.
- Privacy is unchanged: the storage rule goes by the owner's folder, so the small copy is visible to exactly who can see the photo. No database change.
- Photos from before this get their small copy the next time their owner looks at their own profile or gallery.
- Photo links are reused for 50 minutes instead of made fresh on every page, per person signed in. Going back to a profile or group asks for no new links and shows photos from the browser's cache.
- New uploads (gallery, cars, group pictures) tell browsers they can keep the file for a week; every upload gets a new name, so that's safe.
- Room: the 150-file limit per person still fits 10 cars x 8 photos, 24 gallery photos with their copies, and the crop sources.
- Car photos keep one size: they show nearly full width, where a small copy would look soft.

### 11.95 Share previews for profiles and groups (2026-11-27)

- Your ask: the link-preview suggestion from the profile and group review.
- Pasting a profile link (/u/...) into iMessage, X, and the like now shows that person's own card: their banner, picture, name, @username, and their first car ("1986 Audi Quattro + 1 more"), or their bio if they have no car listed.
- A public group's link shows its banner, picture, name, "Austin, TX · Car and bike group · 3 members", and the start of its description.
- Nothing more than a signed-out visitor sees: the cards read with the public key only. A private profile's card shows its name, picture and banner (all public already) with "Private profile", and no cars or bio. A private group, or a link to nothing, gets a plain "A group on Sunday Line" card with no name.
- Cards are JPEGs of 20 to 60 KB (some apps skip preview images over about 300 KB). Uploaded pictures are WebP, which the card maker can't draw, so they're redrawn as JPEG first; if that ever fails the card shows the first letter instead.
- X shows these as large cards. Cards refresh within the hour after a change; apps that already fetched one may keep their own copy longer.

### 11.96 A fuller public group page for visitors (2026-11-27)

- Your ask: the visitor-view suggestion from the profile and group review.
- Someone who isn't in a public group (signed in or not) now sees an "about" box under the description: who the organizer is (tap through to their profile), how many events are coming up ("2 upcoming events · members see the dates and meet spots", or "No events planned right now"), whether anyone can join or the organizers approve new members, and when the group started.
- Nothing about the events themselves: no titles, dates, times, or places, and still no member list. The database hands out only the organizer and the count (public.group_visitor_summary). Private groups return nothing to outsiders, same as before.
- The note under it now reads "Join to see the group's events, meet spots, chat, and who's in it."
- Fixed in passing: the group page asked for the group chat even when no one was signed in (a 401 in the console).

### 11.97 The sheet handle no longer opens photos (2026-11-27)

- Tapping or dragging the handle to switch between half and full screen sometimes opened the profile or group banner on an iPhone. The handle moves the sheet as the finger lifts, and the phone's click comes after, aimed at the nearest button: since 11.93 that's the banner right under the handle.
- The handle now drops the one stray click that follows its own tap or drag, if it lands anywhere other than the handle, for up to 0.4 seconds. A real tap on the banner afterwards still opens it.

### 11.98 Fewer stops in the day route's Google Maps link (2026-11-27)

- The day route sent each road's two ends to Google Maps as stops, so a few roads meant a long list of stops to clear one by one in the car (hard on CarPlay).
- Now the default is one stop halfway along each road (by distance along its line), ending at the far end of the last road. Half as many stops, and one link holds nine roads instead of five. Google picks how to get on and off each road.
- A switch under Directions, "One stop a road" or "Both ends", brings back the old way when you want every road driven end to end. The choice is kept on this device. Event routes use one stop a road.
- Google Maps links can't skip the stop at a point (no pass-through points), so one stop a road is as close to a single line as a link can get.

### 11.99 Refresh button on the admin stats (2026-11-27)

- A Refresh button beside the "Site stats" heading reloads the same period without reloading the page. It reads "Refreshing..." while it works, and the date line under the period picker now ends with the time the numbers were last loaded ("updated 3:49 PM").

### 12.0 This Sunday's line (2026-11-29)

- A drive for the week at /sunday: up to six driver's roads close together, the same for everyone looking at the same one-degree square of the map. Picked on the device from the public road data (lib/sundayLine.ts); last week's roads sit out, worked out in order from the week of Nov 29, 2026.
- "I'm in" keeps a Sunday, a square, and the member (public.sunday_line_going), never where anyone is. Private profiles are counted but shown only to people who can see their details. Hidden until the database change is live.
- The home map's button and the list's card are plain links, shown zoomed in: the first version downloaded up to nine squares (2.5 MB) for every visitor.
- Known limits: republishing road data can change a line mid-week; areas with few driver's roads get short or repeated lines (23% of area-weeks under 10 miles in a sample of 105 squares). No Saturday notification yet.

### 12.1 Apple Maps whole route (2026-11-29)

- The day route, event routes, and this Sunday's line have an "Apple Maps: Whole route" link beside Google's, with the same stops in the same order. It uses Apple's unified links (repeated waypoint), which need iOS 18.4 or macOS 15.4.
- The 12.0 database change ("I'm in") went live the same day, so the button shows.

### 12.2 Back to the Sunday line (2026-11-29)

- A road opened from this Sunday's line has "Sunday Line" as its back button, which returns to the line. Other roads keep "All roads".
- Swiping the line down from half leaves it for the home map, like a group or a profile, instead of tucking it away.

### 12.3 Saturday reminder for the Sunday line (2026-11-29)

- Opt-in on the line's page: a notification (and a push, on devices with push on) Saturdays at 11 AM Central, once per person per week. The database keeps only that someone wants it (public.sunday_line_reminders). The part of the map it opens to stays on the device.
- /sunday without an area uses the one saved on the device, then the map if it's zoomed in, then asks for a place. It used to pick the middle of the country.
- The notifications list and push text no longer fail on a kind they don't know.
- Needs on the live site: migration 20261222000000 and a redeploy of the push function (first, so the first reminder has its words).

### 12.4 Data errors found by checking published road lists (2026-11-30)

- 57 roads from eight published "best driving roads" lists, and MotorTrend's list, were compared with our scores. The formula stays as it is; the check turned up data errors, fixed in the pipeline. The site shows them once the rebuild is published.
- **Speed limits on Park Service parkways.** North Carolina reports 55 mph to FHWA for the Blue Ridge Parkway, and parts of Virginia came out above 45. The Park Service's limit (45) now wins, and Natchez Trace is capped at 50. Other Park Service roads with nothing posted use the federal default of 45 (36 CFR 4.21) instead of the state's rural estimate; Foothills Parkway was 55. No page giving Foothills Parkway's own limit was found. The same caps apply to roads scored on request.
- **"May charge entry"** no longer hides roads in parks that charge nothing to drive through (Adirondack, Catskill, North Cascades, Cuyahoga Valley, New River Gorge, Redwood), or in national forests with "park" in a district's name. For Catskill no page was found that says outright there is no fee.
- **"Next to a venue"** no longer applies to state-kept roads, and rental and tour offices no longer count as venues. This had hidden 19 miles of Big Sur and all of Spearfish Canyon.
- **Border copies.** A road near a state line came out of both states' extracts with different IDs. The merge now drops a copy that lies at least 80% on the other, and between two copies with the same ID or nearly the same length it keeps the one with a road record instead of the higher score.
- Checked by merging the 2026-11-24 exports with the new rules: 1,109 of 216,505 roads dropped as copies (every old link redirects), 87 road pairs still overlap by more than 20%, 1,279 roads newly driver's roads and 23 no longer (before any state is rebuilt). Two small areas rebuilt with the old and new code differ only on the Blue Ridge and Foothills parkways. 8 new pipeline tests.
- The park and venue rules, and the border check, also run at the merge, so the states already rebuilt follow them. North Carolina has to be rebuilt for its limits, so its export was set aside. The other 15 keep any Park Service estimate over 45 on roads other than the named parkways, and about 100 of their roads that aren't state-kept stay hidden by the venue rule, including any rental office nearby.
- Left as is, your call: state highways that run through parks that may charge (71 stretches, 385 miles, such as CA 128, UT 12 at Bryce and US 101 in the redwood state parks), and the 35 mph minimum that keeps slow, twisty roads such as the Tail of the Dragon off the driver's list.

### 12.5 Road search works zoomed out (2026-11-30)

- Your note: over an area but not zoomed in far enough, a road couldn't be found. With more than four states in view, search looked only in the states at the point distances are measured from, so a home town elsewhere, or a road one state over, meant no results.
- Now every state in view is searched, nearest the middle of the map first, four at a time, until there are five roads. Results show as they arrive ("Looking for roads..." until the first). Past eight states it waits half a second, so a word still being typed doesn't load the country. Eight states' names stay in memory.
- Tested at phone size on the local site: the whole country in view finds the Cherohala Skyway (the live site finds nothing), and opening a result works. A rare name with the whole country in view loads about 6 MB, once; the browser keeps it. 4 new app tests.

### 12.6 30 mph minimum (2026-11-30)

- Your call: the driver's list takes roads from 30 mph, not 35. A road under 35 on more than a fifth of its length also needs 45 Overall, so ordinary 30 mph streets stay out. On the 2026-11-24 data that adds at most 501 roads (186 certain; the rest need rescoring). With no extra bar it would be up to 5,193, and 84% of those have 10 or more homes per km.
- Scores don't change: Overall already counts slow speed. Small test builds of three roads: the Million Dollar Highway (the 33-mile piece) and Independence Pass join. The Tail of the Dragon passes the 30 mph rule, but the test box had no elevation data, so its score there (44) is low; with elevation it scores 54.
- Each road now keeps how much of it is at least 25, 30, 35 and 40 mph, and the merge applies the current minimum, so changing it later doesn't need a rebuild. Scoring version 4.2-draft.
- All 16 finished states' exports are set aside (E:, out_set_aside_2026-11-30), so the rebuild redoes all 50 (49 states and DC). Not started: it waits for the memory test.
- When the rebuilt data is published, change "35 mph" to the new rule on the About page, in the README, and in lib/roads.ts (the list's hint).
- The About page, the Pavement help text and the README said aerial photos are used. They were used only in the Shreveport trial region; no state run ever did (0 of 359,320 roads). Corrected.

### 12.7 Aerial-photo gravel check (live 2026-12-01)

- Imagery: USDA NAIP through USGS (public domain, about 1 m, infrared), read as small clips. Images are never saved, only the color across the road at 6 spots. Not Bing: its terms forbid extracting features from its imagery or storing it.
- Pilot, 2026-11-30: 360 roads in Oklahoma, Georgia, Oregon and New York that the state doesn't keep and whose surface is tagged, 6 clips each (2,160 clips in 15 minutes). Balanced accuracy when a state is judged by the others: 73% to 79%; Georgia on its own data 94%, the rest 72% to 77%. Pooled: with a very sure reading (0.9), 90% to 92% of the roads called gravel are gravel, catching 27% to 43% of them. Roads it calls surely paved were paved only 81% to 82% of the time, in a half-and-half sample.
- So it can warn, not approve. The plan:
  1. Run after the rebuild, over finished exports (like Scenic), so it never holds up or repeats a build.
  2. Only "Needs a check" roads scoring 60 or more with no surface on the map (about 3,080), highest first. Later, down to 54 (about 8,900).
  3. Train per state on that state's tagged roads the state doesn't keep (about 200 a state), with a pooled model for small states. Measure each state, and use it only where its gravel calls are right at least 85% of the time.
  4. A sure gravel reading adds "looks like gravel in aerial photos (needs a check)" and moves the road to the end of the check queue. It never moves a road to the driver's list, and a person's check always wins. The old cut (0.5) in the build is too loose and goes to 0.9.
  5. About 9 hours of downloads, once, at about 2.4 clips a second.
- Try first, to raise accuracy: more training roads, sampling across the road (a gravel road and its shoulder look alike), and comparing with the nearest road known to be paved.
- Other countries: the same steps with a different source. HeiGIT's two open datasets (street photos; satellite, main roads only) come first. Their exact licenses were not confirmed. Hosting comes before either: the road files are 410 MB and GitHub Pages allows 1 GB.
- Built (2026-12-01): `python -m pipeline.photos fetch`, then `score`, then `apply`. The download read 10,098 roads in about 7 hours with no failures: 3,018 waiting and 6,987 known roads to learn from (half gravel, half paved), up to 600 a state. 93 roads had fewer than 2 usable photos.
- What it reads: the color across the road at 6 spots (the least green strip within 9 m of the line, its shoulders and what's beyond), compared with the 8 nearest known gravel and paved roads outside the road's own 0.2 degree square. Three models averaged (logistic, gradient boosting, extra trees).
- How often it's right, judged on 0.2 degree squares it never saw: balanced accuracy 85% (Texas 90%, Arkansas 86%, Louisiana 81%). At the cut (0.8), 94% of its gravel calls are right on a half-and-half sample. A Texas-only model did no better than the pooled one, so one model for all.
- Per state at the cut: 40 states at 85% or better are used. Not used: Massachusetts, Maryland, North Carolina, New Jersey, Oregon, Pennsylvania, and the small states together.
- The waiting roads are likely about 74% gravel (scores calibrated on the known roads, then the share adjusted until it settles). That makes flagged roads right about 98% of the time. Even if only 30% were gravel, they'd be right about 86% of the time.
- It flags 1,298 waiting roads (1,307 counting roads on two states' lists): 927 in Texas, 154 Arkansas, 152 Louisiana. They keep their place in Needs a check with "looks like gravel in aerial photos (needs a check)" as the first reason, and the Bounties list shows them last. A person's check still wins.
- Live 2026-12-01: applied to the exports (copies from before are in E:/sunday-line-data/out_before_photos_2026-12-01) and published. 1,294 roads in the road squares changed, each only by the new first reason; nothing else changed. A rebuild drops the flag until `apply` runs again.
- The build's old cut went from 0.5 to 0.9 (2026-12-02, scoring.toml photo_unpaved_at). It only matters where the build's own photo reader ran (the Shreveport trial), so live data doesn't change.

### 12.8 Fewer Runtime Cache writes (2026-11-30)

- Vercel said the Hobby team used all 200,000 Runtime Cache writes. A write is 8 KB. A road page saved its whole road square for an hour to show one road: about 78 writes for an average road in the sitemap. The sitemap's 1,711 roads sit in 883 squares, so one crawl costs about 67,000 to 133,000 writes.
- Nothing is saved in the Runtime Cache now: squares, profile and group lookups, and share picture files are all read fresh. A group picture's signed link was new each time, so saving it never helped.
- Instead: the server keeps the last 8 squares in its own memory (lib/memoryCache.ts), and the CDN keeps finished pages. Road pages for a day, road share pictures for a week, profile and group pages for a minute (the time their lookup was saved before). A deploy empties the CDN, and browsers still ask every time.
- /api/road-names reads small names files in the site (public/data/us/road-names, 256 files, written by pipeline/tiles.py) instead of up to 60 squares.
- If the road files can't be loaded, a road page now says something went wrong (500) instead of "not found" (404): the CDN keeps a 404.
- Never put a per-visitor value in a server page under /road, /u or /g: the CDN shares those pages between visitors. Everything personal loads in the browser.

### 12.9 National rebuild (2026-12-01)

- All 49 states and DC rebuilt with the 12.4 and 12.6 rules, then Scenic. 215,372 roads: 76,033 driver's (was 74,898), 55,172 that need a check, 49,049 gravel, 35,118 other. Every road has scores from 0 to 100; Quiet below zero (81 roads) is 0 in the merge.
- Compared with the 2026-11-24 data, state by state: at least 97.7% of roads within 1 point. The large changes were looked at: Park Service limits (Blue Ridge Parkway from 74 to about 65), parks that charge nothing to drive through (New York gained over 500 driver's roads), the 30 mph minimum, and posted limits replacing estimates (Maryland).
- 1,444 IDs changed: 1,364 redirect, 80 have no match. No member's rating, check or report is on one of them.
- Washington's first run had no Okanogan-Wenatchee National Forest: an OpenStreetMap edit on 2026-11-30 left its outline broken, and 316 roads lost Scenic points. Washington was rebuilt with the outline from 2026-11-29. Worth checking after any rebuild: roads whose protected share falls.
- The build spent 91% of its scoring time looking for driveway points (np.isin went through the state's whole list for every road). Fixed; all 10,482 Ohio candidates came out identical, and Ohio's scoring took 3 minutes instead of over two hours. Downloads are now most of a build.

### 13.0 Sign in with Google (2026-12-01)

- A "Continue with Google" button above the email code, which stays. Not Apple: $99 a year, a key to renew every 6 months, and Hide My Email would give a member a second, empty account. It comes with an App Store app, which needs it.
- The page goes to Google and back (lib/google.ts, /auth/google) with a signed ID token, which Supabase checks (signInWithIdToken). No Google script, no pop-up (they can't be relied on in the installed app), no client secret, and Google shows sundayline.app rather than the Supabase address.
- Only the email address is asked for (scope `openid email`), so Google sends no name or photo. Google's own button always sends both.
- A return counts only if this browser asked for it in the last 15 minutes (state), and the token only for that try (nonce, hashed for Google, plain for Supabase). The token leaves the address bar at once.
- Hidden without a client ID, at any address not registered with Google (preview deployments), and in browsers inside other apps (Instagram and the like), where Google refuses.
- Google's documentation prefers its own button to this way of signing in, but lists it as supported. If Google ever stops it, the email code still works.
- A member who signed up by email and uses Google with the same address gets the same account (Supabase links them).
- Tested with a stand-in for Supabase: sign-in, cancelled, refused, and a return nobody asked for. Then with a real Google account on localhost: it joined the existing email account, and Google sent no name or photo. Not tested in the installed iPhone app.
- Setup steps: docs/setup.md 7.

### 13.1 Installed iPhone app: no black bar when it opens (2026-12-01)

- Your note: a black bar at the bottom of the Home Screen app, mostly when it first opens (two or three tries to lose it) and after signing in with Google.
- Cause: WebKit bug 301108. With the status bar drawn over the page, iOS 26 opens an installed app one status bar (62 points on recent iPhones) too short, until the page is at least as tall as the screen. Ours never is: the map screen is exactly the height iOS reports. 11.70 covered only coming back to the app, because it compared with the tallest height seen so far, and a fresh start has none.
- Fix, installed iPhone app only: the app's height and the page's minimum height are the full screen (100lvh, the one size iOS gets right; capped at the reported height plus the status bar). Once the page is that tall, iOS gives it the whole screen. Other projects measured this on iOS 26 and 27. ViewportHeal now starts from that height too.
- Every 100dvh in the styles is now var(--app-h), which is 100dvh everywhere else.
- No re-adding needed: close the app fully and reopen it.

### 13.2 Smoother phone sheet and map (2026-12-02)

- Your note: dragging the sheet down felt laggy in the installed app, and moving around felt slow.
- Dragging the sheet set the app's state on every finger move, so the whole map page (list, cards, map settings) was redrawn many times a second, and the sheet's height changed every frame, which makes the phone lay out and repaint everything in it.
- Now the drag moves the sheet itself once a frame and redraws nothing; the page only hears where it landed. The sheet is sized once and slid (a transform the graphics chip handles), then given its real height when it stops (lib/sheetMotion.ts). Taps and every other open or close slide the same way. Reduced motion still jumps straight there.
- The map draws at most 2 pixels per screen pixel. iPhones have 3, which is 2.25 times the pixels to draw on every move for a map that looks nearly the same.
- Checked in a phone-sized window: the list changed 0 times during a drag, and the sheet lands at the right height after drags, taps and closing. The feel itself can only be judged on the phone.

### 13.3 No jump when a road opens (2026-12-02)

- Your note: in the installed app, tapping a road made the panel jump to its new size for a moment before it moved.
- The slide from 13.2 gave the sheet its new size, then started the slide. iPhones start a slide a little late, most of all while the road's page draws, so for that moment the sheet showed at its new size. Now the sheet's own style holds it at the starting place too, so it stays put until the slide begins.

### 13.4 The real cause of the jump (2026-12-02)

- Your note: still jumping after 13.3.
- Opening a road puts the keyboard focus on its name (for screen readers). The sheet was still sliding in, so the name was below the screen, and the browser scrolled the whole map screen up by the sheet's height to show it; it fell back when the slide ended. Measured: the screen scrolled 356 px on a road tap.
- Now the focus moves without scrolling, and the map screen can't be scrolled at all (overflow: clip).

### 13.5 Search by nickname (2026-12-02)

- Your note: searching "Pig Trail" or "Tail of the Dragon" found nothing, since the map only has the roads' real names.
- The search now knows 10 famous nicknames: Tail of the Dragon (also "The Dragon", "Deals Gap"), Pig Trail, Moonshiner 28, The Snake, Back of the Dragon, Twisted Sisters (4 pieces), Devil's Backbone, The Diamondback, The Rattler and Devil's Highway. They show first, with the road's map name beside them, and are found from anywhere in the country, not only in view.
- Each points at a route number and a place (lib/roadSearch.ts NICKNAMES), not a road ID, so a rebuild doesn't break it. All 10 were checked against the published road names. Like the rest of the search, it runs on the phone.
- To add one: the state, the route number as the road's name writes it ("US 129", "RM 337") and a point on the right piece.

### 13.6 Sunday line card edges (2026-12-02)

- Your notes: on desktop the card's hover border ran to the panel's edges, then its bottom was cut off.
- The card now sits 16px in from the sides like the filters, with room above the filters bar (which paints a 2px strip upward to hide scrolled content).

### 13.7 Gravel check on more roads (2026-12-02, downloading)

- `python -m pipeline.photos fetch --min-score 54` widens the check to "Needs a check" roads scoring 54 or more: 5,777 more waiting roads, plus 2,506 roads to learn from. Roads to learn from are topped up to each state's share instead of picking a whole new set, and nothing read before is read again.
- About 6 hours of downloads, then `score` and `apply` as in 12.7, then publishing the road files (waits for an OK).
- Done 2026-12-03: 8,283 roads read over two runs (the photo service went down once; the second run picked up where the first stopped), 85 failed. Scoring now covers 8,594 roads; Oregon's gravel calls reached 89% right, so it's used now. Flagged: 3,493 waiting roads counting roads on two states' lists, up from 1,307. In the road files 2,285 roads changed, each only in its reasons: 2,214 gained "looks like gravel in aerial photos (needs a check)" and 71 lost it under the retrained model. Nothing else changed. The scores from before are kept in gravel_scores.before-54.json; `apply` with that file puts the flags back as they were.
- Live 2026-12-03: road squares published and the index committed (1620af6); a newly flagged road shows the note on the live data.
- Build note: `python -m pipeline tiles` needs `SUNDAY_LINE_DATA=E:/sunday-line-data` set, or it builds from the repo's small test folder.

### 13.8 Score this road in minutes (2026-12-02)

- Your note: "Score this road" was slower than it should be. The job is set to run hourly, but GitHub skipped most scheduled runs: 1 to 4 a day lately.
- Asking for a score now asks GitHub to start the job at once (migration 20261223000000_score_now.sql). It needs a GitHub token that can only start this repository's workflows, kept in the database's Vault as `github_dispatch_token`; you add it, it's never in a file. Without it, or if GitHub doesn't answer, the hourly schedule still runs. A retry after a failed try waits for the schedule.
- The app now says "usually within a few minutes".

### 13.9 A note on each car (2026-12-02)

- Garage vehicles have an optional note (up to 280 characters): mods, its story, what it's like on a good road. It shows under the car's name to whoever can see the garage. Migration 20261224000000_vehicle_note.sql.

### 13.10 What do you drive? (2026-12-02)

- Right after a new member makes their profile, one quick question: car or motorcycle, year, make, model. "Skip for now" is one tap. Photos and the rest of the garage come later. Then they go where they were headed.

### 13.11 One tap from "I'm in" to a meet (2026-12-02)

- Once you're in for the week's line, each group where you can plan events gets a "Make it a meet in <group>" button. One tap makes an event in that group: 9 AM that Sunday (or a couple of hours out if that's too soon), the line's roads as the route, chat posts on. The meeting spot is set on the event after, so the line's public page never shows where anyone meets.
- Without such a group, the line points to starting one. The page remembers on the device which meets you made, to link back to them.

### 13.12 Instagram story poster (2026-12-02)

- "Share as a story" on the line's page draws a 1080 by 1920 picture on the phone: the line's roads in their real shapes and places, numbered, with their names and miles, and sundayline.app. The top and bottom bands a story covers are left clear. It opens the phone's share sheet (Instagram is in it), or saves the picture where sharing files isn't supported.

### 13.13 Road photos (2026-12-02)

- Members add up to 6 photos of a road (30 a day), with an optional caption. Everyone sees them on the road, newest first, and they open full screen. Photos are redrawn on the phone before upload, so the spot they were taken (GPS in the photo) never leaves it. The photographer is named only to people who can see their profile, and blocked people's photos are hidden both ways, the same as reviews. Only the photographer can remove one. Migration 20261225000000_road_photos.sql (a public road-photos bucket).
- Known gap, shared with reviews and checks: road photos are kept by road ID, and a rebuild that changes a road's ID leaves them on the old one. Checked after the Dec 1 rebuild: no member data was on an old ID (10 reviews, 5 checks in all).

### 13.14 Roads show sooner on desktop (2026-12-02)

- Your note: on desktop, a first load or a reload took a while for the roads to show; phones were fine.
- The road layer was added at the map's "load" event, which waits for every map tile, elevation tile and font. A desktop shows the whole country at a closer zoom than a phone (3.3 against 2.1), so it needs more tiles first. Measured locally: roads appeared 1.4 to 3.9 seconds after the map started.
- The roads now go on as soon as the map's style is read, so they draw while the background tiles are still coming in. Measured the same way: 0.2 to 1.3 seconds, before the map finished loading (1.3 to 2.4 seconds).
- Ruled out along the way: the whole-country road file is small (258 KB compressed, served from the cache), and the number of map helper threads made no steady difference.

### 13.15 Privacy fixes from the code review (2026-12-02, live)

- Live 2026-12-02: site pushed (0aff7eb) and deployed first, then the migration applied. Checked on the live database: the hidden fields are refused to visitors (401), scores still load, the weekly sweep is scheduled, and the map and road pages load with no failed database calls.
- Your note: go over the whole program for long-term quality. Four reviews (app, database, pipeline, tooling) ran first; these are the privacy fixes, done first. Migration 20261226000000_privacy_fixes.sql.
- Road photos (13.13) were stored in a folder named after the photographer's account, and a photo's address is public, so it pointed to private members too. Files now go in one shared folder under a random name; a photo row must point at a file its photographer uploaded, and only they can see or remove their file entries.
- Switching to a public profile released held chats before checking blocks, so messages from someone you'd blocked appeared. The block is checked first now.
- Who asked for a road's score, and who added a spot to a public group, were readable by anyone; neither is now. Signed-in members could see when others accepted the terms or last changed their profile; not any more.
- "I'm in" rows for past Sundays are deleted weekly, so there's no week-by-week record of where someone drives.
- Left for later: the push sender can be started by anyone (it only sends a member's own fresh notification), which needs a shared secret set in two places.

### 13.16 App fixes from the code review (2026-12-03, live)

- Removing a profile or group picture, or switching to a library photo, deleted the old files even when saving failed, which left a broken picture. The files now go only after the save works, and a failed save says so.
- Pressing Enter twice in a chat sent the message twice. A send in progress now blocks another.
- An event's location release time showed in the viewer's time zone while its start showed in the event's. Both use the event's zone now.
- Group search could show results for an older search when replies came back out of order. Only the latest search counts now.
- With a "within N miles" filter and no set location, the map filtered from an old map center while the list used the current one. Both use the current one.
- Errors that failed silently now show: approving or declining a join request, revoking an invite link, saving a chat edit (the editor stays open with your text), loading earlier messages (the button says to try again), and a searched road that fails to open.

### 13.17 Your own visits, and new and returning visitors (2026-12-03, live)

- Your notes: you never ticked "Don't count my visits", so you don't know how much of the stats are yours; you'd like your visits out of the history and never counted again. And are visits returning visitors? If not, track that too.
- Your past visits can't be taken out: the counter only ever kept totals per day and hour (by design, nothing about who visited), so there's no way to tell your visits from anyone else's. Our count started Nov 24 (367 visits to Dec 2, 104 of them signed in). Vercel keeps only the last 30 days, so its numbers are free of yours a month after this goes live.
- From now on your visits never count, ours or Vercel's: the database skips the site admin while signed in, and any device where you've signed in stops counting, even after you sign out. The stats page's checkbox is replaced by a note saying so.
- A visit is one browser session, new or returning alike. New: new and returning visitors. The device keeps only the last day it visited (Central time): its first visit ever counts as a new visitor, and its first visit on each later day as a returning visitor, so a regular counts once a day. Nothing about the device is sent. Clearing the browser makes a device look new, and for the first few weeks people who came before this show as new.
- Migration 20261227000000_stats_visitors.sql. Live 2026-12-03: site pushed (3ad7150) and deployed, then the migration applied; checked that the live counter and stats functions have the new rules and the live scripts have the device check.

### 13.18 Pipeline fixes from the code review (2026-12-03, live)

- Files a later step trusts are now written whole or not at all (pipeline/files.py): each state's export (run_states takes it as done), the OSM cache, the gravel scores, the photo-download cache, the road index and the moved-roads file. Before, a run stopped part way could leave half a file that was then trusted.
- run_states builds a state again when its export is older than the build code or the region files, instead of skipping it as done. Steps after the export (photos, Scenic, tiles, the scoring service) don't count.
- The national rebuild puts the aerial-photo gravel notes back after the Scenic pass (a fresh export drops them), and won't start without SUNDAY_LINE_DATA.
- tiles stops before changing anything when the exports would drop a region or a quarter of the last release's roads, which is what happened this morning when it read the repo's small test folder. SUNDAY_LINE_ALLOW_SHRINK=1 allows it on purpose.
- Scoring a member's road: when the elevation services or the federal road data don't answer, the road now waits for a retry instead of being saved flat or with estimated limits. A road outside the known states no longer stops the whole scoring run.
- The OSM cache is keyed by the region's box and states, so changing either reads the extract again.
- The typical posted limit per state measured way lengths with a degree of longitude fixed at 94.5 km (right only near 32 degrees north); it now uses the way's latitude. It only picks the most common limit, so few roads change, and only at the next rebuild.
- Left as is: the elevation tile cache keeps every tile a state touches. Capping it could make big states much slower (roads aren't processed in map order), so it needs a measured build first.
- A leftover cache from Nov 21 (E:/sunday-line-data/cache/osm_tx.pkl, 634 MB) is no longer used and can be deleted.

### 13.19 Tooling fixes from the code review (2026-12-03, live)

- Lint: ESLint with Next's recommended rules (`npm run lint`), in CI too. It found two unused imports, an unused helper, and a hooks dependency written inline (now a named value, same behavior). The two error pages keep a plain link on purpose: a full reload is the point when the page broke. Four rules written for the React Compiler are off, since the app doesn't use it and they flag working patterns all over.
- CI also does a production build now, so a build that would fail on Vercel shows up on pull requests. It found one: a blank NEXT_PUBLIC_SITE_URL (as .env.example had it) broke the build; blank now falls back like a missing one.
- Vercel still deploys main the moment it's pushed, before CI finishes, so `npm run check` (lint, types, app tests, build) is the step before a push.
- Database types: lib/database.types.ts is made from the migrations (`npm run db:types`) and the app's database client uses it, so a renamed column or a wrong argument is a type error. Postgres functions take null for any argument, which the generator can't say, so the client allows null there. CI fails when the file doesn't match the migrations. Typing it showed the push setup could send a device with no keys; it now stops with an error first, as the database would have.
- The push sender gets a type check in CI (Deno).
- .env.example lists every setting (the road squares address, Vercel analytics) with what each is for, and says where the function and workflow secrets live. The README has Checks and Deploying sections.
- pyarrow is pinned in pipeline/requirements.txt (the Overture step imports it; before, it only came in through overturemaps). Dependabot opens one grouped update pull request a month each for the app, the pipeline, and the workflows.
- Left as is: no `engines` field in package.json, since Vercel reads it to pick the Node version and could change production's on the next deploy.

### 13.20 Code reuse from the code review (2026-12-03, live)

Copies of the same code, now one shared piece each. Nothing members see changes, except where noted.

- App helpers: `lib/time` (time-ago text, the Sunday label, the stats day), `lib/groups` (the permission rule, my groups, my place in a group), `lib/dbErrors` (the database's error wording in one place, with a test that fails if a migration rewords one), `lib/useAction` (busy while saving, a message if it fails).
- One picture hook for profile and group pictures. The copies had drifted: group pictures now get the same error texts, and profile pictures use the same one-week cache as every other photo.
- One hook for "a road tapped on the map opens that road" in place of four copies.
- Invite-by-username errors pick their text by error code, so a network failure never shows a raw message. Approve and decline are disabled while one is saving. The join request list no longer nests a list item in a list item.
- Chat photos use the same link cache as other photos (11.94), so catching up after the app resumes doesn't download them again.
- The admin stats page is split into the page, its chart, and tested date helpers.
- Pipeline: one module each for polylines, unit constants, the HTTP setup, and land cover and elevation tile names. The old and new polyline code agree on all 7,652 Arkansas road lines. Retry loops with their own behavior, the elevation cache, and `build()` are untouched.
- One-off scripts moved to scripts/archive. Unused code removed.
- supabase/schema.sql is a snapshot of every table, function and policy as they stand now (`npm run db:schema`); CI fails if it doesn't match the migrations.
- Left for later, each its own change: splitting the map shell (and memoizing what it hands the pages), sharing code between `build()` and the on-request scorer (their copies disagree, so it would change scores), and shared database helpers and dropping dead columns (both need migrations).

### 13.21 Sunday Line faces skip blocks (2026-12-04, live)

- The faces under "who's in this Sunday" showed public members to people they had blocked, and to people who had blocked them. Every other list of people hides both. Now this one does too (migration `20261228000000_sunday_line_blocks`). They are still counted, since the count names no one.
- Found while sizing the shared "can I see this person" database helper left for later in 13.20. A database test checks both directions, and that others and visitors still see everyone.

### 13.22 The push sender takes calls only from the database (2026-12-04, live)

- The push function has no sign-in, so anyone on the internet could make it run. Now the database sends a passphrase with each call and the function turns away anything without it (403). The passphrase lives in the database Vault (`push_function_secret`) and on the function (`PUSH_FUNCTION_SECRET`), never in the repo (migration `20261229000000_push_secret`).
- With no passphrase in the Vault the database sends nothing, so a local database no longer calls the live sender.
- The function now checks its keys before it claims a notification, so a missing key no longer uses one up, and a database error answers 500 instead of 200.
- Tested locally: no passphrase, a wrong one, or a GET is turned away; the right one gets through; a real notification goes from the database through the function to a send. The database test checks the passphrase goes with each call and nothing is sent without it.
- Going live, in this order so no push is lost: put the passphrase in the live Vault and on the function, apply the migration, then deploy the function.

### 13.23 A steadier map shell (2026-12-04, live)

- What the map hands its pages is now built again only when something in it changes. Before, it was new on every render of the shell, so every page on the map (the road list, filters, cards, search) re-rendered on each one. Its actions keep the same identity between renders, and the distance origin stays the same array until it moves.
- Hovering a road or spot has its own small context, read only by the phone cards, so hovering no longer re-renders the list and every other page.
- Two switched-off hook warnings are gone (the page-on-map hook and the spot editor). The map file split is still for later.
- Tested locally: the list, opening a road and coming back, panning and zooming, place search and clearing it, phone cards, a profile page on the map, and dropping a pin while adding a spot. No console errors.

### 13.24 The map shell split up (2026-12-04, live)

- `components/MapShell.tsx` went from 922 to 550 lines. Five pieces moved to their own hooks in `components/shell/`: the road data (`useRoadData`: loading the country, blocks and squares, and the full road to open one), your location (`useMyLocation`: the phone's location, a point set on the map, a town from search, centering on you), road-spot scores (`useSpotScores`), heads-ups in view (`useHeadsUps`), and the phone sheet (`useSheetLayout`: sheet or side panel, sliding it, and the room it takes). Nothing members see changes.
- What stays in MapShell: the pages' view of the map (13.23), what's selected, the list and map filtering, adding spots and heads-ups, and the layout itself.
- Tested locally: everything in 13.23's check, plus opening on your location, All roads, a road link opened on its own, the heads-up tap and form, and the phone sheet opening full and sliding to height. No console errors.

### 13.25 One set of scoring rules for both scorers (2026-12-04, live)

- The national build and the on-request scorer (the hourly job that scores drawn roads) each had their own copy of some rules, and the copies disagreed. Those rules now live once, in `pipeline/score_parts.py`, as the build has them:
  - A federal posted limit counts only between 10 and 85 mph (the on-request scorer took anything above 0).
  - A stop sign where a side road meets the road, or at either end, is the side road's and doesn't count, unless it's an all-way stop (the on-request scorer counted every stop sign except "minor" ones).
  - Federal traffic, owner, roughness and "unpaved" count for the whole road only when federal data covers at least half of it, and traffic sets the quiet score when it does (the on-request scorer used any coverage, a 30% unpaved cut, and never used traffic for quiet). Federal "unpaved" no longer overrides a road mapped as paved.
  - The estimated limits with no state rules match the state files (secondary is 55, not 50).
  - The elevation smoothing is one function.
- The build's output does not change: Shreveport (9,875 roads) built byte-for-byte the same before and after. Tests pin the shared rules to the build's old code.
- On-request scores can change when a road is scored again; stored scores stay as they are. Five test roads scored the same before and after, but the federal road data service was down while testing, so the federal changes (limits, traffic, coverage) were not measured on real roads.

### 13.26 to 13.28 Speed limits and pavement, checked on Louisiana (2026-12-04, built, not live)

Code is committed (not pushed). Nothing changes on the site until a national rebuild is published. Louisiana was built locally to compare; the published Louisiana and Arkansas files were put back each time.

**What was wrong (Louisiana, 2,935 driver's roads):**
- Two thirds of them had no posted limit and got the 55 mph legal default. Along 1,166 parish roads with Louisiana DOTD's 2018 speed sign survey, the signs read a median of 35: our limit was 10+ mph too high on 96%, by 23 mph on average. The same holds elsewhere: posted county roads are mostly 35 to 45 in every nearby state, while unposted ones got 55 or 60. A too-high limit raises both Speed and Twisty.
- Every state highway got Pavement 85. Louisiana's state highways measure among the roughest in the country (22% poor by federal roughness, 7th worst of 50; Texas, Arkansas and Mississippi about 7%). The 201 state roads DOTD grades mostly poor scored 79 on average, and 199 were driver's roads.
- Parish roads got a flat 60, higher than Arkansas (55) and Texas (40), though measured parish roads run rougher than Louisiana's highways.

**13.26 Pavement v2** (`pipeline/pavement.py`):
- Measured roads: federal (HPMS) roughness, cracking and rutting, on curves through FHWA's good and poor lines; the worse one counts. Louisiana's state highways are 96% measured.
- Unmeasured roads: the expected score of roads like it in its state, by owner, federal road class, and rural or urban (`pipeline/tables/pavement_priors.json`, from `scripts/pavement_priors.py`, public-domain HPMS). County roads track their state's highways across states (correlation 0.61), so a state with rough highways starts its county roads lower. Louisiana rural parish roads: about 47; Arkansas about 59.
- Measured rough leaves the list ("rough pavement"); unmeasured under 55 waits in "Needs a check" unless Overall is at least `unmeasured_min_overall` (40).
- Check against DOTD (internal): agreement with DOTD's pavement index 0.68 -> 0.83; DOTD-poor roads on the driver's list 199 -> 16.

**13.27 Typical local limits** (`pipeline/tables/typical_limits.json`, from `scripts/typical_limits.py`):
- An unposted county or city road gets the median posted limit of candidate roads like it (owner and class) in its state, else nationally, labeled "estimated". The legal default stays for state-kept roads.
- Check against DOTD signs (internal): mean error +23 -> +5 mph; within 5 mph 4% -> 51%.

**13.28 Louisiana DOTD sign survey** (`pipeline/signs.py`), on for Louisiana (`[speed_signs] states = ["Louisiana"]`):
- 142,083 signs, mostly 2018, parish roads included. The item's license reads "There are no use limitations of this data as provided by" LaDOTD (as-is disclaimer). Ethan approved using it 2026-12-04 (credited on About and README); other DOTD data stays internal.
- A sign counts only for its own road (name or route number match within 15 m). With it on: posted limits on driver's roads 84 -> 265; within 5 mph of the signs 50% -> 75% (partly a self-check).

**Louisiana results (same OSM extract date not guaranteed: rebuilt with the 2026-12-04 extract):**
- Driver's roads 2,935 -> 1,178 (signs on: 1,073). Strict option (no Overall exception): 449. Lenient (unmeasured never held back): about 2,604.
- The old top 12 were all parish roads on the 55 default; they now score 45 to 52 at 35 to 45 mph and stay listed. Measured, smooth state highways lead (LA 57, LA 3279, LA 796).

**Not used:** Google, Waze, HERE, Mapbox, TomTom and Apple don't allow storing their speed limits (Google's need an Asset Tracking license). Mapillary sign detections need a free account and token, are CC BY-SA, can't be used for live navigation, and rural coverage is unmeasured. Member speed reports and pavement ratings exist in the app (5 and 7 so far) but the pipeline doesn't read them yet.

**Ref fix (found in the Arkansas check):** most states set no `numbered_ref`, and the fallback pattern took any ref with a digit as a state route, so "CR 38", "FR 995" and bare "758" got the state's numbered-route limit; when a class had too little posted data that was the state-wide value, mostly interstates (75 in Arkansas, 8 driver's roads). Now county, parish, township and forest numbers and bare numbers aren't state routes, a county- or city-kept road (HPMS owner) uses the local limit, and freeway classes don't feed the state-wide value.

**Final checks with everything on (eval_13_26/ar_fix, la_fix):**
- Louisiana: driver's roads 2,935 -> 1,058; parish limits vs DOTD signs +23.4 -> +3.3 mph, within 5 mph 4% -> 76%; pavement as above.
- Arkansas: driver's roads 2,527 -> 2,923. Its county roads measure smoother (prior 59, above the 55 line), so 558 "needs a check" roads pass; 28 measured-rough state highways leave. Typical county limit 40 replaces the 55 default; the top 10 are now state highways.
- No estimated limit of 65+ on a non-state road in either state.

**Unmeasured roads in every state (2026-12-04, Ethan's decision):** the rebuild showed states whose highways measure smooth passing thousands of unmeasured county roads with no check (driver's roads, published to new: Mississippi 1,038 to 6,198, Tennessee 2,215 to 7,052, Alabama 1,320 to 4,509). An unmeasured road now needs an Overall of 40 in every state, not only where its expected score is under 55. The tile merge applies it (pipeline/tiles.py pavement_unconfirmed), so the running rebuild didn't restart; the build gets the same rule with the member-reports branch. With it: Mississippi 3,386, Tennessee 5,712, Alabama 3,135, Kentucky 5,131, Ohio 3,909, Virginia 2,647, Pennsylvania 2,544, West Virginia 2,155.

**National rebuild done (2026-12-05):** all 50 states built with no failures (Louisiana redone after the run). Found and fixed: the aerial-photo gravel note only held roads already waiting, so 3,054 gravel-looking roads with unmeasured pavement (1,696 in Texas) had become driver's roads; pipeline/photos.py flag() now holds them too. Driver's roads, live to new: 76,722 to 80,473. Big shifts by state: down where highways measure rough or city streets are unmeasured (Pennsylvania 7,448 to 2,543, North Carolina 6,071 to 2,917, Louisiana 2,936 to 902, Illinois 1,752 to 789), up where county roads now pass on their state's expected pavement (Tennessee 2,215 to 5,705, Mississippi 1,038 to 3,383, Oklahoma 324 to 1,339, Texas 2,907 to 6,276). 250 road IDs vanished: 203 redirect; the other 47 have no members' data on them (checked every road_id table, read-only).

**13.29 tested (2026-12-05):** Louisiana test build with fake reports on four roads (eval_13_29): 2 members reporting 35 on an estimated-55 road set it to 35 (Overall 58 to 41); 3 rating a road rough took it off the list; 3 rating an unmeasured parish road smooth (2 smooth, 1 patchy) moved it from needs a check to the list; loose-gravel reports on a road Ethan checked as good changed nothing. No other road changed. Real reports count from the next rebuild: run `python -m pipeline.members fetch` first.

**Still to do:** national rebuild with Ethan's OK (about 13 hours, one state at a time), then publish cells and push the commits.

### 13.29 Members' reports in the scores (2026-12-04, merged 2026-12-05)

Ethan's note: Waze and Google know the limits; the honest version is members' own reports. The app already collects reported limits and pavement ratings and shows them on the road page, but the build never used them.

- `python -m pipeline.members fetch [--repo <linked checkout>]` reads the public road_community view with a read-only query and saves counts per road only (no member) to DATA_DIR/raw/members/road_community.json. Run it before a rebuild; without the file nothing changes.
- **Limits:** 2 or more members reporting the same limit (the same rule the app uses to show "Members report a posted limit"; ties go to the lower one). It sets every stretch without an OpenStreetMap limit, ahead of federal data, the sign survey and estimates: members see today's signs. Stretches with their own OpenStreetMap limit keep it, since a member reports one number for the whole road. The note reads "Posted limit reported by N members."
- **Pavement:** 3 or more ratings (the flag threshold) with two thirds agreeing: smooth 85, patchy 60 (fair, still above the 55 line), rough 15 (leaves the list as rough pavement), loose gravel 0. It counts as measured. Ethan's review verdicts still come first.
- About and README say so. Takes effect at the next state or national rebuild, not on the live site at once.
- On 2026-12-04: 7 roads have reports, all from one member, so none qualifies yet.
- Merge only after the running national rebuild finishes (a code change mid-run would make later states differ, and run_states rebuilds exports older than the code). Then a Louisiana test build with a test reports file.

### 14. Scoring v5: scores that match the road (plan, 2026-12-05)

Ethan's example: South Lakeshore Drive in Shreveport (d379ee11025b, 8 km on Cross Lake) scores Overall 36 and waits in "needs a check". It is a good driver's road: 45 mph signs, no stops along it, twisty, good pavement. Every low score traces to a rule, not to bad luck, and each rule hits thousands of roads.

**What went wrong on this road, and how widespread it is**

| Score | Now | Why | How many roads |
|---|---|---|---|
| Pavement | 34 | Nobody measured it, so it gets what measured Louisiana city streets average. Federal data measures busy city arterials, which are rougher than a quiet lake road. Ethan's "paved" check (accepted 2026-12-05) moves it onto the list in the app but changes no score. | 99% of county, city and town roads are unmeasured. City streets on the list: 3,724 live before 2026-12-05, 483 now. Town roads: 13,490 to 7,239. Median expected pavement: city 42, town 30. |
| Flow | 21 | Every side street counts as a full interruption, the same as a stop sign. It has 19 side streets and no stops or signals. | Of 98,955 listed or waiting roads with no stop or signal at all, 20,215 (20%) still score Flow under 40. |
| Twisty | 26 | Twisty is how hard the virtual driver corners at the legal speed, so a low limit lowers Twisty too. A 25 mph sign in the middle (one sign among ten 45s, possibly a school zone) sets about 1 km to 25. At 45 all the way it scores 32; on shape alone (55 mph reference) 45. | Same rule everywhere. US 129 (the Dragon, 30 mph posted) scores Twisty 64 and Speed 12, Overall 54; on shape alone its Twisty is 85. |
| Speed | 39 | Speed is the average legal speed on a line from 25 mph (0) to 65 mph (100), so a 45 mph road can score 50 at most. Combined with Twisty by geometric mean, a road needs both. | Every road under 55 mph. |

**Strategy**

1. **Measure before changing (first).** A truth set Ethan trusts: 100 to 150 roads rated by him (Shreveport area plus roads he knows elsewhere) for Twisty, Flow, Pavement and "would I send a friend here", plus a list of well-known driving roads by state. Every change below is judged by rank agreement with his ratings and by where the well-known roads land in their state. A small page in the admin area to rate roads quickly. Members' ratings (13.29) join it as they come in.
2. **Unknown pavement stops counting as bad.** An unmeasured road gets no pavement penalty: its pavement weight goes to the other scores, and the app shows "not measured" instead of a number. Only evidence lowers it: federal measurements, members' ratings, Ethan's checks, aerial-photo gravel. City and town status stop mattering. The "needs a check" rule for unmeasured roads (Overall 40) goes, except for gravel-looking roads.
3. **Checks and ratings change scores, in the app and the build.** An accepted "paved" check sets pavement to a confirmed paved value (about 70) at once in the app, and the build reads accepted checks from the database like members' reports. Possibly a "smooth" kind for Ethan.
4. **Flow counts what stops you.** Stop signs and signals facing the road count in full; a side street joining with no control on this road counts a little (about 0.15); a same-or-bigger road crossing with nothing mapped counts about half (likely an unmapped stop); driveways count nothing. South Lakeshore goes from 21 to about 80.
5. **Twisty describes the road's shape, not its limit.** Twisty from the curves alone (cornering at a fixed reference speed, or curvy meters per km and heading change), so the Dragon and South Lakeshore are scored on their curves. The limit stays in Speed.
6. **Speed fits driving roads.** Full marks at about 55 mph, not 65; a 45 mph road scores about 65. Decision for Ethan: should a slow, very twisty road (the Dragon at 30) rank near the top? Option: Speed counts only where the limit, not the curves, holds a driver back, so a 30 mph road whose curves need 30 anyway isn't penalized.
7. **Signs: a lone lower sign doesn't take over a kilometer.** In the Louisiana survey, a single sign lower than the signs on both sides (school zone, curve advisory) covers 300 m at most, not half the way to its neighbors.

South Lakeshore with 2 to 5 (pavement confirmed 70, Flow 80, Twisty 45, Speed 67): Overall about 60, a solid driver's road.

**Order:** 1 (truth set) first, then 2 and 3 (pavement; most of the city loss), then 4 to 7, each checked on the truth set and on test builds for Louisiana plus two other states before any national rebuild. Pavement and Twisty changes can be tried from the exports alone (they keep the road lines); Flow and signs need state builds. National rebuild, one state at a time, and publishing, each with Ethan's OK.

**Progress (2026-12-05):**
- **14.2 built:** unknown pavement no longer counts (rules.unknown_pavement in the tile merge, the same rule in the build, scoring 4.4-draft). The app shows "not measured", sorts those last and leaves them out of stretch Overall. Driver's roads live to new: 80,473 to 101,702; Illinois 789 to 1,783, Louisiana 902 to 1,899, Pennsylvania 2,543 to 4,263, North Carolina 2,917 to 4,780; city streets 483 to 1,413, town roads 7,239 to 11,902. City and town streets still off the list now leave for limits under 30 mph and low Overall (mostly low Flow), which 14.4 to 14.6 address. South Lakeshore Drive is on the list but still Overall 36: its other scores are as low as its pavement guess.
- **14.3 built:** in the app, an accepted paved check sets an unmeasured road's Pavement to 70 and a rough check sets 15; Overall follows (South Lakeshore: about 42). The build doesn't read checks yet.
- **14.1 built:** "Your rating" box on road pages (site admin only) and /admin/ratings with agreement per score. Needs migration 20261230000000_truth_ratings.sql on the live database (Ethan's OK).
- **14.4 built (Flow), not live:** junctions weighted by road size (smaller 0.15, same 0.5, bigger 1.0), in the build and the on-request scorer; OSM cache v3. Test builds (eval_14_4), live rules vs new: Louisiana Flow median 55 to 81, driver's roads 1,899 to 2,134, listed roads with no stops and Flow under 40 from 477 to 16; Arkansas 66 to 86, 2,676 to 2,753; Illinois 58 to 81, 1,783 to 1,948. Overall moves up to +9; top 50 keep 38 to 44. South Lakeshore Flow 21 to 70, Overall 36 to 43 (about 48 with Ethan's paved check). Needs a national rebuild; best done once with 14.5 to 14.7.
- **14.5 to 14.7 built, not live (Ethan, 2026-12-05: slow, very twisty roads should rank high):** Twisty from a drive on the curves alone (55 mph cap, like the tracks); Speed = legal pace over the curves' pace (0.45 scores 0, 0.95 scores 100); a lone lower sign covers 300 m. App stretch scores match (fixture). Test builds (eval_14_5), live rules vs v5: Louisiana driver's roads 1,899 to 2,414, median Overall 37 to 50; Arkansas 2,676 to 2,815, 44 to 58; Illinois 1,783 to 2,128, 39 to 52; Tennessee 6,824 to 7,385, 42 to 57. South Lakeshore 36 to 57. The Dragon 48 to 72 but only rank 418 of 7,385 in Tennessee: 46 of the top 50 have estimated limits (mostly "about 45" on mountain roads), so they get full Speed while the Dragon's posted 30 counts. Gentler Speed settings barely move it (rank 212 at most).
- **14.8 built, not live: guessed limits follow the curves.** scripts/curve_limits.py measures, on roads 3 km or longer with one posted limit (every state's export), the limit by the pace their curves allow (shape drive average, 5 mph steps). County and city roads: pace 40 to 45 posted 30, 45 to 50 posted 35 (75th percentile; 25 at least). State routes are posted 55 at any pace, so their guesses stay. The build caps a guess at that, between steps by interpolation; the road's speed note says so. Test builds (eval_14_8, against eval_14_5): Tennessee 130 roads capped (unposted mountain roads like Fish House Way now "about 30"), top 50 keep 18; Louisiana none. The Dragon only rank 418 to 320: Overall still marks down any 30 mph road.
- **14.9 built, not live: a very twisty road isn't sunk by its low limit.** In Overall, Speed counts as at least 2 x (Twisty - 50) (scoring.toml overall.speed_floor; the Speed shown doesn't change). Tried on the 14.8 test exports: the Dragon rank 376 to 54 of 7,364 in Tennessee (Overall 72 to 82), the fast twisty state routes stay on top, top 50 with limits 35 or less 3 to 29. Counting Speed as at least Twisty from Twisty 80 put the Dragon at 38 but filled the top 50 with 30 mph roads (45). Louisiana's top: Parker Road 74 to 79.
- **Review of 14.4 to 14.9 (2026-12-05), before publishing:** nothing that breaks the rebuild. Fixed: a town speed zone signed at both ends (a run of same-value signs spanning 600 m or more) is no longer cut to 300 m at each end (Louisiana only, rebuilt after the fix); the on-request scorer (score_line) now caps guesses by the curves too. Left for the next rebuild: the curve table was measured on the simplified export lines, which read gentle curves about 3 mph slower than the raw OSM nodes the build uses, so roads with gentle curves (pace about 50 to 52) are capped a little less than intended (twisty roads are unaffected); measure it from the build's own geometry next time. scoring.toml still says version 4.4-draft; bump it with the next rebuild so every export carries the same label.
- **14.10 proposed: guesses inside parks.** Illinois's top roads were park roads (Giant City, Pyramid, Moraine View, Camp Piasa) guessed at 55, Illinois's typical county road limit, because federal data doesn't cover them. Roads with one posted limit that lie at least 90% inside protected land and have no federal data are posted 35 (median, 2,700 km nationally; 25 is the most common; county roads outside parks 45). Proposed: such a road's guess is the park median (35) instead of the county one. 14.8 already brings the twistiest down (The Winding Roads and Main Park Road to about 35) but leaves the gentler ones at 45 to 50. Needs another state rebuild, so it waits for the one after 14.4 to 14.9.
- **Next round, built on branch next-round (2026-12-05), not tested on a state yet:** 14.10 (a guessed segment with no federal data inside protected land uses typical_limits' new park group, falling back to county roads); the build reads accepted road checks (members fetch saves road_checks.json; rough 15, gravel 0, paved 70 where nothing is measured, the app's reasons; Ethan's verdicts first; the app skips a reason already there); curve_limits.py prefers the build's own pace (bins rt) over the export line; scoring version 5.0. To finish after the 14.4 to 14.9 rebuild is published: rerun scripts/typical_limits.py and scripts/curve_limits.py on the new exports, merge, test-build Illinois and Louisiana, then a national rebuild with Ethan's OK.
- **Next round tested (2026-12-05):** tables redone on the published 14.8/14.9 exports (park roads counted on their own; curve table about the same). First Illinois and Louisiana test builds guessed park roads at 25: the posted park roads of the minor classes are mostly campground loops (park|unclassified median 25). Fixed: a park guess is never below the typical park limit (35), a higher class counts (park secondary 45). Then Snake Road 55 to 35 (Overall 66 to 51), Ridge Lake Road 75 to 57, 38 Illinois roads changed limit; Louisiana's checked roads score like the app (South Lakeshore pavement 70, Overall 59; the two rough ones 15, one reason each, not two). Test builds skip the photo and Scenic steps, so their driver's-road counts aren't comparable. Next: national rebuild with Ethan's OK.

### 15. Social: fewer walls for new visitors (2026-12-07, live)

Why: 12 accounts, all from Nov 16 to 29, none since, nobody back on a later day. Every social button sent a guest to a bare "Sign in" page and lost what they tapped, and empty sections ("No reviews yet", "Nobody's in yet") made the place look empty. Full review: social-review.md in the session notes.

- **15.1 The tap happens after sign-in.** Save (road page), Join (group page), Follow (profile), "I'm in" (Sunday's line), the + choices (road, place, heads-up), and the new one-tap answer (15.3) are remembered on the device (lib/pendingAction.ts) and done once you're signed in and have a profile: the road is saved, the open group joined (a request group opens the request box), the person followed, you're in, the add or heads-up starts, the answer saved. New members get there through profile setup and "What do you drive?", as before. Kept for 30 minutes, then dropped. Only which road, group, person or Sunday area; never where anyone is. The plain "Sign in" in the top bar and the menu forgets any old tap and comes back to the page you were on.
- **15.2 Sign-in says why.** The headline names the tap ("Sign in to save Russ Norris Road", "Sign in to join ..."), with "We'll do it as soon as you're in", and four lines on what an account gets you. "Free" and "your email is never shown" under the form.
- **15.3 One tap on a road: how far would you drive for it?** The four answers sit on every road page under the reviews, for guests too. Members save with one tap (keeping the rest of a review they already have), then "Add more" opens the full form. Guests tap, sign in, and it's saved (15.1). "Write a full review" stays for members.
- **15.4 Quieter for guests.** Guests don't see "No reviews yet" (the section is just "Driven it?" and the question) or "Nobody's in yet" on Sunday's line. People is in the menu only for members, and the Bounties pill on the installed app's map only for members (everyone still has Bounties in the list's filters).
- Checked: unit tests for the stored tap (kinds, 30-minute limit, junk dropped, headlines), typecheck, lint, all 150 tests. In the local preview on a phone-size screen, as a guest: + then Heads-up and road Save land on sign-in with the right headline and the tap stored; the top bar's Sign in clears it and remembers the page; the guest menu has no People. Not checked in a browser: the signed-in half (the tap actually happening, the one-tap answer saving), because the local database (Docker) wouldn't start.
- No database changes. Nothing to apply; needs a push to go live.

### 16. State pages: best driving roads in each state (2026-12-07, live)

Why: people search "best driving roads in Tennessee"; the site had no page for that.

- **16.1 Data.** The tile merge writes public/data/us/states.json: each state's driver's road count and its top 25 by Overall (ties by Twisty, then ID), light. `python -m pipeline state-tops` builds it from the squares already published (done for the 2026-12-06 release: 49 states, 730 KB). Roads with no state (over the border) are left out.
- **16.2 Pages.** /best-driving-roads (every state, its count and best road) and /best-driving-roads/<state> (intro, the top 25 with name, nearby town, length, Overall, Twisty and the list's limit text, each linking to its road page, then links to the other states). Static, built with the site; states with fewer than 10 driver's roads get none (Washington, DC). Title, description, share card (top 3 roads), canonical address, and a schema.org list for search engines.
- **16.3 Links.** In the sitemap (index and 48 states), a line near the top of About, and Vercel Analytics gets the state page address as it is (public pages). The visit counter files them under "other": a "state" kind would need a database change.
- Checked: unit tests (pipeline and app), typecheck, lint, a production build (all 48 pages and cards prerendered), and in the local preview on desktop and phone size.

### 17. Second code review: everything since Dec 2 (2026-12-13, live the same day; scoring parts live with the 2026-12-15 national rebuild)

Four reviews (social and meets, database, map and pages, scoring) of 76 commits, 15 findings each at most, then fixes.

- **17.1 Coming back keeps what you typed.** Returning to the tab made new user and profile objects, which reloaded pages and wiped open forms. AuthProvider keeps the same ones; pages reload quietly after 20 s or more away (lib/useOnReturn.ts), never while editing. Failed saves, loads and blocks say so.
- **17.2 Meet form.** A retry updates the meet instead of making a second one, even when the first answer was lost (the form picks the ID); times are on the event's own clock; stop and end times move with the start; Enter in search and note boxes doesn't save.
- **17.3 Database (20270101000000_review_fixes_december.sql).** Deleting a meet with automatic posts works; an unknown time zone is refused and one bad event never stops the others' reminders; "the location is out" waits for a location; posts off means off; leaving or being removed takes your coming RSVPs and, in a private group, your spots; a removed member needs a new direct invite; a group whose organizer's account is gone passes on; a private group going public drops other people's spots; dead invite links say nothing about a private group; a block stops edits to old direct messages; unreadable road lines are refused; the same person can set off the same notice 3 times a day; 3 Sunday areas, 50 chat photos a day and 500 in all. supabase/tests/database/review_december.test.sql has 52 checks; about 30 fail on the old rules.
  - **Order for going live:** the migration first (`npx supabase db push --remote`), then push main: the new meet form sends its own event ID, which the old database refuses. Done 2026-12-13, in that order; no saved score was left to clean up afterwards.
- **17.4 Map and pages.** The map's helper file carries MapLibre's version, so a saved copy from an older version is never used; a road page is sent with the road itself; a slow road doesn't open after you've moved on; roads draw before members' checks arrive; at most 8 road squares are kept beyond the ones on the map; share tags stay in the head; share cards refresh within a minute; unknown profiles are a real 404; app files unused for a week are cleared after an update. Each server function carries only the data it reads (road pages 18.8 to 6.8 MB, most pages about none): a file a page reads must be listed in next.config.ts.
- **17.5 Scoring and rebuilds.** Missouri reports roads twice in the federal data, once with no owner, and Tennessee's divided highways sit 13 to 30 m off their federal line: both got county speed guesses. Fixed for the next national rebuild. Verdicts, checks and photo notes follow a road to its new ID when each road covers 80% of the other (pipeline/moves.py), so a road split in pieces is checked by hand; `python -m pipeline check --moved` lists the rest. rebuild_national.py says NOT READY TO PUBLISH when a note hasn't reached its road's new ID yet; run it again and it builds just those states. Expect most national rebuilds to need that second run. Building by hand: run `check --moved` before publishing, and commit pipeline/tables/release_people.json with the release. The on-request scorer waits for a retry instead of saving half answers, and leaves unmeasured pavement out of Overall. Downloads are checked by size and checksum; a merge swaps in whole; mixed scoring versions stop it; a rebuild builds Delaware twice, before and after, to catch bad memory. The next rebuild builds every state once (no saved record of inputs yet). After it: run scripts/typical_numbered.py, and commit that table and moved_cover.json.
- **17.6 Updates.** Next 16.5, MapLibre 6.21, Supabase CLI 3.5, setup-node 7, duckdb 2.0.1, pillow 13. pyproj 3.8 and rasterio 1.5 need Python 3.12 and are skipped.
- **17.7 Second look.** Two fresh reviews of the fixes found 14 more things, all fixed or written down above. Then tested signed in on a local copy: a half-typed meet edit and road review survive 20 s away, a lost answer doesn't make a second meet, stops and times save, a drawn road on a scored one takes its score without a request, being removed closes the group, and leaving works. That showed a group's own lists didn't refresh on return (fixed), and leaving a private group ended on "not found" (now your groups).
- Checked: 194 app tests, 185 pipeline tests, 629 database tests on local Supabase, typecheck, lint, production build. Not tested: a real state build or merge with the new scoring code (no heavy jobs until the RAM is fixed).
- **Left as is:** published squares hold each section's modeled time, used for stretch scores and never shown. Publishing a rounded Twisty per section instead would move most stretch scores under 3 points and a few by up to 28 (Ethan to decide).
- **17.8 National rebuild (2026-12-15, live).** All 50 regions built on two lanes in about 10 hours on the two good memory sticks; Delaware the same before and after. It stopped once (one photo note), as expected; the second run took 4 minutes. 215,351 roads; 38 of the 1,795 top roads changed. County Roads 202, 207 and 232 (Texas) lost their verdicts to new road IDs; Ethan said take them off, so the verdicts were added under the new IDs and Texas built again. typical_numbered.json redone (same numbers). Then MapLibre 6.22, Next 16.5.1, Supabase CLI 3.6 and osmium 4.4 (Delaware the same); scikit-learn 1.10 needs Python 3.12 and is skipped.

### 18. Getting new members (2026-12-15)

Why: 13 members, none new since Nov 29. About 5 to 15 new visitors a day in December, and 1 returning visitor in two weeks. A search for the site found nothing, so Google may not know it yet. Ethan added the sitemap to Google Search Console and Bing Webmaster Tools on 2026-12-15.

- **18.1 Where visits come from.** At the start of a visit the app counts one word for where it came from: Google, Bing, DuckDuckGo, other search engines, AI chats, Reddit, Facebook, Instagram, X, YouTube, other sites, or direct (lib/viewCount.ts visitSource). A `?ref=` or `utm_source=` tag on the link goes first, since apps often hide where a tap came from, so links we post can say `?ref=reddit`. Only the word is counted, in the same daily and hourly totals as page views; the database drops anything not on the list (migration 20270102000000_visit_sources.sql). The admin's stats page shows it for the chosen days (admin_visit_sources). State pages now count as "State pages" instead of "Other" (the Dec 10 spike of 49 was probably them). The About page says so.
- **18.2 Posts for car and motorcycle communities.** Drafts for Ethan to post himself, each leading with a state's top roads and linking to its state page with a `?ref=` tag.

### 19. Privacy and security review (2026-12-15)

Why: before posting to Reddit, Ethan asked for a full privacy and security review. Three reviews (database, app, setup) plus checks of the live site: what a signed-out visitor can read through the API, storage, sign-in settings, headers, and the GitHub settings. Private spots, members, meet locations, messages and profiles held up. These were the gaps, fixed in one pull request (migration 20270103000000_security_review.sql):

- **19.1 Spam limits.** 20 messages a minute and 500 a day per person; 20 new direct chats a day. There's still no report button.
- **19.2 A private group that goes public.** People who join after the switch don't see chat from before it, or where past meets were. Coming meets drop their copies of members' private spots (spot_groups already did). The switch time (groups.went_public_at) is set by the database only.
- **19.3 No passwords.** Sign-in is by email code or Google, but an account could be made with someone else's email and a password, and the password would have kept working once they signed in. Accounts no longer keep a password (a trigger on auth.users).
- **19.4 Sign-in links ask first.** A sign-in link opened in a browser that didn't ask for one in the last two hours asks before signing in, so a link someone sends can't quietly sign you in to their account. Only sign-in and new-account links work there. The page to return to after signing in must be on this site.
- **19.5 Headers.** No framing by other sites, no plugins, no file-type guessing, other sites get only the site name, no camera or microphone.
- **19.6 Smaller ones.** Visit counts are sent without the sign-in. Signed-out visitors see how many are going on a Sunday, not who. A private profile's public roads show on it only to followers. Moving a public road to another road or part of one goes back to review. GIFs must really be GIFs (other images lose their photo details; GIFs are kept as they are). The map tile fallback only passes tile addresses. Signing out clears where you were headed and meets you made on that device. The API roles can't empty tables. The scoring workflow's secret key goes only to the step that uses it.
- **19.8 Follow-ups from a second read (2026-12-16).** A second, independent review of 19.1 to 19.6 found three gaps, fixed in migration 20270104000000_security_followups.sql and the app. (1) The site still picked up a sign-in carried in the address bar on any page, so a link with someone else's sign-in in it could still sign you in to their account without asking: now only /auth/confirm takes one, after the same question. (2) Chat photos from before a group went public were still readable by people who joined after: photos now follow the messages' rule. (3) Chats others started with you counted toward your 20 new chats a day: conversations now note who started them (started_by), and only those count. Also: limit messages now say what the limit is instead of "isn't taking messages", and the admin's first visit on a new device isn't counted. Left as is: a meet place copied from a spot that was later deleted can't be told apart from a typed-in place, so going public keeps it.
- **19.7 Left for later.** Modeled speeds in the published road squares (speed.share, bins) come out at the next rebuild. Photos left behind when a road photo is replaced. Heads-ups keep who posted them until a day after they end.

### 20. Dirt roads on the driver's list (2026-12-17)

Found checking the Reddit drafts against aerial photos (2026-12-16): 5 of Colorado's and 2 of California's top roads were dirt (47 4/10 Road, BLM 2508, Smith Creek Road FR 489.1, Hondah Drive, Elk Mountain Trail; East Creek Road FR 2N14, Fir Root Springs Road FR 3N21).

- **Why.** A road with no surface on the map counts as paved unless the aerial-photo check says gravel (12.7). Since 14.2, unmeasured pavement no longer holds a road in Needs a check, so those roads went straight to the driver's list, after the photo download had run: five of the seven were never read, and the two California ones read 73% and 77% gravel, under the 80% cut. 801 of the 1,197 roads on the state pages had no surface on the map and no measured pavement. (The Surface score of 60 or 80 for untagged roads isn't part of Overall, so changing it would change nothing.)
- **What tells them apart.** Of roads whose surface is on the map: Forest Service and BLM road numbers 92% gravel; minor roads with under 0.5 buildings a km 92%; minor roads federal data doesn't list 89% (94% with under 5 buildings a km); minor roads with 10 or more a km 4%. The photo readings agree on untagged roads: 0.78 average chance of gravel with almost no buildings, 0.26 with many.
- **Checked by eye.** A random 20 of the roads the rule moves, looked at blind in USGS aerial photos: 16 dirt or gravel, none paved, 4 couldn't be told. A random 8 it keeps: 4 dirt, 2 paved, 2 unclear, so the rule alone isn't enough (part 2).
- **20.1 The rule** (pipeline/rules.py `back_road`, scoring.toml [back_roads]). A minor road (unclassified, residential, service) with no surface on the map, no measured pavement, not kept by the state, that is a Forest Service or BLM road, has under 0.5 buildings a km, or isn't in federal road data and has under 5 a km, gets "no surface on the map, and most roads like it are gravel (needs a check)". A member's check or a person's verdict brings it back. The build applies it; `python -m pipeline.backroads` put it on the 2026-12-15 exports (15,508 roads, copies from before in E:/sunday-line-data/out_before_backroads_2026-12-17). Bounties shows these last, like photo notes. It changes no score, so the scoring version stays 5.0.
- **20.2 Photos read the driver's list too.** `photos fetch` now also reads driver's roads with no surface on the map and unmeasured pavement from Overall 70 up (`--min-drivers`): 6,900 roads plus 4,400 to learn from, about 8 hours (started 2026-12-17). Then `photos score` and `photos apply` flag the sure ones (0.8), as before.

### 21. New map colors: Dusk and Daylight (2026-12-20)

Ethan likes the colors of the Find My map on iPhone and asked for a scheme like it, previewed first. Two styles joined the picker (lib/mapThemes.ts), in our own colors:

- **Dusk, the new default** (Ethan's pick): soft charcoal land, deep greens, rich blue water. A device that picked a style keeps it. The spot editor's small map and the loading backgrounds use it too.
- **Daylight:** pale land, fresh greens, sky blue water, white roads with a thin edge (the new `edges` in a style). Not the default because dark purple, our lowest score color, stands out on a light map as much as yellow, the highest.
- The map credit is now dark on light maps (Daylight, Road Atlas, Trail Map).

### 22. The app's colors follow the map (2026-12-20)

Ethan: with Dusk the map is a lighter grey, and the rest of the app looked too dark next to it. The app's colors now follow the map style. Dusk (the default) lifts the panels, top bar, floating buttons and cards to greys that sit with its land; every other style keeps the original near-black set. The early script in layout.tsx sets html[data-map] from the saved style before the page shows, so nothing flashes, and the phone's status bar color follows the top bar (lib/mapThemes.ts showMapStyle). Floating controls that had their own dark colors now use shared ones (--float, --float-raised, --float-line, --top). The faintest text is a little lighter in Dusk to stay at 4.5:1 on every panel. The installed app's splash color is Dusk's too.

### 23. Simpler menus (2026-12-20)

Ethan got lost changing the map style in his own app: it took three taps through the road list's filters (List, More options, Map style), and the menu under the avatar had no settings at all. A review of every control and the anonymous visit counts (review/menu-review-2026-12-20.md, not in git) found most visitors only use the map and road pages. The fix follows Google Maps, Apple Maps and Find My:

- **23.1 Map look.** A layers button with the locate button on the map opens a sheet with a picture of each style (public/map-looks, captured over Lake Tahoe), Satellite as one of the tiles, and which spots show. Changes apply as they're tapped. Satellite is now kept on the device like the style (sl-satellite).
- **23.2 One You menu everywhere.** The avatar in the top bar opens the same menu as the installed app (components/YouMenu.tsx); before, it went to your profile. It adds Messages, Map look with the current style, and Settings.
- **23.3 Settings** (/settings). Map look, notifications on this device, private profile and who can message you (moved from Edit profile, with their own Save), and sign out. Edit profile keeps name, pictures, garage and gallery.
- **23.4 The list keeps list things.** "More options" is now "Filters": distance, road length, only what's in view, and where distances run from. Map style, satellite and the spot layers moved to Map look. One signed-in check (useSignedIn), the road pills come from the filters' list, and old styles from an earlier layout are gone.

### 24. Light app for light maps, a cleaner + menu, a quieter credit (2026-12-20)

- **24.1 Light maps, light app.** Daylight, Road Atlas and Trail Map now turn the whole app light (html.light-ui, set before the page shows and by showMapStyle). Every text color is 4.5:1 or better on every light panel; the accent as text (links, active tabs) is a darker amber there (--accent-text). Satellite counts as a dark map. On the installed iPhone app the clock and battery are always white, so a dark band stays behind them on light themes. The Map look sheet groups the tiles as Dark (with Satellite) and Light.
- **24.2 The + menu** opens like a speed dial: the map dims, the layers and locate buttons step aside, and Add a road, Add a place and Heads-up sit right above the ×. A tap on the map or Escape closes it.
- **24.3 The map credit on phones** shows when the map opens and folds into the (i) 5 seconds after the map has drawn (before, only at the first drag). OSM's attribution guidelines allow this; the credit has to stay on the map itself, so it can't move to About alone (About already lists every credit).

### 25. No credit strip on phones; cards use the space (2026-12-20)

Ethan asked to free the bottom of the map. OSM's attribution guidelines (osmfoundation.org/wiki/Licence/Attribution_Guidelines) let a credit fold "automatically after five seconds", as long as the licence stays easy to find, for example from "an 'About' option in a menu". So on phones the credit shows when the map opens, folds after 5 seconds (24.3), and now its (i) hides too. The credits stay on About (#credits) and in one line at the bottom of the Map look sheet, which every layout reaches (About is hidden from a phone browser's top bar). The road cards sit above the credit while it shows, then glide down 22px into its space, 12px off the bottom edge; the buttons above them follow.

### 26. Road pills at the bottom edge (2026-12-20)

With the credit strip gone (25), Ethan looked at four bottom layouts (review/menu-mockup/bottom.html) and then five pill versions (pills.html) and picked C2: floating one-line pills, no fade. Each pill is score, name, and Twisty; spots show their mark, name, and kind. The full details (rank, length) are in each pill's spoken label and on the road page. Pills are 40px tall and sit 6px above the home bar area once the credit folds (34px while it shows); the buttons stay 14px above them. The lit pill (the road under your thumb) gets an orange outline. Pills differ in width, so the swipe tracking measures each one instead of assuming one card width.

### 27. Sheets that move with your finger (2026-12-20)

Ethan felt people struggle with the half-height sheets. Before: only the thin handle dragged, the stop was picked by where the finger lifted (a quick flick snapped back), tapping the map did nothing, there was no close button, and at half height the road's name was cut off under the button row. Now (all six, built together):

1. The whole sheet drags (components/shell/useSheetDrag.ts). Pulling down where the page under the finger is scrolled to the top shrinks the sheet; pushing up grows it until it's full, then the page scrolls. Decided on the first real move, before the phone starts scrolling; sideways swipes, text boxes, and anything marked data-no-sheet-drag are left alone.
2. Flicks count: a finger moving faster than 0.45 px/ms when it lifts goes one stop that way (restingStop in lib/sheetMotion.ts, with tests).
3. A tap on the map that hits nothing: a road or spot goes back to the map (view kept, pills back); the list closes; a heads-up card closes.
4. Road and spot pages put the score, name (two lines at most), and a round close (×, or ← when it goes back to a page) on top, with Save, keep offline, and Share under it. The address line and chips start the scrolling part. Desktop gets the same header.
5. The List chip opens the list at half, like a road does; swiping down from a road or spot goes back to the map.
6. Pulling the pills up opens the list, following the finger (the row is touch-action: pan-x, so sideways stays a swipe through the pills).

Tested with synthetic touches at phone size (the browser pane only sends mouse clicks). Needs a real iPhone check: the scroll-or-drag choice is the part a phone can disagree with.

### 28. Glass, a clearer road switch, light-map colors, and four Easter eggs (2026-12-20)

Ethan wanted the app to feel like the iPhone's new frosted glass, found the road pills at the top hard to use, wanted something hidden in the app, and found the Driver's road colors too dark on light maps. Prototyped first (review/glass/index.html), then built:

1. **The road switch** (installed app top bar): Driver's, Scenic, Gravel (and Bounties when signed in) sit in one glass capsule, like an iPhone segmented control. An orange lens slides to the one you're on, which shows a small arrow. Tapping the one you're on opens the list at half (or closes it). The hidden double tap and long press are gone. The List button is a round icon button.
2. **Glass**: the floating controls (search, round buttons, chips, road pills, the + menu items, the Map look and You menus) blur and tint the map behind them, with a bright rim on top. The half-height sheet is frosted too; the full sheet stays solid for reading. Light maps get frosted white glass. Phones asking for less transparency, and browsers that can't blur, get the old solid colors.
3. **Light-map road colors**: on Daylight, Road Atlas and Trail Map the score lines run pale lavender (low) through pink and coral to a deep amber (best), instead of the dark violet ramp made for dark maps. Still light to dark with the score; the outline is softer; the legend matches. The score badges keep the usual colors.
4. **Easter eggs** (lib/eggs.ts, with tests):
   - Tap a road's name 7 times quickly on its road page: a little car drives that road and says how many miles of smiles it was (lib/sundayDrive.ts). (First built on the logo, but each logo tap also sends the map home; moved in 29.)
   - Swipe to the end of the road pills: a "ROAD ENDS / The fun doesn't." sign. Only with 3 or more roads in the row, so it never shows alone.
   - The glovebox: with the full list scrolled to its end, keep pushing up. The list lifts and shows a find from the glovebox. (The prototype used pulling down past the top, but that now shrinks the sheet, from 27.)
   - Search for "are we there yet", "shortcut", "the long way", or "sunday": a short reply; "sunday" also warms the map with a golden glow for a few seconds. Real places are still found as usual ("Sunday Road", "Long Way Road" get no reply).

### 29. Polish after Ethan's first look at 28 (2026-12-20)

1. **Shadow lines**: the top and bottom pill rows scroll sideways, and a scroller cuts off what pokes past its edge, so the soft glass shadow ended in a hard line under the pills. In those rows the shadow is now small enough to stay inside the row.
2. **The Sunday drive egg** moved from the logo to the road's name on its road page (7 taps). A full sheet drops to half, and the road fits above it.
3. **A slimmer handle**: a short bar on the sheet's own glass (18px instead of 36px), no band or line under it. The whole sheet drags (27), so the bar is a hint; its touch area still reaches past it.
4. **Road and spot page buttons**: Save, Offline, and Share are equal tiles with an icon over a short label, like an iPhone place card. Share stays orange. The close button draws its × (a text × sat low), so it's exactly centered.
5. **Status chip**: "Candidate?" sits on the right of the address line, which wraps beside it.

### 30. Grey interstates on Dusk (2026-12-20)

Ethan didn't like the yellow interstates on the Dusk map. They were a tan (#8a8064) that read as yellow beside the scored roads; they're now a plain grey (#80848b), a step lighter than major roads, so they still read as the big roads without competing with the score colors.

### 31. A lighter list in the installed app, and a proper score tile (2026-12-20)

With the road switch on top (28), the installed app's list repeated it: the Driver's roads / Scenic / Gravel / Bounties chips and the Sunday's line card (its chip is in the top row) took most of the half sheet, so about one road showed. Ethan picked option B from two mockups:

1. **Titled header** (installed app in portrait, the same CSS rule that shows the switch): the type as a title ("Driver's roads"), a line like "316 roads in view · best overall first", and two round buttons. Sort is a real select laid over its icon, so the phone shows its own picker; Filter opens the same options, with a dot when any are on. All and Off moved into Filters as "Every road type" and "Hide roads". The phone browser and desktop keep the full header, since they have no switch.
2. **Score tile**: the list was built with a 44px square score tile, but a later general .badge rule had squashed it into a small pill pinned to the row's top line. It's a 44px square again, centered in the row, on the left like the road page and the bottom pills.

### 32. Every score in the half sheet (2026-12-20)

At half height an open road showed only four of its six scores. Ethan tried score tiles and rings (never published) and went back to the bars; instead, on phones Save, Offline, and Share are round icon buttons in the title row beside the close button (36px each; their words stay for screen readers, and Share turns to a check when the link is copied). The title is 20px there and wraps to two lines, and the score rows sit a little closer. All six bars show at half height on a 375 x 812 phone. Desktop keeps the labeled tiles.

### 34. The road's place, length, and distance as pills (2026-12-20)

The dotted address line ("Near X · State · 5.0 mi · 5.4 mi from you") became: the place on one line with a pin (Candidate on its right), then pills for the length ("5.0 mi long") and the distance ("5.4 mi away" from your location, or "from map center" / "from" a place you picked). Gravel and surface warnings join the pills. On phones the spacing is a little tighter so all six scores still show at half height.

### 35. Pill words centered on the letters (2026-12-20)

Ethan saw the pill words sitting off center on his iPhone. Windows and iPhones read Barlow's built-in line spacing differently, so text centered by the font's box can land a pixel high or low. The road page pills now trim each word's box to the letters (text-box: trim-both cap alphabetic, Safari 18.2+ and Chrome 133+), so the capitals sit exactly centered everywhere; older browsers keep the old spacing.

The locate button's crosshair (with a dot that turned blue while your location was on) became an arrowhead with two winged tips, pointing up. It's an outline normally and fills in while your location is on, so the state still shows without the blue dot.

### 36. The glovebox shows pictures, not words (2026-12-20)

Ethan asked for little pictures instead of the one-line finds. The glovebox now tips out three small colored drawings (a folded map, fries, sunglasses, a tire gauge, a parking stub, pennies, a guitar pick, the owner's manual, an air freshener tree, a cassette, keys), tossed at slight angles; they pop in one after another (no animation with reduced motion). Each open picks a different set of three from six. Drawings live in components/shell/GloveItems.tsx and stay hidden from screen readers, like the rest of the glovebox.

### 37. Riders included in the wording (2026-12-20)

Ethan wants the app to welcome motorcyclists without taking anything from cars. The rule: lead with drive, then add ride. Lines about you or what you own name both ("What do you drive or ride?", "car and bike groups", "cars, bikes, and photos"); review buttons use neutral words ("Been on it?", "How far would you go for it?", "I've done it", profile tab "Roads"); car-culture phrases riders use too stay (Driver's roads, Sunday drive, Cars and coffee). The tagline and share cards say "Great roads to drive and ride". State pages are now "Best driving and motorcycle roads in <state>" (addresses unchanged), so they can show up in motorcycle searches; titles can move rankings for a few weeks. Also: "vehicles a day" for the state traffic count, "Plan your trip", and the safety lines name riding. The About page still says the scoring model slows "the car", because that's how it works. Labels only: no database or link changes.

### 38. Phone browsers: Sunday's line scrolls in beside the List chip (2026-12-20)

In a phone browser (not the installed app) the top row wrapped, leaving "Sunday's line" alone on a second line under the search. Now the search and chips stay in one row: the chips (List, route, Sunday's line, back) sit in a strip that scrolls sideways, with Sunday's line peeking in at the right edge. The search box stays outside the strip so its dropdown isn't clipped. Screens 900px and wider are unchanged.

### 39. Member chips centered; rating small print smaller (2026-12-20)

The road page's member chips ("Paved: 1 member checked", loose gravel, "One of the best around here") sat high: an older rule made them inline-block inside a 36px chip. They're inline-flex again, with the words trimmed to the letters like the road pills (plan 35). In Ethan's private rating form, the note under Speed ("Slowing for curves ... counts for Twisty, not Speed.") is now small, dim, and tucked under its question so it doesn't read like another thing to rate.

### 40. No List pill at the top; Messages opens at half (2026-12-20)

The List pill came off the top of phones: the road cards pull up into the list, and in the installed app tapping the chosen road pill opens it too. In a phone browser it comes back only when there are no road cards to pull up (nothing in view), so the list and its filters are never out of reach; a hidden "Open the list" button beside the cards does the same for keyboards and screen readers. The Messages inbox now opens the sheet at half, with the map still showing; the + (new message) takes it to full, and a conversation opens full so there's room to type.

### 41. Roads fade in when they first appear and when the view changes (2026-12-20)

Roads used to pop onto the map. Now they fade in over 350 ms when they first show (opening the map, turning roads back on) and when the view changes (Driver's roads, Scenic, Gravel...). Not while panning: each pan replaces the whole set of roads, so a fade there would blink every road on screen. No fade with Reduce Motion on.

How: the zoomed-out dimming of weaker roads moved from the main line's opacity (which depended on score and zoom) into its color's alpha (lib/mapStyle.ts roadLineColor, same look, light maps too). Measured in the preview: changing a score-based opacity makes the map reprocess all ~5,000 roads on every step (48 reprocessing events for an 8-step fade), while a plain-number opacity fades on the GPU with none. So the road layers (glow, edge, line, scenic dots, names) drop to clear at once and ease back to their own values.

### 42. The map glides with the sheet instead of jumping (2026-12-20)

Pulling the road cards up (or the sheet down) moved the map's center in one frame while the sheet slid over 240 ms, so the map jumped. Now the map moves with the sheet: same 240 ms, same easing (lib/sheetMotion.ts SHEET_MS and sheetEase). It adds no wait: the map starts moving the moment the sheet does and stops when it stops. The map's padding still changes at once (the view is held still for that frame, then eased), so a road picked in the same moment is framed for the new padding, as before. While a finger is moving the map, or with Reduce Motion on, it changes at once as before.

### 43. Search results above the road pills (2026-12-20)

In the installed app, search results showed behind the road pills under the search. The search box's frosted glass makes it its own layer, which trapped its results list under the pill row drawn after it. The search box now sits a layer above the pills (position: relative; z-index: 2).

### 44. Countries on the admin stats page (2026-12-20)

The stats page's Vercel section now has a Countries card under "Phones and computers": unique visitors by country for the chosen period (top 12), with names from the browser ("US" shows as United States). It comes from the same Vercel Web Analytics query as referrers and devices (/api/admin/visitors, by=country), so Sunday Line stores nothing new: no IP, no city, no address, only Vercel's country count. If Vercel doesn't answer for countries, the card just doesn't show and the rest of the page is unaffected.

### 45. Second privacy and security review (2026-12-20)

Why: Ethan asked for a full security and privacy double check. Three independent reviews (database, app code, privacy promises against the code), plus live checks: signed-out reads of every table and private file bucket (only public profiles' and the public group's rows came back), row security on every table, no secrets in the public repo's history, 0 package vulnerabilities, headers on the live site. Plan 19's fixes all still hold. Found and fixed (migration 20270105000000_security_review_two.sql and the app):

- **45.1 A group's private past stays private per member.** went_public_at moved each time a group went public, so public, private, then public again let people who joined in the first public stretch read the chat, chat photos and meet places from before it. Each member now keeps the cutoff from when they joined (group_members.sees_from, set by the database only, never moves). No group had done this yet.
- **45.2 Earlier meets.** People who join after a group went public don't see its earlier meets or who went to them (chat and meet places were already hidden). RSVPs show only for meets you can see.
- **45.3 Push addresses** must belong to Google, Mozilla, Apple or Windows push services, so the sender can't be pointed at another site.
- **45.4 GIFs** keep their frames and loop, but comment, XMP and other hidden blocks (and anything after the end) are dropped in the browser (cleanGif in lib/images.ts).
- **45.5 Headers.** Referrer-Policy is strict-origin, so even this site's own analytics never gets a group or chat address from a referrer; forms post only to this site.
- **45.6 Delete your account** (Settings, type your username): the app removes your files (pictures, garage and gallery, road photos, chat photos, pictures of groups where you're the only member), then delete_my_account() deletes the sign-in record, which takes the profile and everything of theirs. Groups they organize pass to the next member (hand_on_group); a group left empty is deleted.
- **45.7 About wording** now matches what happens: the area on screen (not your position) goes to the map, road-file and heads-up services, and the line's address names a 60-mile square; the hosts are named; Vercel also gives device type and referring site; road photos on private profiles show without the name; page counts note signed in or not and new or returning.
- **Left as is:** a blocked person can sometimes tell; visit counts can be inflated by a script; a private member's approved public roads can be listed through the API (each road page shows "By <name>" anyway); the /streets tile fallback can be used by other sites; modeled speed fields in the published road squares (speed.share) still come out at the next rebuild (19.7).

### 46. Clearer glass on the controls (2026-12-20)

Why: Ethan wanted the cards, pills, and search more see-through, "more glassy". Lowering the dark tint alone barely showed on dark maps: the 16px blur smeared the map into an even wash. Six prototypes (review/glass, not committed); he picked E, between frosted and crystal. The controls (search, pills, cards, round buttons) are now a light frost (white 9% on dark maps, 26% on light ones) with a light blur (4.5px, saturated, a little darker on dark maps and brighter on light ones) and a brighter edge, so roads and ridges keep their shape behind them. Their own settings (--glass-ctrl-blur, --glass-ctrl-hi) leave menus and the half sheet on the heavier blur for reading. Phones that ask for less transparency, or can't blur, still get the solid look. After it went live the edges looked too bright on dark maps, so after five edge options he picked a dark outline: the rim is 35% black instead of a white glow, with a faint top highlight (18% white). Light maps then matched it: a 32% black outline (20% nearly disappeared on a bright map) and a 60% white top highlight.

Apple's own Liquid Glass (the bending, lens-like iPhone glass) is a native app material: Safari doesn't give it to web pages, and the refraction trick some sites use (an SVG filter in backdrop-filter) works only in Chrome, not on iPhones.

### 47. The whole app in the home glass style (2026-12-20)

Why: Ethan wanted the rest of the app to match the glass map controls. Three levels were prototyped on the road sheet, Groups, Sign in, and the menu (review/glass, not committed): controls only, plus glass menus and sheet, plus glass full pages. He picked the full one. Buttons, fields, chips, pills, setting rows, and the round icons on every page now use the home control look: the same frost, dark outline, and soft top highlight, with rounded pill shapes. Accent buttons get a matching dark edge, and selected chips stay accent. The menu and the half sheet are clearer glass (55% and 60% tint) with the dark outline, and full-height phone pages (Groups, Settings, About, Messages) are frosted glass over the map (72% tint, 22px blur). The Google button keeps Google's colors and only takes the rounded shape. Phones that ask for less transparency, or can't blur, get solid panels.

### 48. Better satellite, still free (2026-12-20)

Why: Ethan said the satellite looked bad: pale, blurry, and it popped to a different map when zoomed out. The USGS service switches to a dark world photo below about zoom 7, its farm-survey photos (NAIP) are washed out with seams between survey years, and its last detailed level is 16. Three looks were compared (review/satellite, not committed): now, a free fix, and Esri World Imagery (sharpest, but needs an account and key, with a monthly free allowance). He picked the free fix. Zoomed out, the satellite is now EOX's Sentinel-2 cloudless 2016 mosaic (CC BY 4.0, credited on the map and About), which fades into the USGS photos between zoom 9 and 10. The USGS photos get more color and contrast. The seams between survey years and the softness past zoom 16 remain; Esri is the way to fix those if wanted later. About now names EOX as a map host.

### 49. The list matches the cards (2026-12-20, fixed again 2026-12-21)

Why: Ethan noticed that pulling up the sheet changed which roads were in view, so the list didn't match the cards he had just seen. The map glides up with the sheet (plan 42) so its center stays in the open space above it, and that glide counted as a map move: the in-view area slid south, dropping roads at the top and adding roads hidden under the sheet. The glide is now marked as the sheet's own move and doesn't change the roads in view, so the list opens with the same roads in the same order as the cards, and pulling it back down keeps them. Moving the map yourself still updates both.

Follow-up (2026-12-21): skipping the glide left the cards stuck after you moved the map in the list and pulled it back down, because the glide back down was skipped too. Now the roads-in-view area is always measured the same way: the whole map as it is with the sheet down, around the view's center. The sheet only moves that center, so the area stays put as it opens and closes, and moving the map in any state updates the list and the cards alike.

### 50. A lit card follows you to a new place (2026-12-21)

Why: Ethan asked that when a card is lit (swiped to, not opened) and you move the map somewhere else, the light goes to the next best road instead of going out. Now, when the roads in view change while a card is lit, a road still in view stays lit and its card slides under your thumb; if it's gone, the best road now in view is lit and the row scrolls back to the start. Cards that just appear still don't light anything until you swipe.

### 51. Every road type turns back off (2026-12-21)

Why: Ethan found that in the installed app's Filters, Every road type could be turned on but not off: tapping it again did nothing. Now a second tap goes back to the road type you had before (Driver's if none). The Database tests check had also failed on every push since plan 45: one test used a made-up push address the new rule refuses, and the two new database functions were typed into the wrong spots in lib/database.types.ts. Both are fixed.

### 52. Clear list title bar, and the last stale database file (2026-12-21)

Why: Ethan didn't like the solid grey bar behind the list's title (road type, count, Sort and Filters) on the glass sheet. It is now clear like the rest of the list, with a light blur so rows that scroll under it stay soft. The Tests workflow then failed on one more file: supabase/schema.sql, the snapshot of the database layout, didn't have plan 45's migration. It was replaced with the snapshot the workflow generated from the migrations (fetched with gh run download, since this computer has no Docker running); every difference is from that migration.

### 53. License plate camera layer (2026-12-21)

Why: Ethan asked for DeFlock's camera map as a layer. DeFlock has no public API and asks automated clients not to use its site, but its cameras are OpenStreetMap data (ODbL), so the layer comes from OpenStreetMap directly.

- Data: a weekly job in the sunday-line-data repo (.github/workflows/cameras.yml, Mondays) streams Geofabrik's US extract through osmium, keeps nodes tagged surveillance:type=ALPR, and writes cameras.json with pipeline/cameras.py: [lon, lat, direction...] per camera, nothing else. It refuses a file with under 10,000 cameras, so a bad week keeps the old one, and commits only when something changed. It needs no secrets. scripts/publish_cells.py now keeps cameras.json and .github from GitHub when it replaces the road squares. Overpass was tried first: its public server refused the US query (it asks automated users to run their own).
- Map: a "License plate cameras" chip in Map look under "Also on the map", off by default and kept on the device (sl-cameras). The file (about 1.5 MB, smaller gzipped) loads only when it's turned on. Cameras show as cyan dots from zoom 8, with a wedge for each way the camera faces from zoom 12.
- Link and credits: "See this area on DeFlock" opens maps.deflock.org on the area in view. Map look, the map's credit and About name DeFlock and OpenStreetMap; About's privacy list says the file is one for the whole country, so loading it says nothing about where you are.

### 54. A faster first load on phones (2026-12-21)

Why: Ethan asked what could speed the app up. Measured on the live site with Lighthouse's phone settings: words and road cards show at about 1.5 s on the home page and on a road page; the score (46 and 42) is pulled down by the map engine (MapLibre, 1.1 MB plus a 0.5 MB helper file) working for 2 to 3 s while it starts, and by Lighthouse timing its "largest paint" on the map credit text (home) and a late repaint of the road title. The app's own code is small; the weight is MapLibre, React, the Supabase library, the 1 MB road list (top.json) and hill shading.

- **54.1 Hill shading from state zoom.** At the opening whole-country view the shading was barely visible but loaded 8 elevation pictures of about 96 KB each (770 KB, more than all the app's code), and loaded them a second time about a second later (cause not found; the second time came from the browser's cache). The hillshade layer now starts at zoom 5 and fades in to full strength at 6, so the opening view loads none. Ethan's pick.
- **54.2 The map's helper file starts with the page.** app/(map)/layout.tsx preloads /maplibre/maplibre-gl-worker.mjs?v=<version> (the address MapView gives MapLibre), so it downloads alongside the page instead of after MapLibre's own code has loaded and run (Lighthouse: requested at 0.8 s, after the 1.1 MB file). next.config.ts lets browsers keep that versioned address for a year; the address without ?v (the spots editor's small map) is unchanged.
- **54.3 One visit-counter call instead of four.** The first page of a visit sent four count_view calls, each with its own CORS check: eight requests while the map loaded. count_visit (migration 20270106000000) takes up to four names and counts each through count_view, so the allowed names and the admin rule stay in one place. Until the migration is applied, the live database answers PGRST202 and ViewCounter falls back to one call per name.
- **Looked at and left:** loading the Supabase library later. Lighthouse puts its startup cost under 50 ms on a slowed phone, and 64 files call getSupabase() directly, so it isn't worth the risk.
- **For the January rebuild:** shrink top.json (1.05 MB, 266 KB compressed, 1,767 roads): drop the old scenic_v1 and overall_v1 scores and anything the app can work out from the line (bbox, start, end) if the app doesn't need them as stored, alongside 19.7's removal of the modeled speed fields.

### 55. A tap on empty map puts out the lit card (2026-12-21)

Ethan's ask: on a phone there was no way out of a lit card. First misread as a bug report (the first push made taps keep the light); what he wanted is the opposite. Now a tap on empty map (MapShell tapMap) puts out the lit card, and the map moving afterwards doesn't light one again; swiping the cards does.

Found on the way: with a card lit, a tap could take the light off only by accident. A finger's tap also sends the page a pretend mouse move, and the map's hover (made for a mouse) acted on it: after a tap on a road the map took the "mouse" to be still on that road, so the next tap anywhere counted as leaving it and cleared the lit card; a tap that touched a road also moved the light to that road's card. MapView now notes the kind of pointer (pointerdown and pointermove) and hover follows only a mouse. A tapped road still opens; a desktop mouse still lights the road under it.

### 56. Desktop glass like the phone (2026-12-21)

Ethan's ask: make desktop look like the phone, with the list, the profile menu, and the pages (groups, messages, profiles) see-through like the phone's glass. On screens 900px and wider the map now runs under the list and the top bar. The list floats over the map's left side as a rounded panel in the phone sheet's glass (60% tint, 24px blur), and every page that opens there (roads, groups, messages, profiles, About, Settings) shares it. The top bar is the same glass. The sticky list header and road title bar go clear and blur what scrolls under them, as on the phone. The profile menu was glass already; with the top bar clear it now sits over the map like the phone's.

The map's center and fitted views sit beside the list and below the top bar: MapView gets leftInset (420, or 520 for the wide panel) and topInset (52) as map padding, the first view fits the region into that space, and a change in the panel's width holds the picture still. "Roads in view" counts only the part beside the list. The map credit is centered under the visible map and the zoom buttons sit below the top bar. Phones (the sheet) and phones on their side (under 900px) are unchanged. Less transparency or no blur gives the solid colors, as on the phone.

- **56.1 Scroll bar and list header (2026-12-21).** Ethan: the desktop scroll bar looked odd, and the list header that stays put was too clear to read with rows scrolling under it. The header's blur doesn't take inside the glass panel (a blur nested in a blur), so it gets a heavier tint instead (--glass-bar: 90% dark, 92% light). The scroll bar is now a slim rounded thumb with no track, kept clear of the panel's round corners (thin, on Firefox).
- **56.2 No Sunday's line button by the desktop search (2026-12-21).** Ethan: on desktop it repeats the Sunday's line card at the top of the list. At 900px and wider the button is hidden and the search is 360px wide (was 236px beside it). Phones keep the button.

### 57. New York gets its state page (2026-12-21)

/best-driving-roads/new-york was a 404 and New York was missing from the all-states list, though its roads were on the map. Cause: each state is built on its own, and a road gets its state from the state's outline in the OpenStreetMap extract. New York's outline was built from a broken border: the run said it had the outline, but it held none of New York's 7,895 roads, so every one came out with no state, and the state pages leave out roads with no state (they are taken to be over the border). It has been this way since the first state pages: every New York export kept since 2026-11-24 has no state on any road. States whose outline could not be built at all were fine, since a run with no outline names the state for every road.

- **Now, no rebuild.** states.json is made again from the published road squares (`python -m pipeline state-tops`): a road with no state takes its run's state when that run gave none of its roads a state (the run is read back from cells/names-NY.json). Only New York changed: 4,831 driver's roads, top 25 all upstate. Data date stays 2026-12-17. The road squares themselves still say no state for New York roads; the next rebuild fixes that.
- **Next rebuild (first weekend of January 2027).** In a one-state run, an outline that holds under half of the state's own towns is not used, so the run names the state for every road, as it does for the 23 states with no outline. This also matters for scores, not just the page: with no state, New York's roads got no state-typical posted limits on numbered routes (empty in the run log), so guessed limits there missed the state-specific inputs. Expect New York scores to move a little in that rebuild.
- Tests: pipeline/tests/test_state_tops.py (a run that placed no road takes its state; a run whose outline worked keeps its over-the-border roads out; runs read back from the search files) and pipeline/tests/test_build.py (a broken outline is not used).

### 58. A long road name no longer squeezes the score on share previews (2026-12-21)

Ethan noticed the road share preview (the picture a link shows in messages and on Reddit) lost its score when the name was long: "Calderwood Highway (US 129)" pushed the score square down to a thin bar. In lib/ogImage.tsx the score square no longer shrinks, and the name sits in a column that can wrap: names over 20 characters are 50px and wrap onto two lines, over 40 are 42px. The state card's small score squares got the same guard. Checked on Russ Norris Road (short), Calderwood Highway (US 129) and Great Smoky Mountains Expressway (US 74).

### 59. The search clear button: a plain centered X (2026-12-21)

Ethan: on a phone the X after a search sat high in its circle, and the circle sat high in the search bar. It was pinned 4px from the top, which fit the 40px desktop field but not the 44px phone one. Now it is a plain X with no circle, centered on the field's height (top 50%), with a 40px tap area. Same on desktop. Checked: bar, button and X all on the same middle line on a phone and on desktop.

### 60. Searching the same place again works (2026-12-21)

Ethan: after a search, tapping the bar and searching again did nothing. The town in the bar was only the placeholder (in full-strength text), so the field was empty and Search had nothing to look up. Now tapping the bar puts the town in as selected text: Search finds it again (and the map flies back), and typing replaces it. Leaving the bar without searching puts it back as the placeholder with its X. Tapping a result keeps focus on the field (pointerdown is prevented), so the reset on leaving never loses a tap.

### 61. A searched place arrives with all its roads (2026-12-21)

Ethan: searching Banner Elk from the zoomed-out phone map, the map flew in showing only one or two roads (the country view's top roads per square), then the rest popped in. The map only reports its view when a flight ends, so the new place's squares only started loading then. Now useRoadData gets the focus request too and starts loading the destination's squares (up to 6 nearest, with a margin for the view being wider and taller than the place) the moment the search is picked, during the flight. They go into the loaded set and are kept from trimming; the country view doesn't draw them, so nothing changes until the map arrives, and then every road is there at once (and fades in with the view switch from plan 41). Checked in the preview: the four Banner Elk squares were requested about 50ms after picking it; on arrival the list had all 9 roads in view with no new downloads. On a slow connection a square can still arrive after the flight.

### 62. Pill shadow and desktop list header (2026-12-21)

- Phone website: the Sunday's line pill's shadow had a hard edge on its left and bottom. The chips scroll sideways in a row that clips, and it left 2px and 8px of room for a shadow that spread about 22px and 30px. The row now has 10px and 12px of room (reaching a little over the search, so it passes taps through) and the chips in it get a tighter shadow (0 3px 8px) that fits.
- Desktop: the list's header (road type, Sort, Filters, count) looked like a dark gray band, worst over water. The panel's frost was on the panel itself, which cut its children off from the map: the header's blur saw only the panel's tint. The frost moved to a layer behind the panel's contents (::before), so the header blurs the map and the rows scrolling under it, like the phone sheet. Its tint went from 90% to 25% (light theme 92% to 30%), just enough to keep blurred score badges from showing through. Checked in headless Chrome over the ocean at Santa Cruz, scrolled and not, and the pill's corner before and after.

### 63. Top roads in the desktop top bar (2026-12-21)

Ethan couldn't find the top roads pages on desktop: the only link was inside About. The top bar now has "Top roads" (to /best-driving-roads) after Roads, at 900px and wider, where there's room even signed in. Narrower screens still reach it from About. Checked at 1280 and 900: it shows, and clicking it opens the states page.

### 64. Alaska (2026-12-21)

Ethan asked why Alaska was missing (it had been left out since 11.22) and OK'd building it so the posts can say all 50 states.

- Box: Alaska's extract reaches across the date line; land cover for all of it would need about 64 GB. Its box is pinned (FIXED_BBOX, like Hawaii's) to the connected road system: Homer and the Kenai, Anchorage and the Mat-Su, Valdez and Cordova's road, Fairbanks, the Dalton to Deadhorse, and east to the Yukon border at exactly 141 W (-152, 59.5, -141, 70.35). Juneau, Ketchikan, Sitka, Kodiak and Nome are off that system and left out for now. USGS 1 arc-second elevation covers every tile in the box.
- Border: a way that crosses the box edge is read whole, so pieces of the Alaska Highway on the Yukon side were scored and labeled Alaska (its state outline is too broken to use, so every road falls back to the state). A road piece whose middle is outside the region's box is now skipped. Other states are unaffected: their boxes come from the extract header and hold all their data.
- Memory: the land-cover grids for the box are about 7.7 GB, more than was free. SUNDAY_LINE_LANDCOVER_ON_DISK=1 keeps them in files in the data folder's tmp/ (numpy memmap): the same numbers (tested), read through the disk cache. Alaska took about 7 minutes with it.
- Military bases: two of Alaska's first top five were on Joint Base Elmendorf-Richardson, closed to the public. Areas tagged landuse=military are now a venue kind, and a road at least half inside one is left off the driver's list unless it's numbered or state-maintained (the Glenn Highway past the base is open). The OpenStreetMap read cache went to version 4, so every state reads its map again next build; other states pick the rule up at the January rebuild.
- Search: Alaska's towns on the road system are in places.json (150 of them; towns outside the box are left out so search never flies to a map with no roads), and Alaska is in the states list.
- Rebuilds: Alaska is in run_states.py's order (between Oregon and Wyoming).
- Merge: only Alaska's squares and blocks were added; no other state's square changed, nothing left the top list or the name lookup, and the other 50 entries in states.json are the same.

### 65. Drift egg, score taps, hover room (2026-12-21)

- The drive egg (plan 28) drifts: the car's nose swings into each corner by how much the road turns over 40 m either side (lib/eggs driftAngle: under 10 degrees nothing, a hairpin tops out at 40), eased in and out over about 0.15 s, with a puff of tire smoke behind it while it slides. Reduced motion still skips the drive.
- Tapping the road page's score seven times starts it too (desktop has the score right by the name); taps on either count together.
- Desktop map hover: a road lights within 8px of its line, not just on it, and where two roads' room overlaps the closer one wins (lib/hoverPick), so the room never reaches over a neighbor. The lit road keeps the light out to 11px unless another road is 3px closer, so it doesn't flicker. A mouse click opens the lit road, so it never picks a neighbor. Checked in headless Chrome: lit at 0 and 6px, not at 9 or 14, kept at 10 after lighting, click at 6px opened it.
- The road under the mouse on the map lights its row in the desktop list (same look as hovering the row). The list never scrolls to it, so only a row already in view shows it. Checked: hovering Russ Norris Road near Banner Elk lit its row; moving off cleared it.

### 66. Phone list header like desktop (2026-12-21)

Ethan: the phone list's header (Driver's roads, count, Sort, Filters) was a flat dark band, like desktop's before plan 62, worst over water. Same cause: the sheet's blur was on the sheet itself, which cut the header's own blur off from the map. The frost moved to a layer behind the sheet's contents (::before) for the half, peek and full sheets, and the header got the same light tint as desktop (--glass-bar). Checked in headless Chrome at iPhone size over Monterey Bay: the header now shows the water's blue through the glass like the rest of the sheet; a road page on the sheet looks the same as before.

### 67. Faster road squares and less memory on phones (2026-12-21, live)

Why: Ethan asked to fix map speed on phones: load time, loading the road squares, memory. Measured on a local production build at phone size, with a 10 Mbps connection and a 4x slowed processor.

| | Ohio and Pennsylvania, zoom 6 (37 squares) | Smokies, zoom 7 (15 squares) |
|---|---|---|
| All roads drawn | 14.2 s, now 4.2 s | 7.9 s, now 3.3 s |
| Downloaded | 12.9 MB, now 3.3 MB | 6.5 MB, now 2.0 MB |
| Memory, with the page's own 12 MB | 119 MB, now 62 MB | 68 MB, now 41 MB |
| Longest freeze | 0.65 s, now 0.2 s | 0.59 s, now 0.29 s |

- **67.1 Small squares for the map.** The full squares carry every detail of every road (sections, height profile, scenery, map IDs), and half their roads are never in the usual lists. `map/<square>.json` has the short fields and the whole line; `map/<square>-other.json` has the left-out roads, loaded only for Scenic, Gravel and All, or while adding or changing a road spot. `python -m pipeline tiles` writes them, `python -m pipeline map-squares` makes them from the full squares, and publish_cells.py publishes both (145 MB more in the data repo, about 610 MB in all; GitHub Pages holds 1 GB). The release check compares them with the full ones.
- **67.2 A tapped road opens at once.** The map already has its name, place, length and scores. The facts below the scores come with the full square ("Loading the rest..."), with Try again if they don't.
- **67.3 Nearest squares first, six at a time.** All of them used to download together, so none finished until near the end. Squares the map has moved past are dropped from the line.
- **67.4 Only changed roads go to the map.** Handing MapLibre every road each time a square arrived was the freeze (2.7 of 3.3 s of blocked time). lib/roadFeatures.ts sends what came and went (updateData). Squares that arrive close together are drawn together.
- **Fallback:** a small square that doesn't load is tried as the full one, which covers a road kept offline and data published before this. **Publish the data first, then the app:** the other way round works, but every square is asked for twice.
- **Looked at and left:** the first load. Words show at about 0.8 s and roads at about 2.7 s; most of it is MapLibre starting. Asking for its code earlier saved 0.1 s, so it isn't in. top.json without the old scores (January) saves 11 KB of 277.
- NEXT_PUBLIC_MAP_DEBUG=1 at build time gives a production build the map's test handles (never set on Vercel).
- Not tested: a real iPhone, and adding a road spot while signed in.

### 68. Desktop speed (2026-12-21, live)

Why: Ethan asked what could speed desktop up too, after plan 67 (which desktop gets as well). Measured on a local production build at 1920 by 1000 with a processor slowed to half and a 50 Mbps connection.

- **Already smooth, left alone:** hovering roads, dragging and wheel zooming take about 7 ms a frame (95th percentile), with 6,600 roads drawn. A dense view (12 squares around the Smokies) downloads 1.6 MB in about 0.65 s.
- **68.1 Details ready at the click.** Resting the mouse on a road for 150 ms, on the map or in the list, starts loading its full square. After half a second's rest, the facts below the scores show about 35 ms after the click for most roads (170 to 380 ms before); in the largest squares they can still take 0.1 to 0.35 s. Only with a side panel, not the phone sheet, so phones don't download squares nobody opened.
- **Looked at and left:** the first load. Words show at about 0.7 s and roads at about 1.6 s. Most of the gap is MapLibre setting up the graphics card and compiling its drawing programs. Asking for its code earlier made no difference (1.63 s against 1.61 s).
- Not tested: a slow graphics card. The glass panels blur the map behind them on every frame, which is the first thing to look at if someone reports a slow desktop.

### 69. A second look at speed (2026-12-22, live)

Why: Ethan asked for a review of the code for anything else worth speeding up, without overdoing it. Measured on a phone-size screen with a processor slowed to a quarter.

- **69.1 No freeze when panning back.** Roads in squares just past the edge of the view came off the map and were sent to it again when the view came back. Loaded squares next to the ones in view now stay on the map. Around Ohio with 9,200 roads, four short pans had two freezes of about 160 ms; now none.
- **69.2 This Sunday's line from the small squares.** The page downloaded the area's full square (0.3 to 0.6 MB, up to nine squares where roads are few) to pick the line. The map's small squares hold every driver's road, and the map often has them already. The line shows in about 1.7 to 1.9 s instead of 2.4 to 3.0 s. Every seventh area in the country was compared: the same line both ways.
- **Looked at and left:** saved road spots still load the full square (scoring part of a road needs it), but there are three of them; the list redrawing under a closed sheet (part of about 40 ms a pan); font files (six, 95 KB); opening a searched road (waits for its square, usually well under half a second).

### 70. The drive egg drifts properly (2026-12-22)

Why: Ethan asked for the 7-tap drive to go faster and drift more; the drift looked funny. The slides followed the real road 40 m at a time, but on the map the car is drawn 100 to 500 m long, so it jittered over bends too small to see. It also spun around its middle, with one patch of smoke stuck to it.

- **The whole drive is worked out first** (lib/driftCar.ts), in screen pixels at the zoom shown. The tail swings out before a corner you can see, holds, and swings back a little past straight. The front stays near the road and the tail goes wide. Up to about 70 degrees (was 40).
- **Faster:** 2.2 to 4.5 seconds of driving by the road's length on screen (was 4 to 9), slower into corners and quick on the straights, then a sideways handbrake stop at the end, so a straight road gets a slide too.
- **Tire marks, and smoke that stays where the tires slid,** spreading and fading. Front wheels that steer against the slide. Everything fades out at the end instead of vanishing.
- **The message at the end shows on phones.** It was behind the half-open sheet.
- 60 frames a second in headless Chrome, phone and desktop size. Reduced motion still skips the drive. Not tested on a real iPhone.

### 71. The map styles, redrawn (2026-12-22)

Why: Ethan isn't a fan of Evergreen and asked for a replacement, updates to the others, and a deep dive. All ten were drawn side by side over Lake Tahoe, the Smokies, Knoxville, Moab and Big Sur with our roads on top. What that showed: Night, Relief and Evergreen were nearly the same black map; Golden Hour was brown with orange roads sinking into it; Soft Neon was flat and dim; Road Atlas and Trail Map looked like twins; and the grey-brown outline on light maps dirtied every road color.

- **First Snow replaces Evergreen:** white hills in blue shadow, ice blue water. A light style, the only cool one, and the score colors stand out on it more than on any other. Lagoon (teal), Red Rock (rust) and Overcast (mid grey) were tried for the spot: roads sank into the last two, and Lagoon sat too close to Evergreen. A device that had Evergreen shows Dusk, not a light app it didn't ask for.
- **Night** is true black with no hills. **Relief** is the land in grey clay. **Golden Hour** has blue valleys and sun on the ridges. **Moonlight** has the moon on the water. **Soft Neon** has violet hills, electric water, brighter low scores and a stronger glow. **Road Atlas** is flat white paper with yellow towns, as printed. **Trail Map** has sage hills and deeper forest. **Dusk** is unchanged; **Daylight** only got slightly darker water names.
- **Light maps:** each road is outlined in its own color, darker, and an open road is ringed in near-black (white vanished on paper and snow).
- **The app matches every style now.** Before, all dark styles but Dusk shared one near-black set. Each has its own panel, bar, line and glass colors, and the map loads on its own ground color instead of Dusk's.
- lib/__tests__/mapThemes.test.ts checks every style: app text at 4.5:1 or better on every panel, map names readable, the early script's lists in step, a picture for the picker.

### 72. Saved roads into groups (2026-12-22)

Why: Ethan wanted to put a road he'd saved in a group, and couldn't find how. He also asked whether saving a road was for making a route. It isn't: Save keeps a road in Your spots (on the account, on every device); the day route is a plan for one day, kept on that device. Nothing in the app said so.

- **Group, Add a spot, "From your saved":** your saved roads and places, on the page's map while you pick. Tap one in the list or on the map and it turns the group's color; add several at once. Ones that can't go in say why (already there, waiting, another member added that road, in a private group). Members suggest up to 10 at a time, since each one notifies the managers. "Something new" is the old form. With nothing saved it opens on that.
- **No copies:** the group links to the spot you saved. Picking a road on the map in "Something new" that you've already saved uses that one too, unless you renamed it or wrote notes.
- **Meets:** a meet's route takes roads straight from the group's spots or your saved ones. Before, only a day route built on that same device worked. Same tables and functions; no migration.
- **Save menu:** "Save to" (Your spots, your groups) and "Plan a drive" (Day route), so the two don't get mixed up.
- **Bugs found on the way:** on desktop the Save menu ran off the panel's left edge, hiding the group names. On phones every confirmation ("Added to...", "Saved") was hidden by a rule left from the first homepage (errors did show).
- lib/spotPicks.ts holds the rules, with tests.

### 73. Clyde Fant, cameras up front, and a review link (2026-12-22)

Why: Ethan submitted Clyde Fant Memorial Parkway and couldn't rate it, its speed limit was wrong, and it wasn't on the driver's list. He also finds people love the license plate cameras once he shows them, but they were hidden in Map look.

- **Roads on the public map can be rated.** Ratings hung on a scored road's ID. A traced road that doesn't follow one scored road most of the way (Clyde Fant is 5.1 mi, the scored part 2.4) had no rating box, for anyone. It's now rated under the first 12 characters of its spot ID, in the same tables, so no migration (lib/spotRatings.ts). Only roads on the public map or waiting for review: reviews are public, and a private road's would leak something about it. The admin's own rating box is there too.
- **Limits checked by a person who drives the road** (pipeline/checked_limits.toml): raises posted limits on one named road inside one box, never lowers any. First entry: Clyde Fant, at least 35 where OpenStreetMap and the 2018 sign survey say 25. Used by the build and by on-request scores. A fresh on-request score of his whole traced road is 46 (it shows 40, from an older version). The scored 2.4 mi stays off the driver's list even so: its pavement was measured rough.
- **The 30 mph rule** asks 60% of the length, not 80%, of roads with Overall 45 or more: one slow end shouldn't hide a good road. About 1,180 more roads (14 in Louisiana). Takes effect at the January rebuild.
- **A camera button on the map,** above "center on me". Still off until tapped, and remembered. Tapped too far out to draw them, it says to zoom in.
- **Camera count on road pages:** cameras within 30 m of the road's line, with "Show on the map". The weekly job also writes cams/<square>.json and cams/index.json (740 squares, 36 KB at most zipped), so a road page doesn't load the whole 1.2 MB. Until those are published the count just doesn't show.
- **"Review submitted spots"** in the admin's menu, with how many are waiting; also on Edit profile and Settings.
- Not tested: a real sign-in, a real iPhone.

### 74. Site stats refresh themselves (2026-12-22)

Why: Ethan asked for the stats to refresh every minute. The open page reloads its numbers each minute while it's on screen, and when he comes back to it. It pauses in a hidden tab. If a reload fails, the last numbers stay, and the "last at" time shows how old they are. The Refresh button stays for right now.

### 75. Unmeasured pavement counts as so-so (2026-12-22, for the January rebuild)

Why: on r/Knoxville a local said Mount Sterling Road, #1 in Tennessee, is in bad shape. Nobody has measured its pavement, and none of the national top 100 had measured pavement either: since 14.2 an unmeasured road's pavement was left out, so a measured road could only lose by being measured. Ethan picked this version from a test of four (2026-12-22).

- **The rule:** pavement nobody measured counts as 55 in Overall, only where that lowers it (`unmeasured_pavement` in scoring.toml, version 5.1). Measured driver's roads are mostly 65 to 85. Scores of 55 and under don't change, so quiet city and town streets keep what 14.2 gave them, and no road leaves the driver's list for it.
- **On the December exports, through the real merge rules:** the biggest drop is 6 points. Measured roads in the national top 100: 0 to 22. Mount Sterling Road 92 to 86, Cherohala Skyway 91 to 85, the Tail of the Dragon 82 to 78.
- **It doesn't move Mount Sterling off #1.** Nearly every top Tennessee road is unmeasured, so they drop together. A person's "rough" check does (Pavement 15, Overall about 80, off the driver's list).
- **Guessed speed limits** were checked too (62 of the national top 100 have one). On very twisty state roads the guesses run lower than posted limits, not higher, so nothing changed there.
- The app reads the rule from the data (index.json), so it's right with the December data and the January data. The merge step applies it to exports from before 5.1.
- **On the branch january-scoring until the rebuild:** roads scored on request (hourly, from main) should follow the same rule as the map. Merge it right before the January rebuild, and publish the app and the data together.

### 76. Roads from a mile, a better gravel check, and roads past race tracks (2026-12-22, for the January rebuild)
Three things the r/Knoxville post turned up. They change the data, so they wait on the `january-scoring` branch with plan 75.

- **Roads from 1 mile.** The shortest road was 3 km (1.9 miles). A road from 1 mile up now counts if it makes the driver's list; other lists still start at 3 km. Short roads never appear in the state pages, the zoomed-out map or the home page's top roads, and the app's list puts them after the longer ones under a "Shorter roads" heading (not when sorting by distance or length). Without that, they would take about half of a state's top 100. Tennessee goes from 9,739 roads to 15,050, and its file grows about 38%.
- **The gravel check uses road facts too.** It learned from aerial photos alone; it now also looks at the road's class, who keeps it, traffic, homes, its name and the land. Tested on known roads in map squares it hadn't seen, its gravel calls are right 86% to 100% of the time in every state, and it catches more of them. A state uses the lowest cut (from 0.7) where it's right at least 85% of the time. North Carolina, skipped before, is now covered (86%). The rebuild fetches photos for new roads and scores them again by itself.
- **Public roads past a race track are back.** A road within 400 m of an off-road or motor venue was left off the driver's list unless the state kept it. That hid 568 roads for nothing else, 525 of them kept by a county, city or town, such as Sevierville Pike by Knoxville and Del Puerto Canyon Road in California. Any public road is now kept. Roads with no known keeper, and roads inside such a park, still wait.

### 77. Road links open faster (2026-12-22)
A road opened from a link showed its details at once, but the map stayed blank: about 3 seconds on a slow phone, and far longer when the street-map provider was slow.

- The map waited up to 4 seconds for OpenFreeMap to answer before it even started. It starts right away now; if a blocker turns out to block those tiles, they're sent through this site then (`watchStreets`).
- The map's code starts downloading with the page, not after the page has started up, and the connections to the map's servers are opened early.
- A link's map starts on the road, not on the whole country, and the national top roads load only once the map zooms out.
- With OpenFreeMap made 3 seconds slow, the map was still blank after 8.5 seconds before; now the road is drawn in 2.6 (a phone slowed 4 times, on a slow connection).

### 78. The road list as cards (2026-12-22)
Ethan picked cards over plain rows and score headings. Each road in the map's list has its own card: the score and name, then length, limit and distance on one line, then Twisty, Speed and Pavement in columns ("–" when nobody measured the pavement). The rank number, the "Candidate" tag on every row, and "from <place>" are gone; a status other than Candidate still shows.

### 79. A road's page in groups (2026-12-22)
The facts under the scores were one long run of small headings. They're cards now, matching the list: The road (limit, surface, pavement, traffic, stops), Elevation and scenery, License plate cameras, Photos, Been on it, Get directions. The scores have no card or title, so all six still show at half height, exactly where they were (810 of 812 px on the smallest iPhone checked). The cards reach almost to the edges, so the words lose only 4 px a side.

### 165. States' own pavement surveys (2026-12-26, for the January rebuild)
Ethan asked whether the unmeasured pavement could be solved by the January rebuild, then said to build in what worked. Federal data measured the pavement on 9% of the live map's 103,139 driver's roads. Seven states' own surveys bring that to 18.6% (9,891 more roads); Virginia's would add 2,877 more.

- **How it works** (`pipeline/surveys.py`): a survey only fills in roads federal data didn't measure, and only when it rated at least half of the road. A person's check and members' ratings still come first. `python -m pipeline.surveys fetch` downloads them; a state's build fetches a missing one, and stops if a survey is turned on but not there.
- **The scale:** a state's own "poor" line lands on our 55, its "good" line on 80. So a road leaves the driver's list as rough only when its own state rates it poor, and the wording is the state's: "state highway, rated good by the state in 2026". States that publish roughness use the federal curve.
- **South Carolina is the exception.** It calls half its roads poor, meaning they need rebuilding, and its survey is from 2022. Its line is 2.2 out of 5, where our federal score reaches 55 on roads measured both ways; the page shows its number, not a word; and 9,181 stretches on its paving lists since 2022 are left out.

| State | Measured now | With its survey | Leaving as rough |
|---|---|---|---|
| North Carolina | 2% | 94% | 149 |
| South Carolina | 2% | 68% | 667 (25% of its list) |
| Missouri | 17% | 29% | 64 |
| Ohio | 2% | 26% | 45 |
| Washington | 6% | 14% | 3 |
| Tennessee | 1% | 12% | 52, Mount Sterling Road among them |
| Kentucky | 11% | 12% | 7 |

- **Tennessee built twice, without and with the surveys** (trial folders, not the live export): the same roads, and only the 953 the survey rated changed. The driver's list goes from 12,436 to 12,365: 79 leave as rough, 8 join because smooth pavement lifts their score. Mount Sterling Road (SR 32) leaves. The Cherohala Skyway measures smooth and goes from 84 to 89.
- **Virginia is written but off.** Its terms say the files are for the state's official business, so VDOT has to say yes first. Then add it to `[pavement_surveys]` in scoring.toml.
- **What didn't work for the other states:** OpenStreetMap's smoothness tags (at most 3% of roads); guessing from a road's traffic, class and place (poor roads told from the rest barely better than chance, AUC 0.51 to 0.64); Kentucky's older tables (2017); the free government aerial photos (1,322 North Carolina roads, barely better than chance, AUC 0.57: of the 5% it called worst, 39% were poor, against 33% of all the roads tested).
- **The 2025 federal edition** adds a lot in Indiana (6,540 to 18,120 measured miles), Washington, Virginia and Utah, and has less than 2024 in South Dakota and Tennessee. Both are used together since plan 166.
- Roads scored on request don't use the surveys yet.

### 166. The 2025 federal pavement measurements (2026-12-26, for the January rebuild)
States measure different roads each year, so the 2025 edition (published November 2026, public domain) adds roads 2024 missed. Ethan said to add it.

- Each stretch of road uses its newest measurement, and 2024's where 2025 has none. Owner, traffic, limits and surface still come from 2024. A measured line has to run the same way as the road, so a crossing isn't matched (`same_way`, shared with the state surveys).
- Order: a person's check, members, federal measurements (2025, then 2024), the state's survey, then not measured.
- **Indiana:** 8% of its driver's roads measured before, 20% now (255 to 674 of 3,352). 260 measure rough with the 2025 data.
- **Tennessee, built with and without it:** 183 of 19,661 roads changed and the driver's list goes from 12,365 to 12,353. It picks up repaving: Winchester Highway (US 64) went from 21% cracked to none, so it's back on the list.
- **Before the rebuild:** each state's build downloads it (4 minutes for Tennessee, 19 for Indiana before the pages were made bigger). The server is slow and sometimes answers 503, which is retried.
- Roads scored on request still use 2024 only.

### 172. Speed limits from the states' own data (2026-12-28, for the January rebuild)
Ethan: find another way to get more speed limits. 73% of driver's roads had an estimated limit and another 6% a partly estimated one. What every state publishes, and what can't be used, is in the plan 172 notes on main. Ethan said to add the eight that hold up.

- **How it works:** they fill in only stretches with no limit in OpenStreetMap, from members, or in federal data. `pipeline/limits.py` reads limits given by stretch of road (NC, OH, PA, TN, ME), and `pipeline/signs.py` reads signs (SC, WV, MO, besides Louisiana). Those three don't name the sign's road, so a sign belongs to the road it stands closest to. A state's build fetches what's missing, and stops if a state is turned on but its file isn't there.
- **A legal limit is never called posted.** North Carolina's file has the ordinances and, everywhere else, the legal 55 (35 in towns), without saying which. So its 55s, its 35s in built-up places, Pennsylvania's 55s, and what Maine marks "Default" show as "state default".
- **Filler left out:** Ohio's road inventory says 45 for nearly every township road and matches Ohio's own signed zones there 47% of the time, so only the approved zones are used (fewer roads than first hoped). Pennsylvania's local roads all say 25. Tennessee's few 10s and 15s couldn't be confirmed.

Checked on the last national build. "Agrees" is within 5 mph of limits people mapped in OpenStreetMap, which owe nothing to the state files:

| State | Driver's roads | Newly posted | Newly legal limit | Partly filled | Agrees |
|---|---|---|---|---|---|
| North Carolina | 9,005 | 886 | 3,737 | 470 | 83% (2,125 roads) |
| Tennessee | 11,319 | 2,406 | 0 | 1,043 | 91% (205) |
| South Carolina | 4,615 | 1,381 | 0 | 285 | 94% (174) |
| Pennsylvania | 8,311 | 807 | 402 | 255 | 92% (725) |
| Missouri | 10,079 | 592 | 0 | 505 | 93% (195) |
| Ohio | 7,485 | 452 | 0 | 432 | 91% (132) |
| West Virginia | 3,543 | 323 | 0 | 172 | 95% (61) |
| Maine | 2,376 | 230 | 59 | 43 | 88% (48) |

- **Together:** 11,275 roads get a limit for their whole length and 3,205 for part of it. Roads still estimated or partly estimated go from 79% to about 68%.
- **Tennessee built with and without them:** the same 19,661 roads. Driver's roads with a posted limit go from 491 to 3,359. The list goes from 12,353 to 12,463: 735 leave, all because the limit is under 30 or 35 mph, and 845 join. The Cherohala Skyway is posted 40 in Tennessee, not the 55 we guessed, so it goes from 89 to 79.
- **North Carolina's guesses were about 15 mph low.** Where the state says 55, OpenStreetMap agrees on 87% of roads. Expect many Speed scores there to go up.
- The three sign states were checked against the last build's roads, not built in full: their map extracts come down with the rebuild.
- Roads scored on request don't use these yet. Virginia's file (94%) waits for VDOT's permission.

**Federal fatal crash records, tested 2026-12-28, not used for single roads.** NHTSA's FARS files (public domain) give the posted limit where each crash happened. Three years (2022 to 2024): 113,488 crashes, 71,253 of them away from a junction with one clear limit.

- **Too thin:** they touch 3.1% of the driver's roads that have no posted limit, and cover 1.2% end to end (each counted for 3 km either way). In Mississippi, Alabama, Georgia, Wisconsin and Texas: 1,243 of 46,508 roads. Where OpenStreetMap has a limit they agree within 5 mph on 88%.
- **Good for checking our guesses, though.** Fatal crashes lean toward faster roads, so a guess that comes out too high even against them really is too high. That is Texas state roads (10 mph too high on 205 matches), Connecticut's (15, on 42) and New Mexico's (8, on 24). Tennessee's and Pennsylvania's were too, and their own data now fixes much of that.
- **Texas matters most:** 1,120 driver's roads the state keeps are guessed at 65 or more. The crash records there mostly say 55 or 60, and so do the limits OpenStreetMap has on Texas driver's roads of the same class (185 of 306 at 55 or 60, 55 at 70 or 75). The guess comes from every numbered route in the state, long straight ones included. Not changed yet.
- In the other gap states the guesses are about right: Alabama, Georgia and Wisconsin have a median miss of 0. Mississippi's county roads may be about 5 low.

### 173. Lower guesses on state roads in three states (2026-12-28, for the January rebuild)
The crash records in plan 172 showed our guesses there run high. Ethan: "Lower them."

- `[state_road_guesses]` in `scoring.toml` caps the guess on roads the state keeps, by road class: Texas 55 (primary and secondary, were 75 and 70), Connecticut 40 (was 55), New Mexico 50 on primary and 45 on secondary (were 55). It only ever lowers a guess, never touches a posted limit, and the road still says "estimated".
- **Where the numbers come from:** the middle of the posted limits on driver's roads there, from OpenStreetMap, federal data and the crash records together: Texas 143 primary and 488 secondary matches, Connecticut 149, New Mexico 53 and 49. The New Mexico numbers are the weakest.

What changes, re-scoring the last national build with the pipeline's own driving model (it reproduces that build's Speed scores). Roads with more than one limit aren't in these counts:

| State | Driver's roads with a lower guess | Speed, average | Overall, average |
|---|---|---|---|
| Texas | 1,032 | 100 -> 100 | no change |
| Connecticut | 96 | 100 -> 56 | 9 lower (worst 12) |
| New Mexico | 131 | 100 -> 81 | 3 lower (worst 7) |

- **Texas barely moves** because Speed compares the limit with the pace the curves allow, and 55 already covers that on nearly all of these roads. What changes is the limit shown and the time the drive takes.
- **East Texas built in full both ways** (5,045 roads, with the statewide numbers the old guess used): 208 roads get a lower limit, none higher, and their middle average speed goes from 69 to 55 mph. The driver's list stays at 2,408 roads. Overall moves on 8 of them, by 4 points at most.
- Connecticut and New Mexico were re-scored, not built in full: their first full build is the January rebuild.

### 175. Dirt roads on public land (2026-12-29, for the January rebuild)
Someone on r/ClaudeAI looked up Titus Canyon Road in Death Valley and found 2.7 miles of it. OpenStreetMap maps the rest as a "track", and tracks were all left out. Ethan: add the ones the Forest Service keeps for regular cars, put a high clearance note on the roads that need it, and don't leave out national park roads.

- **Why not every track:** California and Nevada have 39,531 named, open pieces of track. The map's own ratings aren't enough: its "good" ones include hiking trails and gated fire roads, and only 44 of 328 stretches were clearly marked open to cars.
- **National forests:** the Forest Service rates every road it keeps (`pipeline/land_roads.py`). Level 3 and up are "suitable for passenger cars": 31,295 of its 173,775 records. A track gets in when at least 60% of it matches one of those, running the same way, and neither the map nor the Forest Service calls it paved or rough.
- **National parks:** the Park Service's road file has 4,495 records and big gaps (no Titus Canyon), so a track in a park gets in when it's a public road in that file, has a park road number, or is tagged open to cars. A bare access=yes often means people on foot, so it only counts with a rated surface and a road's name. Three Joshua Tree roads come from a short list in `scoring.toml`, read on the park's page. A road the park's file calls 4WD, service or private stays out, and so does every track in the island parks where visitors can't bring a car (Channel Islands turned one up).
- **Four-wheel-drive only stays out everywhere.** The Park Service file's own "high clearance" field says No on roads it calls 4WD, so it isn't used.
- **High clearance recommended** shows on a road's page when at least half of it is level 2 ("high clearance vehicles") in the Forest Service's records or is mapped as very bad. In a park, 20% mapped as bad or grade 3 is enough: that's how Titus Canyon is mapped. It covers roads we already had, not only tracks.
- **A dirt road in a park** also says to check the park's road conditions. Titus Canyon's one-way part was closed on the park's page that day.
- They go in Gravel, never the driver's list, and like other gravel roads need to be 3 km long. One-way tracks came in with plan 176.

Checked on real data:

- **Death Valley, Joshua Tree and around:** 61 park roads of 3 km or more, 58 of them marked high clearance. Titus Canyon Road is whole, 24.6 miles. None of the trails, fire roads or old logging roads in Yosemite, the Santa Monica Mountains or Redwood pass the park test. Mojave National Preserve gets none: nothing marks its tracks as open to cars.
- **East Tennessee built in full with and without it:** 15 dirt roads added (Big Frog Road, Little Stony Creek Road, North River Road), none lost, and all 2,802 others exactly the same. 15 roads get the high clearance note.
- **California and Nevada:** 202 joined roads of 3 km or more before the curve check (128 in forests, 74 in parks), next to 2,630 gravel roads today.
- **At the rebuild:** the records come down once for the whole country (about 2 minutes); delete `raw/land_roads` first for fresh ones. The OpenStreetMap caches are read again (version 5).
- Roads scored on request don't use this yet.

### 80. Get directions, tidied (2026-12-22)
The section listed Google Maps, Apple Maps and Waze twice, once per end, as links that wrapped unevenly. Now you pick the end first (it starts on the one nearer to you when the map knows where you are), then one of three equal buttons. Add to day route, Street View and OpenStreetMap are plain rows under it. The links go to the same places as before.

### 81. Clearer cards, and glass on the last two map controls (2026-12-22)
The cards from plans 78 and 79 were a dark wash on the glass panel. They're nearly clear now with a thin light edge; the panel itself is unchanged. On desktop, the Overall color key and the zoom buttons get the same glass as the other map controls.

### 82. The road list as slim rows (2026-12-22)
Ethan found the cards from plan 78 too much box for two numbers, since pavement is rarely measured. He picked option B of four: plain rows on the glass, the name with one line of facts, and Twisty and Speed as numbers at the right. Pavement joins the facts line only where it was measured, and an estimated limit reads "est. 45 mph". About 11 roads fit on a phone screen, up from 6. The road page keeps its cards.

### 83. A clearer title area on the phone list (2026-12-22)
Ethan: the area around "Driver's roads, 39 roads in view" looked almost solid next to the rest. It had its own blur and tint on top of the sheet's. Now it has neither, and the sheet's frost thins from 60 or 72 percent down to 34 behind it, so more of the map comes through. The rows keep the full frost.

### 84. Whole-route map links as buttons (2026-12-22)
On the day route, Sunday's line and an event's route, "Google Maps: Whole route" and "Apple Maps: Whole route" were the last underlined links in Get directions. They're now the same glass buttons the road page has, side by side, with the part or the meet spot in small print. The links go to the same places.

### 85. The phone sheet reaches the top without a jump (2026-12-22)
Ethan saw the phone clip in the demo when a finger drags the sheet to the top. It was the app: the room for the clock and camera appeared all at once when the sheet became full, so everything in it jumped down 59 px, and the map behind it moved at the same moment.

- That room now opens a little at a time over the last stretch of the drag (`leadAt` in lib/sheetMotion.ts) and with the slide after it. Phones without a camera cutout see no change.
- The map stays where it was behind a full sheet.
- The sheet's frost reaches under its top edge, which showed a one pixel line of sharp map.

### 86. Every road when zoomed out (2026-12-22)
Ethan: roads pop out all at once when you zoom in far enough, but are sparse zoomed out, and the demo page looks better with all of them. The map had the top 2 roads per square for the country, the top 8 for a region, and every road only once zoomed in.

- `pipeline/far.py` makes vector tiles with every road for three views: Driver's roads, Scenic and Gravel (All shows the driver's set, Bounties has none). Zooms 2 to 5 are lines grouped by score, without roads hidden under a better one; zoom 6 has each road's ID, length and square. 10 MB in all; the whole country is about 100 KB on a phone.
- `lib/farRoads.ts` draws them under the detailed roads in the same colors. MapLibre loads and prepares them off the main thread. A road that's only there still lights under the mouse and opens on a tap.
- Whole squares now load at 3 degrees wide, not 4.5, since the roads already show. Zoomed out, the list says "top roads", because it holds the best few per square.
- "Within N miles" hides the tiles (they can't measure it). A shortest length works from zoom 6 in.
- They're published with the squares to sunday-line-data (`publish_cells.py`), and `tiles` makes them with each release. For the release that's live: `python -m pipeline far`.
- Measured on a phone slowed 4 times, one run each: first load on slow 4G about the same (2.7 seconds to roads); zooming from the country to the Smokies, the longest stall was 433 ms, 867 before. More is downloaded while flying across the country, about 1 MB a flight; a desktop loads less than half the squares it did.

### 87. The film on the About page (2026-12-22)
A two-minute tour of the app, made from the real app with made-up people and an original song. Ethan asked for it on the About page and on GitHub, and a 41 second cut for Reddit.

- The About page shows a still and loads the video only on play. The file is 29 MB, so it lives in sunday-line-data under `film/`, and `publish_cells.py` keeps it through each release.
- The README has a short silent clip that links to it.

### 88. The logo goes back to the opening view, with its roads (2026-12-22)
Ethan: tapping the logo zoomed out just too far to see all the roads. The zoomed-out tiles (plan 86) started at zoom 2, and the logo framed the country with wider margins than the first load, which put most phones just under that.

- The logo now uses the opening view's margins, so it lands on exactly the same view.
- The tiles start at zoom 0 (six more files, 126 KB in all), so pinching out keeps the roads too.

### 89. The desktop map without the stutter (2026-12-22)
Ethan: the desktop map got a lot laggier with every road showing (plan 86). Drawing them adds under 1 ms a frame. The cost was the check for which road is under the mouse: zoomed out, each tile piece holds thousands of roads, and every mouse move searched them, 11 ms at zoom 5 (18 at worst, on a fast PC) against about 0 before.

- That check, and a click, skip the zoomed-out roads until zoom 6, where the tiles know which road is which. Nothing there could be opened before that anyway. The brightest roads still light and open at every zoom.
- No check while the map moves; one runs when it stops.
- Measured on a PC slowed 4 times, scroll zooming: 1 frame in 20 took 35 ms or more before, 14 now, 7 with those roads turned off.

### 90. A smooth opening, one glass, and satellite without stripes (2026-12-22)
Ethan: the map stuttered the first time it zoomed in on him, the area behind the filters always looked dark, the Sort arrow sat too far right, the Filters box was a solid color, and the satellite map had stripes.

- Opening on your location fades over instead of flying there. The first time streets, names and hills are drawn, the browser builds their drawing programs, about 0.4 seconds, and that landed in the middle of the flight. In Firefox on a desktop the flight froze four times, up to 188 ms; now nothing moves while it happens, your area is up 0.8 seconds sooner, and the first zoom out is ready.
- Desktop: the rows scroll in their own box under the list's header. The header no longer needs a tint and blur of its own over the panel's glass, which was the dark band, and it's the same color as the rows. In a short window the whole panel scrolls.
- No solid boxes left on the glass: Filters, event cards, notes, chat bubbles, forms, stats and the menus that open over things (Save, search results, mentions, map popups).
- Dropdowns draw their own arrow, 16 px in from the end.
- Satellite, zoomed out: NASA's Blue Marble. The Sentinel photo is made of strips taken on different days, which showed as stripes across the country. It still fills the zooms between that and the USGS aerial photos.

### 91. The admin hears about new members, cars and more (2026-12-22)
Ethan wants a notification on his admin account when someone joins or adds something, as stats.

- New members, cars and bikes, groups, events, spots and road ratings. Counts only ("3 new members, 128 in all"): never a name, a link to who, or what was added, so nothing private shows.
- One line per kind of thing that counts up until it's read, and one push, like a chat. It opens the stats page.
- His own additions don't count. If telling him ever fails, the member's save still goes through.

### 92. A sharp film on desktop (2026-12-22)
Ethan: the film on the About page looked low quality on desktop. The page played the phone copy everywhere: 1080p squeezed to 29 MB so it could be sent to a phone, which smeared the thin lines and small map names.

- The film is drawn again at 2560x1440. Bigger screens get that in AV1 (88 MB). A browser that can't play AV1 gets a cleaner 1080p copy. Phones keep the small one.
- Nothing loads until someone presses play, except the still, which is sharper too.
- Played in Firefox and Chrome at 1440p, 60 frames a second: no dropped frames, including the flight over every road.

### 93. Small fixes around messages and meets (2026-12-22)
Ethan, watching the film: the back arrow in a message matched nothing else, the plus beside the message box was off center, and the buttons under a meet's "Chat posts" line were too close to it.

- One round back button (a chevron) for messages, groups and roads. The plus sits in the same round button, centered.
- More room above the meet's buttons, and under a road's name when it takes two lines. The half-open road sheet keeps its height: the space comes from above the name.

### 94. The map opens once (2026-12-22)
Ethan, in Firefox: on reload he saw a black map, his blue dot on black, black again, then everything. The map was showing each step of getting ready: an empty map, the dot, a fade out to move to him (plan 90), the roads, and the land under them last, 1.5 seconds from first to last.

- The map stays hidden until land, names and roads are all drawn, then fades in once, already around you.
- Meanwhile: a few faint road lines on the map's own ground color, slowly breathing. They aren't real roads, so nothing jumps when the real ones come. No "calculating" effect: it would make people wait for something that isn't happening.
- It never waits for long: 1.2 seconds for your location, 1.8 for the picture, then it shows what there is. While the browser is asking for permission it doesn't wait at all.
- Measured in Firefox: finished at 2.4 seconds, 2.7 before.

### 95. A smaller Map look sheet (2026-12-22)
Ethan: the previews looked really bad. They were shrunken map pictures, mush at 80 pixels wide.

- Each style is a small drawing in its own colors: land, green or lit hills, water, a plain road and a scored one. The eleven pictures are gone.
- The spots and cameras switches share one row, and Done is gone: every tap already applies, and the X or a tap on the map closes it. It covers about 60% of the height it did.

### 96. Gravel has a list when zoomed all the way out (2026-12-23)
Ethan: Gravel didn't work fully zoomed out. The roads drew on the map, but the list said "Nothing matches" and nothing could be opened: the whole-country file holds only driver's roads.

- **The map was wrong too.** Picking Gravel kept showing the driver's roads until the map was zoomed or moved to a new square. Gravel also changes the sort to Twisty, which recolors the lines, and MapLibre drops a request for new tiles while a recolor waits for its frame. The request now goes out after that frame.
- A second file, `top-gravel.json`: the best gravel road of each square, 941 of them, the same ones the regional view already lists. 142 KB, downloaded only when someone picks Gravel that far out.
- Each release writes it. For the one that's live: `python -m pipeline top-gravel`.

### 97. The film again (2026-12-23)
Re-recorded from the app as it is now: the new back arrow, plus and map look, see-through groups, and a banner and picture for the sample group. The panels that lift off the phone at 0:55 are cut to their real shapes. The phone settles onto the map and vanishes into it at the end. Same length and music. The film files live in the data repo's `film/`.

### 98. A tall film for phones (2026-12-23)
The same film laid out for an upright phone (1080 by 1920): words above the phone, and a new scene in place of the desktop window (the whole country, a flight into the Smokies, then Scenic, Gravel and Driver's). A phone held upright gets it on the About page; sideways phones and bigger screens keep the wide ones. `film/sunday-line-tall.mp4` in the data repo, 30 MB.

### 104. A fuller opening (2026-12-23)
Ethan: the loading picture was a little glitchy, and it needed more strands to feel like you're inside it.

- 192 strands, 60 before, on one even speed curve, so nothing jumps between steps.
- The fade follows the frames that were really drawn. A slow phone sees the whole fade, not a pop.

### 105. Messages: times when you want them, swipe to edit or delete (2026-12-23)
Ethan didn't like "More" and a time under every message.

- Tap a message to see its time, tap again to hide it. When a chat picks up an hour or more later, the time sits in the middle, "Today 7:52 AM" or "Yesterday", like iMessage.
- Swipe your own message left for a pencil and a trash can. With a mouse, a "..." button shows beside it. The keyboard reaches the same buttons.
- "Edited" shows under an edited message. A deleted one reads "Message removed" for everyone at once. Its words and photo are really gone from the database: only who sent it and when stay, to keep the chat in order.
- Needs `20270108000000_remove_messages.sql` on the live database before the app goes out.

### 106. One see-through popup (2026-12-23)
Deleting a group used the browser's own box, which is always solid. Every question like that now uses one popup in the app's glass, with Cancel picked first. Deleting a group still means typing its name.

- Invite links: the picked limit is orange like everywhere else. Long invite names wrap, and pages can't scroll sideways.

### 107. The film: one map, and a phone left on the ground (2026-12-23)
Ethan: the map jumped to a different one just before the phone came up, and the phone was too big for the ending.

- The climb sinks back into its road and the same map pulls back to where the phone comes in. It's one camera move.
- At the end the phone is set down about a third of its old size, and the view climbs away from it to the whole country and the title.
- The chat scene is recorded again with plan 105.

### 108. Day route controls, Sunday's line page, heads-up signs (2026-12-23)

Asked 2026-12-23.

- **Day route.** The arrows and the x are gone. Each road has a round button to drive it the other way, a bin to remove it, and a handle: drag it to put the road anywhere in the order (`components/useDragOrder.ts`). The up and down arrow keys work on the handle, and screen readers get "Move up" and "Move down" buttons. The three actions under the list are three equal buttons in one row: Shortest order, Keep offline, Clear.
- **This Sunday's line.** "I'm in" / "You're in" sits at the top right, next to the title. "Make it a meet" and the Saturday reminder are two rows of one box under the roads, each with its words on the left and its button on the right.
- **Heads-ups.** The map icons are road signs: a diamond in the kind's color with a drawing of what it is (shield, crash, car, box, drop, paw, cone, water). The popup's title and the form use the same signs (`HeadsUpMark.tsx`).
- **Heads-up popup.** As clear as the list's title area, with the same blur, so more of the map shows through.
- **Fix.** The loading opening stayed in the page, scaled up and hidden, after the map appeared. On desktop that let the page scroll sideways. It is now taken out once it has faded.
- **Follow-up: Your spots and the day route on a phone.** Swiping either down from half goes back to the home map with every road, like a group or a profile, instead of tucking into a strip with only its own roads and spots on the map. The day route itself is kept. A page with a spot being added or changed still tucks away, so nothing typed is lost (group pages used to drop it).
- **Follow-up: dragging a road.** The first and last roads now step aside: a row moves once the held one's edge passes its middle, where before the held one's middle had to and never could at the ends. The panel scrolls only to reach roads that are out of sight, and it stays at full height after a drop (any change to the list used to pull it to half, on every page with its own spots). The handle takes the whole end of the row.
- **Follow-up: framing on a phone.** A day route, Sunday's line, an opened road and a spot are framed in the open part of the map, between the search bar and its pills and the sheet. Before, a route could run up behind the search bar, and in the installed app everything sat about 24 px low (the map counted a top bar that isn't there).

### 109. The loading picture spins, and nothing holds it up (2026-12-23)
Ethan: it still looked a little glitchy on desktop, and it could spin.

- **Why it stuttered.** The strands were eight pictures stretched up to 6.5 times by the page's own animations, while the page was busy building the map. They also waited 1.2 seconds to start.
- **Now** they are drawn on a thread of their own, on the graphics card, at full sharpness (`lib/warp.ts`). They start as the page arrives, before the app's code has loaded, and the whole tunnel turns as it flies past.
- A late frame moves on by a small step, never a jump. Once hidden, it stops and gives its memory back.
- In Firefox the strands vanished in one frame before the map faded in: it can't fade something that is also being taken out of the page. They are hidden instead now, so both browsers fade the same.
- When your location comes in late, the map fades out and the strands fade in while it moves to you. Before, they cut in halfway.
- Reduce Motion gets one still picture. A browser that can't draw this way (before iOS 17) shows the plain ground color.

### 110. Sweepers sort (2026-12-23)

Why: a Corvette driver on Reddit wrote that they like high speed sweeping turns, so Scenic 7 belongs near the top. Overall favors tight roads, and the list couldn't sort by anything that finds long, flowing curves.

- **Sort: Sweepers**, after Twisty. Speed times Flow, times how close the bends are to sweeping (Twisty 45 to 60 is full marks, straighter falls off fast, tighter slowly down to 30%), and up to a fifth off for roads under 10 miles. `sweeper()` in lib/roads.ts. No data rebuild.
- It only orders the list. Badges and the map colors stay Overall, and the rows show Flow where Twisty was.
- Checked on real roads: of 2,475 driver's roads in Arkansas, AR 7 near Jasper is 23rd. The top has AR 27, AR 16 and Push Mountain Road. In the Smokies, the Tennessee side of the Cherohala Skyway is 8th.
- Zoomed out, the list still holds only the best few roads per square by Overall, so Sweepers is best zoomed in. The other sorts work the same way.

### 111. Site stats over the map, with a bigger chart (2026-12-23)
Ethan: make the stats page see-through like the rest, fill more of the screen on desktop, and give the chart more detail and more room there.

- **Glass.** The page moved into the map's group of pages (app/(map)/admin/stats, same address), so the map is behind it. On a phone it opens as a full sheet like the other account pages.
- **Desktop.** The panel covers the whole map (only on this page), the headline tiles sit in one row, the chart runs edge to edge at about half the window's height, and every other section is a card in up to five columns. The map and its buttons keep their usual place underneath, hidden.
- **Chart.** Drawn at its real size, so a wide screen gets more labels instead of bigger ones. New: dates all along the bottom, round steps up the side, a number on each mark when there's room, weekends shaded, today (or this hour) drawn lighter because it isn't over, and a pop-up on hover, tap or the arrow keys with every count for that day.
- **Above it:** the total, the period before with the change, the average, the busiest day, and so far today. The average leaves today out, and today is compared only with the same hours of the day before. No comparison shows for days before counting started.
- The long notes on how things are counted fold away under each card.
- No database change. Checked with made-up numbers (the real ones need Ethan's sign-in).

## 112. The top of full pages on a phone, and finding About

- **The gap:** a full-height page on a phone browser kept its rounded corners and a see-through outline, so the map showed in both corners and in a thin row under the top bar. At full height, once it stops moving, it's now square with no outline. It still has both while you drag it.
- **About:** signed out in a phone browser, nothing linked to About (the menu that has it is under your avatar). It's now a word in the top bar next to Sign in. Signed in, it stays in the menu.

## 113. Road nicknames, in search and on the road's page

Ethan: too many nicknames are missing from search, and a road's page never shows its nickname.

- **Where they come from:** OpenStreetMap has almost none, so they're a list we keep: `pipeline/nicknames.json`, 172 names, each with the web page it came from. A name is tied to a route number and the point where the road starts, so it finds the same road again after a rebuild. 257 scenic byways are added by themselves from the byway data.
- **Adding one:** `scripts/find_road.py` finds the road's route number and start point. Add a line to the list, then run `python -m pipeline nicknames` (a few seconds, no rebuild). A merge runs it too.
- **Search:** a place typed in full comes first, then nicknames, places, byways and roads.
- **Road page, same space:** a nickname for one road becomes the title, and the route number moves to the place line ("Arkansas Dragon", then "AR 123, Near Bass"). A name that covers several roads (Twisted Sisters) stays off the title and starts the place line. The name on the map is the first row under the scores. Page titles and share cards follow.
- **Search only:** short forms (PCH), names we're less sure of, and names the map already uses.
- **Left out:** roads that aren't in our data (Extraterrestrial Highway, Loveland Pass and others).
- **For the January rebuild:** keep the map's own second names (`alt_name`, `loc_name`, `old_name`) as extra search words, give New York's roads their state, and trim place names with two languages ("Cherokee;...").

## 114. The review form and your rating, in the app's look

Ethan: the rating area under From members doesn't match the theme, the checkboxes most of all. Same with the admin's own rating.

- The solid box inside the card is gone, and the buttons are round like the rest.
- Flags are buttons that show a check mark when picked. "How far would you go" is two by two.
- "Your rating" is one capsule per part, 1 to 5, with what 1 and 5 mean under its ends.
- Every checkbox in the app is now drawn to match: clear, then orange with a dark check mark.

## 115. Site stats edge to edge

On desktop the stats had a 10 pixel strip of map around them. They now fill everything under the top bar, with square corners and no outline. Phones didn't change.

## 116. Spots on the map: glass marks

Ethan: my spots and groups' spots look cheap on the map. He picked A (glass) from three mockups.

- **Before:** every place was the same flat dot, cut like a pie when it had two owners. No drawing, no name. A saved road had a thick flat outline.
- **Places:** a round dark button with a drawing of what the place is (flag, mountains, fork and knife, gas pump, P, steering wheel, star), ringed in its owners' colors. Several owners split the ring evenly. White on light maps, with the colors a shade darker. From zoom 10 in it has its name; further out it's a small ring.
- **Saved roads:** a thin outline in the owners' colors with a hairline gap, so the score color reads first. Two or three owners take turns in equal dashes (more than three: the first three). A road mark and the name sit halfway along. Light maps now use their own score colors for saved roads, like every other road.
- **Fixed on the way:** a picked saved road showed a dark middle instead of its score color, and your own spots were grey instead of teal in lists.
- **Everywhere else:** the same marks in the lists, on a spot's page, in the editor's map and on the admin review map. Code: `lib/spotMark.ts`, `components/spots/SpotIcon.tsx`, `lib/roadLight.ts`.

## 117. Saved roads in one solid color

Ethan: the outline on saved roads clashes with the map and the driver's roads. He picked C (solid) from four mockups.

- **Yours and your groups' roads:** one solid line in the owner's color. Two or three owners take turns along it. The score color shows once it's open, and the score is in the lists.
- **Public roads, day routes and Sunday's line** belong to nobody in particular, so they keep their score color with a thin plain edge.
- **Softer colors:** yours and the seven group colors are paler on dark maps and deeper on light ones (`lib/spots.ts`), everywhere they show. Groups keep the color they picked.

## 118. Search results over the pills, on phones

Ethan: "the search results are obscured by the pills underneath."

The results were on top, but see-through: glass inside glass can't blur what's behind both, so the pills and map names read straight through them. The search pill's glass is now a layer behind it, so the list blurs what's under it, and the list is as wide as the screen instead of the search box.

## 119. The first zoom out on a desktop

Ethan: zooming out is glitchy and slow at first when the page reloads to his location.

- **Why:** when a map square is missing, MapLibre draws a coarser one in its place, but only one it already has. After opening on your location it had none, so zooming out showed your area alone in an empty map for about 1.7 seconds, then everything came at once.
- **Now:** once your area is up, the coarser squares around it (zoom 5, about 12 each for the base map and the roads) load quietly while the map rests, and a zoom out always has something to show. They're the squares a zoom out asks for anyway. The page doesn't open any later.
- Desktop only, and not with the browser's data saver on. `lib/wideTiles.ts` uses MapLibre's inner parts, since it has no public way to do this; a test checks they're still there when the version changes, and it does nothing if they aren't.

## 120. Directions to a road

Ethan: "once I get there I'm usually immediately trying to figure out what turn the actual road is on and where it ends", and in the car each stop can need a tap on Continue.

- **Whole road** (the default): one stop about 0.3 miles past the turn, then the far end. The app has to call the turn onto the road, and there's one Continue at most. On 24 random roads a routing engine drove 23 end to end this way, 14 with only the far end, 19 with a stop halfway.
- **Just to the road:** ends 0.3 miles past the turn, not at the junction. Waze takes one place, so it always does this.
- **On the map:** the open road has a dot and a name at each end ("West end"), the same names as in Get directions.
- **Next, with the January rebuild:** the road each end meets ("from AR 7 to US 65"), worked out in the pipeline, which already reads the road network.

## 121. Good roads along the way

Ethan: pick a destination and get the roads worth driving out of the way for, but not too far, on an efficient route.

- **The page** (`/trip`, linked from the road list and the day route): two places, 15, 30 or 60 minutes to spare, and the roads worth it with what each adds. The best few are picked already; add or take out any. The whole drive shows on the map, and opens in Google or Apple Maps.
- **How:** the fastest way, the good roads near it (score 65 and up, 2 miles or more, no interstates), then one table of driving times gives what each adds. A road is listed only if it's worth its minutes: about one for each good mile at a middling score, more for a great road. Up to four roads in a trip, in the quickest order and direction.
- **Stops:** one just past the turn onto each road (plan 120), then the drive is routed through them to check. A road that drive leaves early gets a second stop before its far end. On Knoxville to Asheville most roads needed it: with one stop the route drove 5% of NC 209, with two all of it.
- **Tried on four real trips** (with a stand-in for the routing service): 1.3 to 3.4 seconds, and the minutes in the list matched the routed drive within a minute. Fayetteville to Little Rock with 30 minutes: AR 23 for 22 more. Shreveport to Monroe with 15: nothing worth it, and it says so.
- **Routing:** openrouteservice (HeiGIT), free for 500 tables and 2,000 routes a day, about 500 trips. `app/api/trip` passes the points on with the key, takes only this site's own page, checks them, and keeps nothing. "Start near me" sends the nearest town, never the person's own spot. The page and About say where the points go and credit them.
- **Off until there's a key** (`ORS_API_KEY` in Vercel): without it no link shows. Not tried with the real service yet.

## 122. Small search listing gaps

Ethan sent a checklist for sites built with AI (server rendering, noindex, canonicals, robots.txt, forms, phones). The live site already had nearly all of it. Fixed: the home page has a main heading (for search engines and screen readers), Groups has its own title, description and canonical, and About has its own description.

## 123. The freeze on the first zoom out

Ethan: in Firefox the map freezes when zooming out several times. In a private window it didn't, and the cameras popped in after the loading screen.

- **Why:** the license plate camera layer gave the map every camera in the country at once, 149,000 dots and 165,000 wedges. On the live site that froze the page for 195 to 271 ms just as the first zoom out began, and kept the map's one background worker busy, so map squares came late. A private window has the layer off.
- **Now** the map gets only the cameras around the view (about 8,000 at the farthest zoom that draws them), and wedges only up close. With the layer on, zooming is as smooth as with it off. It's still one file for the whole country, so loading it still says nothing about where you are.
- **No pop-in:** with the layer left on, the file starts loading with the page and the loading screen waits for the cameras, within the time limit it already had. On a slow connection they can still come after.
- **Saved roads:** finding a saved road's score loaded its full road square, 1 to 2.4 MB each. It now uses the map's small one, a third of that or less, and the full one only when you open the spot, or when it's part of a road and has its own score.
- **Checked and left alone:** hill shading loads over 300 small pictures on a big screen's zoom out, but cutting them to a third made no difference to the freezes, and neither did a second map worker.

## 124. Route numbers that match the map

Ethan: the numbers on Sunday's line should match the theme better, and sit in the middle of their circles.

- The numbers on the map (Sunday's line, day routes, meets and trips) were flat amber circles with a black edge. They're now the same glass button as the saved places, dark or light with the map, with an amber ring that ties them to the amber numbers in the list.
- Each number is placed by its own ink instead of its line of text, so a 1 or a 7 is as centered as an 8. Measured in Chrome and Firefox: within a fifth of a pixel.

## 125. No dots at a road's ends

Ethan: take away the black dots at each end of the open road (plan 120). They're gone. "North end" and "South end" stay as small words on the map, since the directions name them.

## 126. A tidier camera area on routes

Ethan: the license plate camera part of the day route is jumbled. It's now one box like the ones on Sunday's line: the camera icon, how many, a Show button on the right, and one short note under a line. The same on day routes, Sunday's line and meets. A road's number now sits over a camera at the same spot, instead of under it.

## 127. Route directions in one box

Ethan: fix the wasted space under Sunday's line, and organize the day route's directions better.

- Directions is now one box like the cameras above it: a small heading, then the maps buttons, then one short note. The big heading and the gap above it are gone.
- Sunday's line: "Copy to day route" and "Share as a story" are two tiles side by side, like the day route's own.
- Day route: how many stops is a two-part switch, with one sentence that says what the chosen one does.

## 128. A smooth close

Ethan: closing Sunday's line glitches a little before it goes back. Frame by frame, four things happened the moment the finger lifted: the glass turned solid grey, the handle vanished and everything jumped up, the page became the road list on its way down, and the line's roads went out before the others came in.

- A closing sheet keeps its glass and its handle until it's out of sight.
- What's in it changes only after it has slid away, unless something else was opened meanwhile. That holds for every page that swipes back to the map, and for roads and spots.
- A page's roads and numbers fade out while all the roads fade in, so the map is never empty in between.

## 129. Approved roads in the list and search

Ethan approved Clyde Fant and Arthur Ray Teague for the public map and couldn't find them. They were on it, but the list put every added road after all the scored ones, and search didn't know them.

- Added roads sit among the scored ones, by the same score the list shows for them, in whichever order is chosen. Places and unscored roads still go last. Bounties keep the listed roads on top.
- Search finds roads approved for the public map, marked "added by a member". One opens even with the public layer off.

## 130. Added roads become driver's roads

Ethan: do roads people submit join the driver's roads, could that be instant, and what do people get for adding one?

- An approved road is checked against the same rules as every other road, as soon as its score finishes: enough score, paved, at least a mile, no rough pavement, enough of it on known streets. If nothing is against it, it's a driver's road right away: in the list and on the map with Public spots off, following the same filters, and under "Added by members" on its state's Top roads page. The road's own page tells the person who added it why it isn't one.
- The rule is written once, in `pipeline/rules.py` (`not_drivers`), and saved with the score as `details.not_drivers`. The database and the app only read it.
- Rows say "Added by" and the name.
- Rep: 10 when Ethan approves a road, 10 more if it's a driver's road, outside the daily limit. Taken back if the road leaves the public map or is deleted. Profiles count roads added and driver's roads.
- Every road waits for Ethan before it earns anything. Roads that went public without a review are listed for him as "New roads to confirm".
- Migration `20270109000000_added_roads.sql`. Push the code first, since the score job runs from main and has to write `not_drivers`.

## 131. License plate cameras you can tap

Ethan: tap a camera to see about it, but roads come first, and only zoomed in close and right on it.

- From zoom 14, a tap right on a camera opens a small glass card: who made it, who runs it, which way it faces, what it's on, and when it was last updated, with links to DeFlock and OpenStreetMap. Cameras within 12 meters of each other share one card. A road or spot under the tap wins.
- The weekly camera job also writes `cams/info/<square>.json`, loaded only when one is tapped. Until its next run the card shows just the direction.

## 132. Layers don't move the map

Ethan: turning on My spots zoomed the map in on one road. The app flies to a spot when it's opened, and turning the layer on brought that spot back and flew there again. Now it flies once for each time a spot is opened.

## 133. Submit a road from its own page

Ethan couldn't find where to submit Fern Avenue. The only way was a small link in Your spots, and it's in a private group, whose page leaves the link out on purpose. Your own road's page now has a Submit to public map button, or Take off public map, and says where it stands. It asks first, since everyone will see the road and your name.

## 134. Added driver's roads are roads, not spots

Ethan: with Public spots off, Arthur Ray Teague still showed as a public spot, and its page had no Save or Offline.

- A driver's road someone added is now turned into a road in the app (`asRoad` in `lib/addedRoads.ts`), under the ID its ratings already use. The map line, list, filters, sorting, page, Save, Offline, photos and day route are the same code as every other road. The row and page still say who added it.
- It's never also drawn as a public spot. In views that leave it out (Scenic, Gravel, Bounties), or as an added road that isn't a driver's road, it's a public spot and follows that switch.
- Its link stays `/?spot=`, since the CDN keeps road pages for a day and its owner can take it off the map at any time. `/road/<id>` sends people there.
- Offline keeps the road itself, since it isn't in the road squares.
- The scorer also saves the nearest town, traffic and the OpenStreetMap way. Migration `20270110000000_added_road_facts.sql` scores the existing ones again. Push the code first.

## 135. Your spots offline

Ethan: make my spots downloadable for offline too.

- Every spot of yours, a place or a road, has the Offline button on its page, and Keep offline on its card in Your spots. Public spots have it too. A spot you only see through a private group doesn't.
- It keeps the spot, its score, and the map around it. One on a scored road also keeps that road. With no signal it opens from the top of the list like kept roads, with your own name and notes.
- Private spots stay private: they come off the device when you sign out or someone else signs in, and the copy leaves out which groups a spot is in. Deleted spots, and anyone's that leave the public map, go the next time the app loads with signal. Edits carry over.
- With no signal a sign-in can't be renewed. That never removes anything.

## 136. Cameras between roads

Ethan: count the plate cameras on the way between a day route's roads too, in the order it's in, kept apart from the ones on the roads. When there are some in between, a checkbox sends the directions around them. Never around ones on the roads themselves.

- **The way between** is routed through the same points the directions send to a maps app (`linkPoints`), by the service the trips use (plan 121), so it needs `ORS_API_KEY` too and nothing shows without it. A new order is asked for half a second after the last change.
- **The box** counts "on your roads" and "between them". On the map a filled dot is on a road, a ring is between, and a white line is the way. Day route and Sunday's line; a meet's page stays as it was, since its route can be private.
- **Going around** (`goAround` in `lib/betweenRoads.ts`): each leg with cameras is routed again with small squares over every camera near it left out, and up to twice more if that way swings past others. A maps app can't be told to avoid a spot, so a stop holds it on that way, up to three on a leg, added only where it would stray past a camera. A leg has to miss at least one camera for each stop and each 8 minutes it adds, or it stays as it was. Then the whole drive is routed as the app gets it and the cameras are counted again.
- It says how many are left, the minutes and stops it adds, and that the maps app picks the final way.

## 137. Weather alerts

National Weather Service alerts that matter on a drive (snow, ice, floods, wind, fog, storms, fire) show on a road's page, the day route and Sunday's line. No layer and no switch: with no alert, nothing shows. A route says which roads each one covers. `app/api/weather` asks for them and keeps an answer five minutes, so the Weather Service sees the server and not the person.

## 138. The tapped camera and its card

Ethan: the ring around a tapped camera looked wrong, the card sat too close to the Overall box and the pills, and it should swipe away on phones.

- The camera turns bigger with a white edge, and a cone lights what it may see, about 60 meters once close in. How far one reads isn't mapped, so the cone fades out and the card says so.
- The card has one place on a computer: under the search, the same width and the same 10px gap as between the Overall box and the list. On a phone it takes the bottom, in place of the road cards and buttons; with a page open it goes 10px under the pills, and the page tucks down until it closes. The map slides if the camera ends up under the card.
- On phones a swipe left or right closes it (`components/useSwipeAway.ts`), and heads-up cards too. The X stays.
- New row: Zone (traffic, parking), from `surveillance:zone`. It and Made by come from `cams/info/`, which the weekly camera job writes.

## 139. What's in the sky tonight, and stops on a trip

Ethan: sky events are a good reason to go out to a dark road. A pill that comes back when the app is opened again, a button on a computer only while something is on, the rarest thing's picture in the middle of the loading screen, and no events page or calendar.

- **What counts:** six big meteor showers (Quadrantids, Lyrids, Eta Aquariids, Perseids, Orionids, Geminids), eclipses of the sun and moon, the year's biggest full moon, the harvest moon, and the northern lights when the forecast reaches that far south. Ordinary full moons only get the loading picture and a line on Sunday's line and day routes.
- **How it knows:** `lib/sky.ts` works it all out on the device for the middle of the map (Meeus). The tests hold it to the 2023 and 2024 solar eclipses, the March 2025 lunar one, and the Naval Observatory's 2027 moons, to a few minutes. Only the northern lights (NOAA) and clouds (National Weather Service) are asked for, through `app/api/sky`; clouds by whole degree, so never a spot.
- **The pill** goes after 12 seconds, or with a swipe, and is back when the app is opened again or after 5 minutes away. Its card sits where the camera card does. "Roads away from town" goes to the best road among the darkest quarter of the good ones within 70 miles, by the light of the towns around them.
- **The loading screen** draws before the app's code is in, so the page carries the country's list for 200 nights. The app also leaves the date and the rarest kind for where you were looking, on the device, and that wins.
- `?sky=2027-01-03T21:00` shows any night, to look at it before there's something on.
- Opening the card adds one to a daily total (`sky`), like a page view (migration 20270111000000). If hardly anyone opens it, it stops here.
- **Good roads along the way:** the labels sit beside the boxes, the boxes and buttons are glass, and a trip takes up to three stops, kept in order with the roads fitted in around them. Each stop leaves room for fewer roads, since Google Maps takes nine.

## 140. Credits off the layers menu

The text under the Show buttons in Map look is gone. The map still shows its credit for a few seconds when it opens on a phone, and all the time on a computer, and About has them all ("About and map credits" in the You menu). DeFlock's credit is the last line of a tapped camera's card.

## 141. A good weekend for a drive

Ethan: more reasons to go out, like the Tonight pill. Weather decides whether most people drive, so it uses the same pill, card and desktop button. Something rare in the sky still comes first, and there's no new button.

- **What counts** (`lib/niceWeekend.ts`): a Saturday or Sunday with a high of 60 to 84, at most 20% chance of rain, under 55% cloud and under 18 mph wind between 9 AM and 6 PM, by the National Weather Service.
- **Only when it's special:** nothing shows if either of the last two weekends had a dry, mild day (NOAA's Regional Climate Centers, highs and rain only). Alaska and Hawaii aren't in that data, so it never shows there.
- **When:** Thursday to Sunday, and for today only until 3 PM. Not when the map is zoomed out too far to mean a place. By itself it only comes up where the app opened, so browsing far-off places doesn't bring it back.
- **Private:** `app/api/weekend` asks for an area about 30 miles across, so those services see our server and never a spot.
- Opening the card adds one to a daily total (`weekend`, migration 20270112000000).

## 142. Two boxes on one row

This Sunday's line and Going somewhere? sit side by side above the filters. Zoomed out, where there's no Sunday's line, Going somewhere? takes the whole row.

## 143. One Filters button

The computer's list has the installed app's round Filters button, with its dot when something is changed, instead of "Filters (1)". The 1 was your location being on, which isn't a filter, so it no longer counts anywhere. "Only what's in the map view" is how the list starts and only counts when it's turned off.

## 144. The pill's glass from its first frame

The Tonight and good weekend pill came in light and then snapped to glass: it was its wrapper that faded, and a browser can't blur what's behind glass while something around the glass is see-through. The glass fades itself now, coming in and when it's swiped away.

## 145. A shorter top for the road list, on a computer

A computer's list has the installed app's title row: the road types are one switch on one row, then the title with the count and order under it, and round Sort and Filters buttons beside it. The Roads and Sort labels, the second row of chips, the wide sort box and the separate count line are gone there. Off is Hide roads in Filters. Phones keep what they had, in the browser and the app (Ethan's pick).

## 146. One glass on a computer

The search, chips, map buttons, zoom and Overall box were a thin white frost beside a list and top bar in the map style's tint with a deep blur. On a computer they're all the list's glass now. Phones keep the light frost, where the controls sit on the map without a panel beside them.

## 147. Cameras answer taps once their direction shows

The wedge drew from zoom 12 but taps started at 14, so for two zoom levels a camera looked like something to tap and wasn't. Both start at 12 now. A road or spot under the tap still wins. The lit cone of an opened camera is smaller that far out.

With a road or spot open, the cameras on it answer too: a tap on what's already open did nothing, so the camera gets it. Any other road still wins.

## 148. Going somewhere? in the app's search

The installed app hides the road list's boxes, so the trip page could only be reached from the day route page. No new button: the search is where someone types where they're headed.

- Tapping the empty search shows one row, Going somewhere? Good roads on the way.
- When a town leads the results, the row under it is Good roads on the way to that town, and opens the form with it filled in. The start and the time to spare stay from the last trip; its stops and roads go.
- The town is handed over in memory (`lib/tripTo.ts`), not in the address, so it isn't sent anywhere until a trip is planned. The town stays the first result, so Search and Enter still go there.
- Phone browsers and computers keep the box in the list.

## 149. The search takes over on a phone

Ethan: let the search grow past the messages and profile buttons and hide the pills, so it has your attention. While it's open on a phone, in the app or a browser:

- The bar fills the row. The two buttons fold away, the pills (Tonight's too), the road cards and the map's side buttons fade, and an arrow back takes the logo's place.
- The map dims a little, and a tap on it only closes the search. It used to open whatever road was under the finger.
- Computers keep the search as it was.

## 150. Picking a town by touch, and up to 3 hours to spare

Ethan: on a phone, tapping a town in Good roads along the way only closed the list. And make the time to spare a slider, up to 3 hours, on phones and computers.

- An iPhone can take the focus from the box as you tap a town, and the box closed its list when it lost the focus, before the tap landed. The list now closes on a tap outside it or on moving to another field, like the main search. Half typed, the box still goes back to the town it had.
- The three time buttons are one slider, 15 minutes to 3 hours in 15 minute steps. With a trip up, it's worked out again once the slider rests, not at every step.
- More time looks farther off the route, but no more than 45 miles: past that, getting there and back uses up the time.

## 151. Roads and street addresses in the trip boxes

Ethan: the boxes in Good roads along the way should find roads too, not just towns, and people will want to go to an address.

- The boxes list towns and roads the way the main search does: nicknames, scenic byways and roads members added too. Roads nearest the trip's other end come first.
- A road picked as the destination or a stop is driven end to end, in whichever direction makes the trip shorter: one point just past the turn onto it and one at its far end (`lib/tripPlaces.ts`). A trip that starts on a road starts at its handier end. No other road is fitted in halfway along it, and it's never offered as a detour.
- A road takes two of the stops a maps app can hold, so a trip with several has room for fewer good roads.
- Something that starts with a house number gets a row to look the address up. Only that tap sends it, through our server (`app/api/address`) to the US Census Bureau's geocoder, which is free and needs no key. It isn't kept or logged. One answer is picked at once; more are listed.
- The Census Bureau knows street addresses, not businesses, and can miss new streets.
- The roads picked to start with are checked against the real drive: when it runs more than 5 minutes over the time to spare, the one worth least for its time is left out. It's still in the list to add.

## 152. A tighter stats page

Ethan: the range pills on the site stats take too much room, especially on desktop; picking dates should open to the week before, not the month; and the refresh button should be an icon.

- The nine pills are one bar in a glass track: Today, 7d, 14d, 30d, 90d, 6m, 1y, All, and a calendar for picking dates. It's one row on a phone too, where the pills took three. The chart's own choices (group, style, show) use the same bar.
- Picking dates starts with the last 7 days.
- Refresh is a round icon that turns while it loads.
- On desktop the title, the dates shown, the bar and refresh share one line, and the chart's totals sit beside its title, so the chart starts higher. The tiles no longer repeat the number of days.
- Also: the cursor in the trip boxes was cut off at the start of the box, which had no room beside the text. It has some now.

## 153. Trips start from your location

Ethan: "Start near me" should say your location, and a trip should start there by default unless location is off.

- The From box says Your location by itself when the map knows where you are, or when the browser already allows it. It never asks for permission on its own; Use my location does, and shows only while the start is somewhere else.
- The drive is still worked out from the nearest town, named in the note under the form, so your exact spot stays on your device. The directions start from wherever you are, as before.
- Once you've been in the From box, or a trip is up, your location doesn't change it.
- Turned around, a trip ends at that town, by name.
- Fixed: a town searched for on the map filled in the start. It's the destination, as meant in plan 121.

## 154. Trips through flat country find roads

Ethan: Shreveport to Texarkana, Dallas or Austin showed nothing, even with 3 hours to spare.

- **Why:** a road had to score 65, and each was worth only so many minutes (about 9 for a 3 mile road at 70), however much time there was to spare. Around Shreveport little scores 65, and every road that did cost more than that. More time on the slider changed nothing.
- **Now:** roads count from a score of 55. The minutes a road is worth go up with the time to spare, to four times as many from 2 hours. When fewer than three are worth it, the next best fill in, if they cost no more than an hour to spare would allow. With plenty of time, a longer and better road is picked before a short one that costs next to nothing.
- Checked on real roads and driving times: those three, Knoxville to Asheville, Little Rock to Fayetteville and Wichita to Topeka. In the hills the good roads still come first.

## 166. An alert when the site is busy

Ethan: tell me when the site is getting a lot of traffic.

- Every five minutes the database looks at the visits counted so far this hour. At 30 or more, and at least three times a usual hour (the last seven days' average), the admin gets a notification: how many, since when, what's usual, and the place that sent the most when it sent five or more (apps that hide it can't be named).
- Then it stays quiet for 12 hours, unless the site gets twice as busy as it said. On December's real counts that makes about one alert per spike.
- It reads the counts the stats page already shows. Nothing new is kept about visitors, and the admin's own visits were never counted.

## 167. The visit counter leaves out bots

Ethan asked how to bring more people to the site. Checking the numbers first showed most of the counted visits weren't people: the counter had no bot filter.

- **What was found:** Supabase's request logs (kept one day) for December 26: of 173 counted visits, 137 were Google's crawlers reading the site for search, 10 were automated browsers and one an AI crawler. About 12 more passed for normal browsers but came from cloud servers. Around a dozen looked like people. The week of December 21 (about 1,930 new visitors) can't be split the same way, since those logs are gone. Its Reddit visits (102) are the part we can name.
- **Now:** browsers that call themselves a crawler, or say a program is driving them, aren't counted, on our counter or Vercel's. A visit counts at the first touch, mouse move, wheel or key, or after 10 seconds with the page on screen, so crawlers that pass for a normal browser and leave don't count either. Someone who leaves sooner without touching anything isn't counted.
- The busy-site alert (166) reads the same counts, so it stops hearing crawlers too.
- Old counts stay as they were: nothing in them says which were bots.

### Would more reference tracks change the scores? (checked 2026-12-26, nothing changed)

Ethan asked if five tracks are enough. 14 more road courses went through the same model (Watkins Glen, Road America, VIR, Mid-Ohio, Sebring, Portland and others; five of them came out at a different length than published, and leaving those out gives the same answer). All 104,417 driver's roads were scored again with the new average:

- Overall goes up about 1 point and Twisty about 2 or 3. The order barely moves (rank correlation 0.9997), and about 24 of each state's top 25 stay.
- With the average level held where it is, no road's Overall moves more than about 1.3 points. The tracks only set where 70 sits; every road is measured by the same three numbers.
- The mix of cornering, braking and direction changes (60/25/15) matters more: a different mix changes about 3 of each state's top 25. It was chosen by judgment, so member ratings are the way to check it.

## 168. City pages: best roads near each city

Ethan asked for ways to bring more people to the site, then for this one. People search "best driving roads near Asheville"; the site had one page per state.

- **Which cities.** 287 places in all 50 states and DC (pipeline/tables/cities.json), chosen once by scripts/pick_cities.py: the biggest cities, then towns people travel to for the roads (a list by hand), then other cities, then the small towns with the most great roads next door. A place is left out when it has few good roads (Miami), is a suburb of a bigger one, or its list would mostly repeat a neighbor's. The file is kept, so an address doesn't disappear when scores change.
- **City centers.** OpenStreetMap's point for each city of 50,000 or more. The Census point is the middle of the city limits: San Francisco's is 34 miles out at sea and Anchorage's 20 miles off.
- **The list.** 20 driver's roads (one stretch of each), within 35 miles when 20 there score 80 or more, else 50 (70 or more), else 75. A mile of driving costs 0.2 points when picking; the page then ranks by Overall. Below it, up to five roads with a name people know (plan 113) that didn't make it. `python -m pipeline cities` writes public/data/us/cities.json; `tiles` and `nicknames` run it too.
- **The page** (/best-driving-roads/<state>/<city>). Built with the site and the same for everyone: a few sentences from its own numbers, a small drawing of where the roads are, the list with miles and direction, and the nearest other cities. Flat places say so. "Open the map near ..." starts the map there (`/#near=`, read once and never sent anywhere). Each has its own title, description, share card, and lists for search engines, and is in the sitemap. State pages link to their cities. Visits count as state pages.

## 169. Search puts towns where they are

Searching San Francisco opened the map 34 miles out at sea. Place search used the Census point for every town, which is the middle of its limits: San Francisco's take in islands and water, Anchorage's (20 miles off) mountains, and many western cities' empty desert.

- Towns of 5,000 people or more now use OpenStreetMap's point for them, which mappers put downtown: 4,818 moved, 214 of them more than 3 miles and 62 more than 5. A point is used only for one town of the same name, within 40 miles, and not when the two counts of its people are far apart. Smaller towns, and the ones with no point, keep the Census one.
- `python scripts/build_places.py --downtowns` does it to the file as it is; a full build does it too. The trip page's towns, "nearest town", and the city pages' maps read the same file.

## 170. Street addresses in the map's search

Ethan: people tend to search roads with the house number in front. Find where that address is, or ignore the number? Both, because many addresses are on streets the map doesn't have.

- "505 travis st shreveport la" is read as a number, a street and a town, with or without commas, a ZIP code, an apartment or "USA" at the end (`readAddress` in lib/roadSearch.ts). Before, only an address with commas and no ZIP code worked.
- An address with a town, state or ZIP code gets a "Find ..." row first. Picking it looks the address up the way the trip page does (plan 151: our server, then the Census Bureau, nothing kept), moves the map there and measures from it. Nothing is sent before that. The road it's on is listed under it when we have that road, then the town.
- With no town, the number is ignored and roads with that name are listed. If there are none, the list asks for the town and state.
- 875 roads really start with a number ("33 Mile Loop Road"), so those come before roads that only match without it.

## 171. National Parks stand out, mountain peaks step back

Ethan: lots of good roads are in and around national parks, so they should be easy to find, and peaks should matter less.

- The National Parks themselves get their own fill and edge, in the color the map style already uses for park names. The fill fades as you zoom in. On satellite only the edge shows.
- Their names show from zoom 5.5 (was 9), as "Zion" with "National Park" small under it, and win over every other landmark. Other park names are as before. The tiles have no parks when the whole country is in view.
- Redwood National and State Parks was sorted as a state park; now it's a National Park.
- Peaks: the big ones from zoom 10.5 (was 8), the rest from 13 (was 11), volcanoes from 9 (was 7), all smaller and fainter.

## 172. More posted speed limits: what's out there (looked into 2026-12-28, not built)

73% of driver's roads (75,471 of 103,139) have an estimated limit, and another 6% are partly estimated. Every state's public map servers were searched, and about 90 of our roads with a posted limit and 90 without were looked up in each good layer.

| State | Source | Roads without a posted limit it covers | Agrees within 5 mph where we have a posted one |
|---|---|---|---|
| North Carolina | NCDOT speed limits (ordinances, and the legal 55 or 35 where there's none) | 96% | 88% |
| Ohio | ODOT road inventory, without its 25s | about 94% | about 82% |
| Virginia | VDOT, September 2026. Needs VDOT's permission, like its pavement survey | 94% | 94% |
| South Carolina | SCDOT sign inventory 2021 | 56% | 88% |
| Tennessee | TDOT road geometrics, read by crews driving the roads | 42% | 88% |
| West Virginia | WVDOH signs | 41% | 96% |
| Maine | MaineDOT | 26% | 95% |
| Pennsylvania | PennDOT, without its 25s, which look like a placeholder | about 22% | about 85% |
| Missouri | MoDOT signs, state roads only | 17% | 88% |

- The posted limits they were checked against partly come from the same states' federal reports, so the agreement is somewhat flattering. Check Ohio against its approved speed zones before using it.
- North Carolina's limits run 11 mph over our estimates: a state road there with no sign is 55 by law. Show those as the legal limit, not as posted.
- Not usable: Arizona (no redistribution), Maryland (partly modeled), Idaho and Kansas (911 maps: thin or don't agree well), New York, Kentucky, Washington, Colorado and Arkansas (nothing new on county roads). Texas stays internal.
- For the rest (Mississippi, Alabama, Georgia, Wisconsin, Texas): federal fatal crash records (FARS, public domain) give the posted limit and the spot, on every kind of road in every state. Not tested: about 34 MB a year to download.

## 176. One-way dirt roads, and Virginia's own data (2026-12-29, for the January rebuild)

Ethan: add the one-way dirt roads too. The same day VDOT answered his email: "Yes, the data is publicly shared and you're welcome to use it."

**One-way dirt roads.** One-way streets are left out because city pairs would show twice; a dirt track isn't one of a pair, so it stays (`pipeline/chains.py`). It still has to pass plan 175's tests, so the one-way trails in off-road parks stay out.

- A road with a one-way part is saved the way you drive it: `start` is where you go in, and the climb, elevation profile and score sections are turned round to match. If its parts point at each other it's left out.
- Its page has a "One-way" chip, and directions only start from that end. A day route never drives it backwards and has no button to flip it.
- Death Valley, Joshua Tree and around: one more road, Geology Tour Road's 6.1 mile loop. Few others carry a one-way tag in the whole country.

**Virginia's pavement ratings** are on (`[pavement_surveys]`). On today's 6,097 driver's roads in Virginia, 894 have measured pavement; the state's survey adds 3,987 (1,951 good, 1,091 fair, 945 poor), 80% in all. The 945 leave the list as rough: 15% of it. VDOT calls 560 of them very poor. Its "poor" line isn't too strict: on roads measured both ways, federal roughness is worse still.

**Virginia's speed limits** are on (`[state_limits]`), but only part of the file. Each piece says where its limit came from, and they don't agree equally well with limits posted in OpenStreetMap:

| Source in the file | Roads checked | Within 5 mph |
|---|---|---|
| Speed zone records (SPS) | 231 | 93% |
| Roadway records (RNS) | 193 | 95% |
| Third party | 25 | 76% |
| Manual | 22 | 73% |
| Crash data | 13 | 46% |
| No source given | 8 | 12% |

Only the first two are used. They give a full limit to 594 of the 4,265 driver's roads with an estimated or partly estimated one, and part of one to 876. The whole file would have covered about 2,900, which is what plan 172's 94% counted. Its 55s are shown as the state default, and so are 25s in towns.

Virginia hasn't been built in full with this: its map file comes down with the rebuild.

## 178. Heavy traffic and constant stops lower the score (2026-12-29)

A Reddit comment: traffic is "a total blocker", and RM 1431 near Austin (22,804 vehicles a day, three lights) scored 53. Flow and Quiet together are 16% of Overall, too little to show it.

- **Traffic:** from 15,000 vehicles a day the whole score drops, down to 60% of it at 30,000. Only where there's a count (43% of driver's roads); the rest are mostly small roads.
- **Stops:** lights and stop signs, not counting one at each end, from 0.25 a mile down to 60% at 1.5 a mile.
- **Not Flow:** tried first. On mountain roads a low Flow mostly means small side roads, and it would have dropped Pine Road (NC) from 81 to 55 for nothing.
- Done when the states are merged (`pipeline/busy.py`), so it needed no rebuild. The road keeps the share as `busy`, for scoring a stretch in the app. Roads scored on request follow it too.

## 177. Other names, town names and the road each end meets (2026-12-29, for the January rebuild)

Three things plans 113 and 120 set aside for this rebuild, because they need the map files read again.

- **Other names in the search.** The map's own `alt_name`, `loc_name` and `old_name`, when one covers at least a third of the road, up to three. The names files carry them as an eighth item. A road found that way shows the name you typed with its map name under it, like a nickname.
- **Town names** with two languages keep the first ("Cherokee").
- **The road each end meets** (`meets`): the closest named road within 400 m of the end, a numbered one first. It shows under each end's button in Get directions ("From the west end, at AR 7").

## 174. Low traffic sort

Two people on Reddit asked about traffic the same day, one because a road near them is always busy. Ethan: add the sort. (173 is on the January branch.)

- **Sort: Low traffic**, after Elevation. Each road's vehicles a day from the federal data (FHWA HPMS), by step: under 500, 1,000, 2,000, 4,000, 8,000, then more. Within a step the best roads come first, by the list's own score. By the bare count, dull roads with 20 a day came before great ones with 200, and on the road those feel the same.
- Roads with no count go last and show "?". 49% of driver's roads have one, very uneven by state: nearly all in Virginia, Georgia, Pennsylvania and Louisiana, 23% in North Carolina, 11% in Kentucky, 2% in Minnesota.
- The row and the phone's pills show cars a day in place of Twisty while it's on.
- **Data.** The map's small squares, the blocks and the top lists now carry `traffic` when there's a count (`_short` in pipeline/tiles.py); before, only the full squares had it. The December files got it added in place, with nothing else changed. Publish the squares before the app, or every road shows "?".
- Scores don't change. Traffic is still 4% of Overall.

## 179. The January 2027 rebuild (2026-12-29 to 30)

- 306,637 roads (215,878 before) and 189,658 driver's roads (103,139), most of the new ones between 1 and 1.9 miles. Driver's roads with measured pavement: 33,552 (9,329). With a posted limit all the way: 41,489 (21,301).
- 10,801 roads score lower for heavy traffic or constant stops (plan 178). RM 1431 near Austin went from 54 to 42.
- The aerial photos of 7,568 new roads took about 18 hours, because the government's photo service was slow. Plan a night for it whenever a rebuild adds roads.
- The check of the exports stopped the merge over limits nobody has: 300 and 302 mph typed in OpenStreetMap, and 80 and 85 on six signs in West Virginia's survey. The build now skips limits over 80 from the map and over 75 from signs or, off the highways, from federal data.
- The published files leave out what the app never reads, about 100 MB. With the films and cameras the data repo is 990 MB of GitHub Pages' 1 GB: move the films somewhere else before the next rebuild adds roads.
- Titus Canyon Road is 22.4 miles; the last 2 miles or so in Nevada are outside California's build.

## 180. Just out for a drive: a loop back home (2026-12-30)

Asked for on r/ClaudeAI: no destination, only the time there is and how far out to go.

- On /trip, a blank To makes it a loop. Total time (1 to 8 h) and How far out (10 to 100 miles) take the place of Time to spare. No new button.
- `lib/loop.ts` picks up to 28 driver's roads of 45 or more within reach, half of them from each side of home in turn. It asks for one table of times, and puts together the loop with the most good road that fits. Driving home the way it came counts against a loop.
- One table and one or two routes for each loop, the same as a trip. A change to the time reuses the table when the roads near home are the same.
- Up to six roads. A loop has no share link (those need two towns); Add to day route has its own.
- With your location, a loop starts and ends at the nearest town, as trips do: the exact spot is never sent.

## 181. The films get their own repo (2026-12-30)

- The road data repo was 994 MB of GitHub Pages' 1 GB, and 213 MB of that was the four films. They now live in ethanmanco/sunday-line-films, on GitHub Pages too, which has 1 GB of its own. It's the same host, so playback, seeking and the app's early connection work as before.
- The About page (`lib/config.ts`) and `/demo` (`public/demo/index.html`) use the new address. `publish_cells.py` no longer carries films from one release to the next.
- Order: films up and playing first, then the app, then the old copies come out of the road data repo.
- A new film goes in that repo under the same name. Its old versions stay in the repo's history, so start the history over when it gets big.

## 182. Ready for a busy day (2026-12-31)

A check before posting on Hacker News found two things to fix.

- **Roads that didn't load say so.** When GitHub Pages refused the road files (a faked 429), Asheville showed 6 roads of 2,072 and no message. Now the map shows "Some roads didn't load" with Try again, where the Tonight pill goes, and the list says it in place of a wrong count. It goes away once the missing squares arrive. It also tries again as the map moves, or when the connection comes back.
- The zoomed-out map's tiles count too. MapLibre 6.22 never asks again for a failed tile when a source reloads (`setTiles`), so `retryFar` names the missing ones with `refreshTiles`.
- **Fewer requests.** Next.js loaded the page behind every link in the top bar, twice or more each: 11 of the 61 requests a first visit made. `HoverLink` waits for the mouse or a finger. A first visit is about 50 now. Vercel's free plan includes a million a month.

## 183. The map styles again: no two alike (2027-01-01)

Ethan: some are redundant, Dusk looks like Golden Hour, and Moonlight isn't interesting. Over flat land around Shreveport, Dusk, Relief and Golden Hour were nearly the same grey: what set them apart was all in the hills. He picked from prototypes drawn in the real app over Shreveport, the Smokies, Tahoe and Utah. Nine styles now, not ten.

- **Golden Hour** is plum land with sunset-colored water, his pick after looking twice, with the red of the first try eased back a quarter. Brown and honey ones were tried, and a slate one was Dusk again on flat land.
- **Night and Moonlight are one, Night:** black land, silver water and ridges, steel roads. Lit-up towns looked patchy, because OpenStreetMap has only some neighborhoods drawn. A device that had Moonlight shows Night. Night now loads the hills, which it didn't before.
- **Relief and Trail Map are colored by height** (MapLibre's `color-relief`, from the elevation tiles the hills already use). Relief goes from teal lowlands to slate and pale peaks, Trail Map from green to cream to white. Rust and tan mountains were tried: the orange roads sank into them.
- **Road Atlas** is on yellowed paper; it was Daylight's twin. **Daylight** is white with grey freeways, since yellow ones read as scored roads. **First Snow** has dark winter water. **Dusk** and **Soft Neon** are a little brighter.
- **Low-scoring roads are lifted on dark maps,** and the legend follows each style's colors. Badges are unchanged.

## 184. The From and To boxes on the trip page (2027-01-01)

Ethan: they look a little weird, maybe the text. The hint was as bold as typed text and the same color as the labels, so an empty box looked filled in, and the labels beside the boxes pushed them out of line with the buttons and sliders. Now From, Stop and To sit inside their boxes, the boxes are full width, and the hint is light. Tapping the label still opens the keyboard.

## 185. Relief keeps its heights when you zoom out (2027-01-01)

Ethan: make the layers visible for a bit more when zooming out. They faded from zoom 6 and were gone at 5, about one state. Relief and Trail Map now keep the height colors and hills to zoom 3, the whole country, and they're gone at 2.25. The other styles' hills still stop at 5: this far out they barely show, and cost a download. Switching styles moves the hills' starting zoom too.

## 186. Golden Hour's first red, and a softer Night (2027-01-01)

Ethan: go back to the original, redder Golden Hour; Night is very contrasty around Shreveport, and its interstates and water are almost the same color. Golden Hour has the exact land, water, road and label colors of the first try, without the quarter step toward apricot from plan 183, and the app's panels follow. Night's land is blue-black rather than pure black, its water a deep moonlit blue rather than bright silver, and its roads plain grey, so nothing grey-blue is a road.

## 187. The demo page caught up (2027-01-01)

Ethan: refresh the demo page (before Show HN). It had the December 22 roads and the old map styles.

- **Roads:** 189,658 driver's roads, up from 103,139, from the January update, with nicknames (Tail of the Dragon). `scripts/build_demo.py` makes the files from `public/data/us`, so it's one command after a rebuild. Each point is stored as a step from the last, so the map's file is a little smaller than before with 84% more roads. Names come one state at a time (Texas, the biggest, is 658 KB before compression) in place of one 5.6 MB file.
- **Pictures:** ten map looks, not eleven, and the phone shows the current road page: the Dragon at 79 with its pavement measured, cameras, and today's directions buttons.
- **Look:** the zoomed-out map is dimmer per road, since twice the roads washed the Appalachians out to white, and on a wide screen the road card no longer covers Alaska's label.
- The film on the page is the December one, so it still shows the old map looks.

## 188. Relief's high country turns gold (2027-01-01)

Ethan: the green going into the yellow looks great, but the higher elevations look a little off. Above about 1,300 meters the land went from warm green to slate purple, which covered most of Colorado and Utah. It now goes on through olive and dry gold to stone and cream peaks, kept muted so the orange roads still stand out. Below 800 meters nothing changed.

## 189. Relief in the high cities (2027-01-01)

Ethan: Denver looks really off. The towns' half-clear teal was made for low green land. Denver sits on the gold, so its mapped neighborhoods were teal and the unmapped gaps brown, with teal streets on top. Relief no longer colors towns, and its smaller roads are a see-through pale grey that suits any land. The high plains stay green to about 1,600 meters, then olive, gold at 2,600 and pale above, so Denver and Salt Lake City are green at the foot of gold mountains.

## 190. Road Atlas: a green edge, not dots (2027-01-01)

Ethan: the green dots next to the good roads look weird where they overlap, and look like a trail to walk by the road. The dots were a line pushed to one side of roads scoring 70 or more, so they folded over themselves in tight curves. Those roads now have a thin green edge on both sides, drawn under the road, which can't fold or come away from it.

## 191. No "0 ft" mountain gaps (2027-01-01)

Old Field Gap, Yellowhammer Gap and Bearpen Gap near the Dragon said "0 ft". Their height in the map data is exactly 0, which means it was never filled in. Peaks and gaps with a height of 0 now show only their name; heights below sea level still show.

## 192. Road pages search engines can follow (2027-01-01)

Ethan: anything more for indexing and SEO? Road pages were dead ends: nothing linked onward, and 951 of the 1,832 in the sitemap weren't linked from any state or city page.

- **More good roads nearby:** the last card on a road's own page links the three closest and three best roads within 60 miles, then its city's and state's lists. They're in the page as the server sends it. A road opened by tapping the map doesn't have the card: its neighbors are on the map. Of the 951, all but about 49 now have a link.
- **Only listed roads:** the links go only to the 6,046 roads the home, state and city lists show, which are also the sitemap's. So a crawler following links never walks all 306,637 roads, which would use up the free server time.
- **Titles and descriptions:** the title has the state, and the description is a sentence that says when the speed limit is a guess. `lib/roadPage.ts`.
- **Sitemap:** every listed road and the trip page, and the road data's date on the pages made from it. The home page gives search engines the site's name, and road pages say where they sit (state, then road).
