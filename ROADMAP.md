# LiftCAD development roadmap

Goal: grow LiftCAD from a heavy-lift sizing tool into a multirotor design tool for
several industries (heavy lift and logistics, inspection, surveillance and public safety,
agriculture, mapping and survey, media). Users should start from a proven
**industry template** and make their own variations, with the physics,
parts list and compliance hints adapting as they go.

Each industry judges a design on different numbers:

| Industry | What decides the design | What the tool must model |
|---|---|---|
| Heavy lift / logistics | payload × range, redundancy, safety | forward flight & range, motor-out, parachute/hook ratings |
| Inspection | flight time on station, sensor, close-range stability | sensor power/mass, slow-speed loiter, compact size |
| Surveillance / public safety | loiter time, sensor suite, quiet operation | best-endurance speed, payload power, noise (later) |
| Agriculture | ha per flight, tank volume, turnaround | spray/spread equipment, payload that empties during flight (later) |
| Mapping / survey | area per flight at a given GSD/overlap | cruise range, best-range speed, sensor |
| Media / cinema | camera package, smoothness, redundancy | heavy gimbal, coaxial redundancy |

---

## Phase 1: industry templates and mission realism *(done)*

| # | Feature | Why |
|---|---|---|
| 1.1 | **Mission-equipment library** (gimbals, LiDAR, multispectral, spray/spread systems, winch, cargo hooks, parachutes, searchlight, loudspeaker, companion computer, LTE, Remote ID). Each item has mass, power draw, drag area and ratings | Inspection/surveillance builds are defined by their sensors, not their payload kg |
| 1.2 | Equipment list on every design: mass, continuous power (it shortens endurance), drag, BOM lines, 3D placeholders, rating checks (parachute vs MTOW, hook/winch vs load, tank vs liquid payload) | Makes the templates realistic |
| 1.3 | **Forward-flight model**: momentum-theory induced power (Glauert) + profile power + flat-plate drag. Gives power vs airspeed, best-endurance and best-range speed, cruise endurance and range, max speed (tilt/thrust limited) | Surveillance loiters, mapping and delivery cruise: hover-only numbers undersell them |
| 1.4 | **Motor-out redundancy check**: T/W after a single rotor failure, per configuration | Heavy lift, media and flight over people |
| 1.5 | **Regulatory category hint** for the selected region (EU 2019/947 categories, US Part 107 / 44807, Asia note) | Every industry needs it, and the EU is the default |
| 1.6 | **Template gallery**: 12 presets across 6 industries with live-computed KPIs; *File → New from template*; the design keeps a reference to its template and shows its variations (Δ AUW, endurance, cost) | The fast start the user asked for |

## Phase 2: mission planning *(done)*

| # | Feature | Status |
|---|---|---|
| 2.1 | Mission engine: tasks → battery sorties with take-off/climb, transit (wind triangle), work, return, descent and reserve. Power from the design's own propulsion model at the actual mass and airspeed | done |
| 2.2 | Real maps (Leaflet + Esri imagery / OSM): search, draw area/route, pick an OSM field, find OSM wind turbines, draggable site and launch | done |
| 2.3 | Nearest **public road** access as the launch point (OSM, private, agricultural and motorway access excluded) | done |
| 2.4 | Live weather (Open-Meteo): wind 10 m / 100 m, gusts, temperature, elevation; wind shear power law; apply to the design's air density | done |
| 2.5 | Wind turbine blade inspection with a realistic time allocation (turbine stop, blades × sides, repositioning, data check, restart; turbines per day, downtime) | done |
| 2.6 | Blade repair (contact work per spot, cure and check), spraying (L/ha, swath, tank-limited sorties, refills, battery sets), survey (GSD → height and spacing), corridor, delivery | done |
| 2.7 | Mission templates (6 real sites) with a recommended drone; two new drone templates: blade inspector, blade repair (< 30 kg tool load) | done |

Possible later work:

