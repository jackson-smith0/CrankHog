# Training levels and power skills: design and plan

Riders see the levels as **training levels**. The code keeps the name it was built under: `core/progression/`, `rideScores`, `progressionData`.

## After merging 1.5.0
- Ray's 1.5.0 took Dexie v7 for cloud sync's `syncState`, so `rideScores` is v8 (`db/db-v8.test.ts`).
- `rideScores` is in `LOCAL_ONLY_TABLES` (`cloud/data-sync.ts`): every device rebuilds it, so it never syncs.
- A ride that sync brings before its streams waits while the first sync pass of the session is still to finish (signed in, no pass finished or failed). After that, a ride with power and no streams gets a row with no score, marked `noStreams`, and is scored again if its streams turn up. The scoring hook watches the stream count and each finished pass.

## Context
The rider wants levels per training zone and a power skills chart. The idea is to see, zone by zone, how much harder work they can now handle, and what kind of rider they are. The idea was inspired by TrainerRoad's progression levels and Strava's power skills chart; neither publishes its formulas, so everything below is CrankHog's own, and so are the names riders see.

Requirements:
- Each ride is scored for the time spent in each power band.
- After each ride, the 7 levels (1–10) update.
- The power skills radar shows best W/kg across 12 durations.
- Both live **in the existing Fitness tab** (no new nav item), with compact versions on Home.

Decisions made with the user:
- The radar rings use W/kg rider standards (Allen/Coggan power profile), so the profile gains a `sex` field.
- Library workouts get a level and a difficulty label too.
- Every real ride with power counts: workouts, free rides, routes and FIT imports. Simulated rides are excluded.
- Levels decay after 14 days without a ride that keeps them up.

Every formula below is built on facts the code already has:
- Each `RideSummary` carries its FTP snapshot, `powerZonesS` and `mmp`.
- The `mmp` already includes all 12 radar durations.
- 1 Hz streams are in `rideStreams`.

Branch: `claude/epic-allen-hk768i`. First commit: this design as `docs/superpowers/specs/2026-12-01-progression-levels-design.md`.

## Core model (`src/core/progression/`, pure TS, tests beside each file)
Named `progression/` because `core/journeys/progress.ts` already exists.

### `bands.ts`: seven categories, non-overlapping, as fractions of FTP

| Category | Band | Colour token |
|---|---|---|
| Endurance | 0.56–0.76 | z2 |
| Tempo | 0.76–0.88 | z3 |
| Sweet spot | 0.88–0.95 | z4 |
| Threshold | 0.95–1.06 | z4 |
| VO2 max | 1.06–1.21 | z5 |
| Anaerobic | 1.21–1.51 | z6 |
| Sprint | ≥1.51 | z7 |

- The shared edges come from `COGGAN_POWER` (`core/metrics/zones.ts`); only the 0.88 and 0.95 splits are new. These match the AI import prompt (`core/ai/prompts.ts:110`).
- Sweet spot and threshold share z4, so their bars are always labelled.
- Remove the dead `SWEET_SPOT` / `sweetSpot()` (zones.ts:149, used only by `zones.test.ts:89-95`), so there is one definition of sweet spot.

### `score.ts`: `scoreEffort(fractions: readonly Sample[]) → RideScore`, plus `SCORER_VERSION`
For each category:
1. Smooth with a centred rolling mean of W seconds; nulls are skipped, and the result is null when less than half the window is valid.
2. Mark efforts where the smoothed value is ≥ lo.
3. Merge dips of up to `dip` seconds. A run of nulls longer than 5 s always breaks an effort.
4. Group efforts into sets when the gap is ≤ min(Gset, ρ·previous effort). For each set:
   - T_on = time on;
   - f = T_on ÷ set span;
   - I = mean raw fraction, capped at hi, so harder work also counts toward lower bands.
5. Drop sets with T_on < Dmin.