- Gust margin from tilt authority.
- Terrain following from a DEM.
- Export of KML or mission files (QGroundControl `.plan` and MAVLink waypoints).
- Multi-turbine campaigns with routing between turbines.
- Airspace layers (geo-zones per EU U-space data).

## Phase 3: compare and optimise *(done)*

| # | Feature | Status |
|---|---|---|
| 3.1 | **Compare** up to 4 designs side by side: the current design plus 3 pinned designs (snapshots, templates or suggested builds). The comparison shows: | done |
| | – build, mass and cost, performance, redundancy, structure, checks and regulation; | |
| | – differences against a chosen baseline, at display precision; | |
| | – the best value per row; | |
| | – the current mission re-planned with every drone; | |
| | – overlaid power vs airspeed and endurance vs payload curves. | |
| 3.2 | *Make current* swaps a pinned design with the current one (nothing is lost). A *Differences only* filter is available. Pins are kept in the browser | done |
| 3.3 | **Trade-off view** in Suggest build: every feasible build (all pack sizes) as cost or AUW vs hover endurance. Includes: | done |
| | – the Pareto front and the endurance target; | |
| | – click-to-inspect; | |
| | – a Pareto table as the accessible table view; | |
| | – log scale when the spread is wide. | |
| 3.4 | **Variations**: the suggestion engine runs on all 7 airframes with the mission and equipment fixed. It shows a progress bar, at most 3 builds per airframe, a motor-out column, and Δ AUW, endurance and cost against the current design. Opens from each template card (*Variations…*) or with *Airframe: All airframes* | done |
| 3.5 | **Operating envelope** in Performance: hover endurance and T/W over altitude (0–3000 m) × temperature (−10…40 °C). Cells below the required T/W are flagged, and the design conditions are marked | done |

Possible later work:

- Cold-battery capacity derating in the envelope.
- Sensitivity to cost or mass assumptions.
- Multi-objective weights in the ranking.
- Running the variation search in a Web Worker.

## Phase 4: alternative power *(done)*

| # | Feature | Status |
|---|---|---|
| 4.1 | **Power source** choice: battery, hybrid generator + buffer pack, hydrogen fuel cell + cylinders, or tether. The library has 5 gensets (2.4–15 kW), 3 fuel-cell modules, 4 H₂ cylinders, 2 tether systems and 2 buffer packs. Datasheet values are linked, estimates are flagged | done |
| 4.2 | Source endurance (fuel / H₂ / buffer-pack limit), and the reserve if the source fails. A DC/DC converter is added when voltages differ. The power-source masses are placed in the CoG / inertia model and in 3D | done |
| 4.3 | Checks: buffer deficit, rating margin, backup reserve, the genset's MTOW class, tether length. The planner checks the tether radius | done |
| 4.4 | *Suggest build* is source-aware: sustained builds come first, with the smallest buffer pack that still gives ≥ 3 min reserve | done |
| 4.5 | **Operations**: battery sets, charger, swap and charge time, sets needed for non-stop flying, flight hours per shift; refuel or cylinder-swap turnaround | done |
| 4.6 | **Cost per flight hour**: energy, battery wear from cycle life, genset overhaul reserve, fuel-cell stack reserve, tether cable wear. Shown in the region's currency with editable prices | done |
| 4.7 | Templates: hybrid cargo 10 kg (8 kW turbine), hydrogen inspection (2.4 kW PEM), hybrid LiDAR survey (2.6 kW), tethered surveillance / telecom mast (3 kW) | done |

Deferred / known simplifications:

- Fuel burn-off is not modelled: the drone gets lighter as fuel burns, so the estimate is conservative.
- Turbine-generator sfc is estimated where the vendor gives none, and fuel-cell net efficiency is assumed to be 50 %.
- Genset and fuel-cell transient response (buffer sizing for gust and climb peaks) is not modelled.
- Battery capacity fade over life, and cold-weather loss.

## Phase 5: engineering depth *(done; three items deferred)*

| # | Feature | Status |
|---|---|---|
| 5.1 | **Gust and payload dynamics simulation** (Dynamics tab and Simulation stage). A planar rigid-body model of the design holding position in wind (pitch or roll plane). It includes: | done |
| | – per-rotor thrust lag and slew limit from rotor inertia, motor constants and torque headroom; | |
| | – airframe drag, rotor H-force, and the thrust change in vertical gusts; | |
| | – a slung payload on a tension-only elastic cable (slack and snatch loads), or a rigid payload; | |
| | – a cascaded PID position hold tuned from the rotor lag, with saturation, anti-windup and optional anti-sway feedback. | |
| 5.2 | Scenarios: 1-cosine gust (horizontal or vertical), Dryden turbulence (MIL-F-8785C low-altitude scales), wind step / shear front, and motor failure. Mean wind and gust amplitude default to the mission's weather. The run gives: | done |
| | – a pass / marginal / fail verdict with reasons; | |
| | – KPIs: position excursion, tilt, peak rotor thrust and saturation, swing, cable tension, recovery, power; | |
| | – charts with a shared time cursor; | |
| | – an animated side-view replay with wind particles, thrust arrows and trails. | |
| 5.2b | **Load cases** (13, in one matrix): take-off, landing, hard landing (14 CFR 27.725/727), platform-edge landing, fast descent through the vortex ring state, fast climb, sling pick-up (27.865), payload release, braking stop, plus the wind and failure cases. Thrust per rotor at a given rpm: ground effect (Kan 2019 multirotor flight data; Cheeseman–Bennett as an option), Johnson's VRS inflow model, and blade-element thrust in climb and descent. Spring-damper landing gear, take-off and land-detector logic. Checked against published data by `tools/aero-validate.mjs` | done |
| 5.3 | **Mass properties and balance** (Structure tab): lumped-mass CoG and inertia, a top view with rotor-load imbalance, battery top/under and fore/aft, payload fore/aft, **Auto-balance**. Battery and payload placement and a CoG marker in 3D. The suggestion engine auto-balances its builds | done |
| 5.4 | **Motor and ESC temperature** (Performance tab): hover and full-throttle steady state, and time to limit from hover. Uses datasheet winding resistance where available. A manufacturer's recommended load overrides the estimate | done |
| 5.5 | **Noise drivers**: tip speed and Mach class, blade-passing frequency, disc loading. There is no absolute dB figure, because no published model covers heavy lift | done |
| 5.6 | **Thrust-stand CSV calibration**: header auto-detection (Tyto/RCbenchmark and manufacturer sheets, units N/kgf/g/lbf, optical or electrical rpm). Fits C<sub>T</sub>, C<sub>P</sub>, KV and effective R, shows a fit chart and RMS, and is stored per motor/prop pair. Sanity checks catch unit errors | done |
| 5.7 | Full-frame vibration modes (arm 1st bending vs 1P/2P already exists) | deferred |
| 5.8 | STEP export (STL exists) | deferred: needs a B-rep kernel such as OpenCascade.js (~10 MB WASM) |
| 5.9 | Absolute noise level in dB(A) | deferred until a model validated for > 25 kg multirotors exists |

Possible later work:

- A 3-DoF / 6-DoF model with yaw coupling.
- Downwash load on sling payloads; rotor-to-rotor wake interaction.
- Landing-gear data in the component library (stroke, static deflection, limit load) in place of the estimate.
- Thermal limits in the simulation (motor temperature over the run).
- Gust envelopes: the largest gust that passes, per airframe.
- Running Variations through the gust test.

## Phase 6: compliance and operations *(done)*