Scoring:
- e = T_on·(T_on/Dref)^β · (0.9 + 0.2·clamp((I−lo)/(hi−lo))) · f^γ
- w_rec = 1 + α·max(0, 1 − (R/T_on)/r0), where R is the gap to the next set.
- E = Σ e·w_rec
- L = E/E1 when E < E1; otherwise 1 + 3.6·ln(E/E1), clamped to 10.

Endurance and sprint are scored differently:
- **Endurance:** gaps of up to 5 min are merged (builtin recoveries sit at 55 %). E = Σ T_on·w_int·min(1, T_on/1800)^0.5, and L = E/1800 (about 2 levels per steady hour).
- **Sprint:** E = Σ min(D, 20)·clamp(I/1.51, 1, 2).

Also returned:
- seconds in each band from the raw 1 s values, plus `belowS`. This is the time-in-zone contribution shown to the rider.
- sprint count and peak;
- E per category.

| Category | W | dip | Gset/ρ | Dmin | Dref | β | γ | α/r0 | E1 |
|---|---|---|---|---|---|---|---|---|---|
| Tempo | 30 | 20 | 120/1 | 300 | 1800 | .6 | .5 | .2/.5 | 850 |
| Sweet spot | 30 | 15 | 120/1 | 180 | 1200 | .6 | .5 | .2/.5 | 800 |
| Threshold | 30 | 15 | 240/1 | 120 | 1200 | .6 | .5 | .2/.5 | 675 |
| VO2 max | 5 | 5 | 60/1.5 | 30 | 180 | .5 | .5 | .2/1.5 | 560 |
| Anaerobic | 3 | 3 | 30/1 | 15 | 60 | .3 | .5 | .3/4 | 185 |
| Sprint | 1 | 2 | – | 5 | – | – | – | – | 50 |
| Endurance | 60 | 120 | 300/∞ | 600 | linear | | | | 1800 s per level |

Expected results, worked out by hand; the calibration test confirms them:
- **Threshold:** 2×20 ≈ 5.5, 2×15 ≈ 3.9, 3×10 ≈ 3.0; synthetic 3×20 ≈ 7.0 and 60 min at 97.5 % ≈ 9.2.
- **Sweet spot:** 2×20 ≈ 5.0.
- **VO2 max:** 5×4 ≈ 4.5; Rønnestad ≈ 5.0.
- **Endurance:** 2 h ≈ 3.7; synthetic 5 h ≈ 10.
- **Sprint:** 6×15s ≈ 4.1.
- **Recovery:** Recovery Spin scores 0 in every category.

### `workout-levels.ts`: `workoutLevels(workout | timeline, ftpW)`
- Reuses `compileWorkout` and the 1 Hz bin loop from `workoutStats` (`core/workout/stats.ts:59`).
- Free-ride seconds become null.
- Max-effort steps use a scoring-only table by length: ≤20 s → 2.0, ≤60 s → 1.6, ≤300 s → 1.2, ≤480 s → 1.11, ≤1200 s → 1.053, longer → 1.0. The existing 1.5 constant stays for TSS.
- Primary category: the hardest category whose level is at least (top level − 1) and above 0.25. Otherwise the workout is "Easy".

### `difficulty.ts`: label from the workout's primary level minus the rider's level (PL) in that category

| Gap | Label |
|---|---|
| ≤ 0 | Doable |
| ≤ 1 | Just right |
| ≤ 2 | Hard |
| ≤ 3 | Very hard |
| more than 3 | Too hard for now |

A workout with no primary category is labelled "Easy". The code's keys (`achievable`, `productive`…) are internal; only the labels are shown.

### `progression.ts`: replays history to compute levels
**`scoringFtp(ride, ftpHistory)`:**
- Use the ride's snapshot FTP if an FTP entry exists on or before the ride.
- Otherwise use the earliest entry, if it falls within 90 days after the ride.
- Otherwise return null. The ride is not counted, and the card says how many rides were left out. This stops the 200 W default from inflating levels.

**`foldProgression({ rides, scores, ftpHistory, now })`** replays everything in date order and returns the current levels, a daily history and each ride's contribution. Rules:
- **Start:** every category begins at 1.0.
- **Raise:** for a ride with L_r > PL, Δ = q·min(gap, max(1.2, gap/2)), capped at 2.5.
  - q = 0.5 if RPE ≥ 9 or `feel` ≤ 2, otherwise 1. RPE is entered later on ride detail, and the replay picks it up.
- **Missed workout:** −0.2 on the workout's primary category when its planned level was ≥ PL but the ride scored more than 1 below plan. The floor is 1. The UI says that riding at reduced intensity counts as missing.
- **FTP tests** (`kind === 'ftp-test'`) keep levels from decaying but never raise them.
- **FTP changes:** each level keeps the FTP it was earned at, F_earned (the scoring FTP of the ride that last moved it, or the FTP on the day it last slipped). It reads at any FTP F as PL' = 1 + (PL−1)·(F_earned/F)^p, clamped to 1–10.
  - So every FTP change rescales every level: a rise lowers it, a drop raises it. Going 275 → 240 → 260 W reads levels earned at 240 W lower at 260 W, and a typo that is corrected undoes itself.
  - Rescaling on read, not by rewriting the level, means a drop that pushes a level past 10 loses nothing when FTP comes back. Slipping and the missed-workout penalty work on that unclamped level too (at the FTP of the day), so the part above 10 survives them; only the level shown is held to 1–10.
  - A ride's own levels are compared with yours at the FTP it was scored at.
  - p: endurance 1, tempo 3, sweet spot 4, threshold 4, VO2 3, anaerobic 2, sprint 1.
  - Entries on the same day collapse to the last one.
- **Decay:** a ride scoring at least PL − 0.5 resets a 14-day grace period. After that, levels fall each day, with a floor of 1:
  - endurance .03, tempo .04, sweet spot .05, threshold .05, VO2 .07, anaerobic .07, sprint .05.
- Uses `dateKey`/`addDays` from `core/workout/schedule.ts`.

### `standards.ts` and `power-skills.ts`
- **Durations:** the 12 from the user's example:
  - sprint: 15 s, 30 s, 1 min;
  - attack: 2, 3, 5, 10 min;
  - climb: 15, 20, 30, 45, 60 min.
- **W/kg per ride:** each ride's `mmp` divided by that ride's weight snapshot. Best of the last 8 weeks against all time.
  - `skillsWeightKg` mirrors `scoringFtp`: the snapshot counts once the rider had set a weight; otherwise the first weight they set stands in if it came within 90 days; otherwise the ride is left out, because its snapshot is only the 75 kg default. The card asks for a weight until one is set, and says which rides that brings in: those from the last 90 days.
  - `updateProfile` no longer writes the 75 kg default into a new profile row, so choosing standards (or any other field) before a weight doesn't make one up. Rows older versions wrote that way still read as a set weight, and so do new ones a device still on 1.5.0 writes and syncs.
- **Tier:** 1–8, from the Allen & Coggan power-profile table (8 categories, untrained to world class; anchors at 5 s, 1 min, 5 min and FT ≈ 60 min). Each duration is interpolated on a log-duration scale, by sex.
- **Skill score:** the mean tier of its durations.
- **The table must come from a published copy:** *Training and Racing with a Power Meter*, with edition and page cited in a comment. Never from memory. If no verifiable copy can be found, stop and ask.
- **Tests:** values rise with category, fall with duration, and men ≥ women.

### `overview.ts`
A plain-language paragraph, following the pattern of `core/metrics/fitness-overview.ts`. It covers:
- the strongest and weakest category;
- what is about to start decaying;
- rider type from the shape of the skills radar (sprinter, puncheur, climber, all-rounder);
- for each category, built-in workouts that are just right (up to a level above yours).