| # | Feature | Status |
|---|---|---|
| 6.1 | **SORA 2.5 helper** (Compliance tab), with tables from EASA AMC1 Art. 11 (ED Decision 2025/018/R). It covers: | done |
| | – iGRC from dimension, speed and population; | |
| | – M1(A/B/C) with the controlled-area floor, then M2 (a parachute is credited automatically); | |
| | – initial ARC from the airspace encounter category, with the strategic reductions Annex C allows; | |
| | – SAIL, TMPR, containment (Tables 8–13), and the 17 OSOs with their required robustness and LiftCAD evidence. | |
| 6.2 | Contingency volume and ground risk buffer (1:1, ballistic, parachute drift) and the adjacent area, computed from the design (Annex A.5.2). Mission plans set the flight height and VLOS/BVLOS | done |
| 6.3 | EU category (open A3 / STS–PDRA hints / specific / certified) and a design checklist: MTOM, dimension, Remote ID, geofence, FTS, parachute rating, C2 loss, motor-out, C5/C6 speed items | done |
| 6.4 | US FAA pathway: Part 107 vs 44807 exemption, plus a waiver and rules checklist (BVLOS, altitude, speed, over people, Part 137, hazmat, Remote ID, LAANC, night) | done |
| 6.5 | **Maintenance plan** generated from the parts and power source (intervals, labour, parts) | done |
| 6.6 | **Cost of ownership**: depreciation, insurance, energy and wear, maintenance parts and labour, crew; per flight hour, per year and over the life | done |
| 6.7 | **Documentation pack**: printed cover sheet with key figures and the indicative category, then performance, structure, BOM, checks, compliance and mission | done |

Deferred / known simplifications:

- Population density and airspace are chosen by hand. A map layer for each (e.g. EASA static population
  density maps, national airspace data) would make them automatic.
- No critical-area (CAAT) calculation for non-standard columns, and no full Annex B/E evidence templates.
- The C-class checklist covers the design-relevant items only; verify against Reg. (EU) 2019/945.
- Countries outside the EU and US (e.g. UK CAA, CASA, CAAC, JCAB) are not covered.
- The US Part 108 BVLOS rule is shown as proposed. Re-check its status.

## Phase 7: platform *(done)*

Built without a server: the browser, a shared folder and the Git repository carry the data,
so LiftCAD can still be hosted as a static site (e.g. GitHub Pages).

| # | Feature | Status |
|---|---|---|
| 7.1 | **Versioned library**: `LIBRARY_META` (version, date, price basis); every part shows its source (built-in version / pack / custom) and price date in the picker | done |
| 7.2 | **Library packs**: versioned, SHA-256-sealed JSON bundles of parts, prices and reviews; install from file or from `library/packs/index.json`, enable/disable, export, remove | done |
| 7.3 | **Contributions with review**: automated plausibility review against library peers, pack export, pull request to `library/packs/`, CI validation, maintainer review (approve/reject tied to the part hash) | done |
| 7.4 | **Prices**: dated local price updates with source, price packs; daily ECB exchange rate (Frankfurter API, cached) for the EU price basis | done |
| 7.5 | **Team projects**: named projects with revisions (KPIs, author, note), deltas, field-level diff, restore, branch detection; team-folder sync (File System Access API) or project files | done |
| 7.6 | **Share & embed**: self-contained share links (carry custom/pack parts and updated prices), live embed card (`embed.html`), static HTML card, Markdown | done |

Deferred / known simplifications:

- No cloud backend or accounts: a team shares projects through a synced folder or files. Concurrent
  syncs merge by revision id (nothing is lost), but there is no locking and no real-time co-editing.
- Live shop prices are not fetched (no public shop APIs, and browsers block cross-site requests).
  A small server-side price scraper or distributor APIs (Octopart/Nexar, DigiKey, Mouser) would be needed.
- Reviews are signed by name and part hash, not cryptographically. Trust comes from the pull-request
  history of the repository.
- The team folder works in Chrome and Edge. Firefox and Safari use project-file export/import.
- Share links can get long with many custom parts (a warning shows above 8,000 characters). Compression
  could be added.