### `calibration.test.ts`
- Scores every `BUILTIN_WORKOUTS` entry plus synthetic workouts (3×20, 60 min at threshold, 5 h endurance).
- Asserts the ranges above.
- Asserts orderings: more reps, longer intervals, shorter recoveries and higher intensity each score higher.
- Asserts the primary category matches a tag, except for the fun workouts, Pyramid and Market Crash.

### Other core edits
- `core/progression/ride-score.ts`: the cached row (`scoreRide`, `plannedLevels`, `isStale`). `finalizeRide` is unchanged (see below).
- `core/ai/athlete-context.ts`: an optional `progression` input, sent as a small `trainingLevels` key in `shape()` that fits every DETAIL tier: the levels, what is slipping, and the power skills tiers and rider type, with the standards table they come from. The athlete facts carry the profile's `sex` when it is set. The coach may see all of it, weight and sex included (Ray's decision, December 2026). The same context reaches Claude over MCP.

## Persistence (renderer, Dexie)
**`db/db.ts`:**
- `ProfileEntry.sex?: 'female' | 'male'`. It is not indexed, so no schema change is needed.
- `this.version(8).stores({ rideScores: 'rideId' })` with rows `{ rideId, version, ftpW, score | null, planned: Levels | null, noStreams? }` (v7 is cloud sync's `syncState`).
- It is a derived cache: no persisted key is renamed and no ride row is rewritten. Progression state itself is never stored; it is replayed live, like PMC and achievements.

**Scoring new rides (as built):**
- No save path writes a score. The scoring FTP depends on the FTP history, which `finalizeRide` doesn't see, so every ride, whether saved, recovered or imported, is scored by the backfill.
- The views that use levels call `ensureRideScores()` whenever the ride count or the FTP history changes, so a new ride counts within a moment of being saved.
- Simulated rides are scored as well (the replay skips them), so the screenshot tour's un-simulate trick still works.

**Backfill: new `db/progression.ts` with `ensureRideScores()`:**
- One shared promise.
- It picks rows that are missing, have an old version or were scored at a different FTP.
- Rides with no power get `score: null` without reading their streams.
- Rides with power and no streams get `score: null` and `noStreams: true`, unless cloud sync still has a pass to finish (then they wait). A `noStreams` row is scored again once streams for the ride exist.
- `progressionData` gives every ride with power a status (counted, no FTP, waiting, waiting for its streams, no streams, no power readings), so the card and the ride page say why a ride isn't counted.
- It works in chunks of 10 (one `bulkPut`, then `setTimeout(0)` to yield).
- It never runs during a ride.
- It reports progress: "Scoring past rides: n of N". A trigger with nothing to score reports nothing.

**Also in `db/progression.ts`:**
- `progressionState(now)`: `realRides(0)` + score rows + `ftpHistory()` → replay.
- `powerSkillsData()`: works from `RideSummary.mmp` alone.
- A hook in `db/use-progression.ts`.

**Clean-up:**
- `deleteRide` removes the score row.
- `restoreBackup` clears `rideScores` (`db/backup.ts:166`).
- `createBackup` leaves it out, because it lists tables one by one. `BACKUP_VERSION` is unchanged.

**New `db/db-v8.test.ts`**, following the `db-v6.test.ts` pattern:
- the upgrade from 1.5.0's v7;
- the backup leaves the table out;
- restore clears it;
- deleting a ride deletes its row;
- the backfill.

No IPC is needed, so `dev:web` and the iPhone build work unchanged.

## UI
**Fitness tab (`features/fitness/FitnessPage.tsx`):** new cards after `FitnessOverviewCard`; the page calls `ensureRideScores()` when it opens.
- **`ProgressionCard.tsx`:**
  - 7 labelled bars on a 0–10 scale, each value in `font-display`, with the change since 28 days ago;
  - "Based on N W FTP";
  - "Decays in N days" warnings;
  - level history as a uPlot chart showing one category at a time, switched with `ui/Segmented`;
  - recent contributions: the last 10 rides, with band time and level changes for each;
  - the overview paragraph.
- **`PowerSkillsCard.tsx`:**
  - The radar.
  - A tier for each skill ("Climb: Good").
  - A table of the 12 durations: W, W/kg, tier, 8 weeks against all time, and the date of each best.
  - If `sex` is unset, an inline Women's / Men's / Not set choice that writes it through `updateProfile`.
- **`LevelBars.tsx`:** compact bars shared with Home.
- **New `charts/SkillsRadar.tsx`:** hand-rolled SVG with a viewBox.
  - 8 rings drawn with `--color-line`.
  - Three skill arcs.
  - The 8-week polygon filled and the all-time polygon outlined, using the categorical `SLOT` colours from `FitnessPage.tsx:16`.
  - Text tokens for labels.
  - Our own look.
- The PageHeader subtitle also mentions levels.

**Home (`features/home/HomePage.tsx`):** a two-card row after "Your numbers": mini level bars and a mini radar, both linking to `/fitness`. Hidden until at least one ride has been scored (App Store demo mode has none).

**After a ride:**
- `features/ride/SavedRideCard.tsx`: this ride's level changes ("Threshold 3.3 → 3.9"). For simulated rides the existing line becomes "not counted in fitness or levels".
- `features/history/RideDetailPage.tsx`: a "This ride's levels" card after the Laps/Zones grid, showing each category's level and its band time.

**Workouts:**
- `workouts/library.ts` `describeWorkout` adds `levels` to `LibraryEntry`; it is already memoised per workout and FTP.
- `workouts/WorkoutCard.tsx` shows the chip "Threshold 5.2 · Just right" next to the tags. Not on FTP tests.
- `WorkoutDetailDialog.tsx` shows all 7 levels.
- `WorkoutsPage.tsx` passes the current levels down.

**Settings:** `features/settings/AthleteSection.tsx`, "Body & heart" section, gets a "Power standards" field: Women's, Men's or Not set. The weight field shows empty until a weight is set.

**Coach:** `ai/client.ts` `coachContext` passes the progression state in.

**Copy:** sentence case, no exclamation marks, theme tokens only (`docs/BRAND.md`).

## Commit sequence (`npm run check` green at each)
1. Design doc.
2. Bands and scorer; remove `SWEET_SPOT`.
3. Workout levels, the max-effort table, difficulty, and the calibration test.
4. `scoringFtp` and the replay.
5. Standards table with its citation, power skills, and the overview.
6. (Dropped: `finalizeRide` stays as it was; the backfill scores new rides.)
7. Dexie v8 (v7 is cloud sync's), `sex`, delete and restore, and the v8 test.
8. Backfill and read helpers.
9. Fitness cards and the radar.
10. Workout chip and detail dialog.
11. Saved-ride card and ride detail.
12. Home row and the Settings field.
13. Coach context.
14. E2E and screenshot.

Then push and open a draft PR.

## Verification
- **`npm run check`:** tsc, eslint import boundaries and vitest, including the calibration test, the replay, power skills, standards monotonicity and the v8 migration.
- **New `tests/e2e/fitness.spec.ts`:**
  - Seed `freegaz` IndexedDB the way `history.spec.ts` does: an FTP entry and one ride with streams of 2×20 at 97.5 % of 250 W.
  - Open Fitness: threshold is above 1 and a contributions row appears.
  - Choose Men: the radar renders.
  - Rides with no streams don't crash the page.
  - Home shows the compact row.
  - Run with `npm run e2e -- --trace off`.
- **Screenshots:** add a `fitness` shot to `tests/screenshots/capture.spec.ts` after `home`.
- **By eye in `npm run dev:web`:** look at Fitness, Home, the Workouts chips and the Settings field in both themes and at phone width.

## Risks to watch
- **Backfill:** about 10–25 s once for 1,000 rides. It yields between chunks; move it to a worker only if profiling shows jank.
- **Tags and scored category can disagree** (Pyramid, Market Crash). The scored primary category is shown, not the tag.
- **Standards table:** this is published numeric data in a public repo. Cite it, and mention it in the PR so Ray can confirm.
