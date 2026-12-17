# LiftCAD — Heavy-Lift Multirotor Designer

A browser-based multirotor design tool for several industries: heavy lift and logistics, inspection,
surveillance and public safety, agriculture, mapping and media. It covers 8 kg inspection quads up to
~500 kg payload / ~1.6 t MTOW cargo lifters: choose an
airframe and rotor size, get a compatible set of components suggested, see
physics-based lift / endurance / structural results, a parametric 3D model, and a
regional bill of materials with links to shops.

## Run it

```bash
python serve.py          # opens http://localhost:8765
python serve.py 9000     # other port;  add --no-browser to skip opening a tab
```

No build step and no internet connection are needed at runtime. Three.js is vendored in `vendor/three`.
ES modules need HTTP, so opening `index.html` directly from disk will not work.

## Workflow

0. **Start from a template** (*Templates* button, or *File → New from template*; shown on first start):
   19 industry presets (including a wind-turbine blade inspector, a blade-repair drone carrying
   < 30 kg of tool load, and hybrid, hydrogen and tethered drones), each with mission, equipment, propulsion, pack and structure, and KPIs
   evaluated live in your region. Change anything to make your own variation. The status bar keeps the link
   to the template, and the template card shows your variation's Δ AUW, endurance and cost. Deep link: `#template=agri-40`.
1. **Mission**: payload, target hover time, required thrust/weight (2.0 recommended
   for heavy-lift), usable capacity, altitude and temperature (these drive air density), and cruise speed.
   **Mission equipment** (gimbals, LiDAR, spray/spread systems, winch, cargo hooks, parachutes, searchlight,
   loudspeaker, companion computer, LTE, Remote ID) adds mass, continuous power draw and drag, and is
   checked against its rating (parachute vs MTOW, hook vs load, tank vs liquid payload). The suggestion
   engine re-rates a parachute to the final AUW.
2. **Airframe**: Quad X, Hexa X, Octo X, Y6, or X8 / X12 / X16 coaxial, plus the rotor diameter (22–80").
   Geometry (arm length, wheelbase, hub) follows from rotor size and tip clearance.
3. **Suggest build**: enumerates every compatible motor/prop/ESC/battery
   combination for that rotor size: series stacking up to 16 packs (chosen nearest the
   motor's design voltage, e.g. 7× 24S = 168S ≈ 620 V for EMRAX HV) and 1–16 in parallel,
   with at most 64 packs in total. It sizes the arm tube structurally, sizes landing
   gear, plates and power module from AUW and current, evaluates everything with
   the full model, and ranks the feasible builds (balanced / cost / endurance /
   mass). If nothing meets the T/W requirement, it says so and shows the closest builds.
4. **Change any part**: click a component. The picker ranks every library part by
   compatibility with your design and shows Δ AUW / Δ endurance / T/W / Δ cost if you swap
   it in. Dependent parts are auto-adapted: an integrated motor locks its prop and
   ESC and requires its tube Ø, an ESC is resized to the current, the pack series count is matched to the voltage (keeping the module count),
   the battery is swapped when no series count fits, and landing gear and power module follow the AUW and current.
5. **Region** (EU default · NA · Asia): switches currency, price basis and vendor
   links in the library and BOM.
6. **Export**: BOM CSV, project JSON, STL (Z-up, mm), PNG, printable documentation pack, share link.
7. **Mission** tab: plan a real operation with the drone on a satellite or OpenStreetMap map (below).
8. **Compare and optimise**:
   - **Compare** (top bar, or *File → Pin design for comparison*) puts the current design next to up to
     3 pinned designs: snapshots, templates or builds pinned from *Suggest build*.
     - Every column is evaluated live, with differences to a chosen baseline and the best value per row marked.
     - The current mission is re-planned with every drone.
     - Power vs airspeed and endurance vs payload curves are overlaid.
     - *Make current* swaps a pinned design in without losing the current one.
   - *Suggest build* has two extra controls:
     - **Trade-offs** shows every feasible build as cost (or AUW) against hover endurance, with the Pareto front.
     - **Airframe: All airframes** searches every configuration with the mission and equipment fixed.
       It shows a motor-out column and Δ against your design. *Variations…* on each template card does the same for that template.
   - **Operating envelope** (Performance tab): hover endurance and T/W over altitude × temperature,
     with cells below the required T/W flagged. It covers air density only; battery cold loss is not modelled.
   - Deep links: `#dialog=compare`, `#dialog=variations`, `&view2=trade`.
9. **Engineering and dynamics** (Phase 5):
   - **Dynamics** tab: 13 load cases (take-off, landing, hard and platform-edge landing, VRS descent, climb, sling pick-up, release, braking, gusts, turbulence, motor failure), replayed on the *Simulation* stage (details below).
   - **Structure** tab: centre of gravity, inertia and hover rotor-load imbalance in a top view.
     Battery (top plate / under hub, fore/aft) and payload fore/aft are adjustable, and *Auto-balance*
     brings the CoG over the hub. The 3D view shows the placement and a CoG marker.
   - **Performance** tab: motor and ESC temperatures (hover, full throttle, time to limit), noise drivers
     (tip Mach, blade-passing frequency, disc loading), and *Model parameters → Import CSV…* to calibrate
     the motor/prop pair from a thrust-stand log.

10. **Power source** (Phase 4, left panel below Components): *Battery*, *Hybrid* (generator + fuel),
    *H₂ fuel cell* (stack + cylinders) or *Tether* (air module + lifted cable). With a source the battery
    becomes a **buffer pack**. The Performance tab's *Power source & operating cost* section shows:
    - the endurance limit (fuel, buffer pack, or continuous on a tether);
    - source power against hover demand;
    - fuel or H₂ on board and the reserve if the source fails;
    - direct operating cost per flight hour by item;
    - turnaround, and flight hours per shift (battery sets and charger, refuel or cylinder swap). Energy prices are editable.

11. **Compliance** tab (Phase 6): EU SORA 2.5 pre-assessment or the US FAA pathway, design checklists,
    maintenance plan and cost of ownership. *File → Print documentation pack* prints a cover sheet plus every tab.
12. **Platform** (Phase 7, *File* menu): projects with revision history and team-folder sync, *Share & embed*
    (link, live iframe, static HTML card, Markdown), and *Library packs & review* (install community parts,
    contribute your own, review submissions, update prices; daily ECB exchange rate).

## Platform (js/platform.js, js/platformui.js, embed.html)

LiftCAD stays a static site: no server, no accounts. Everything below works from the browser,
a shared folder and the Git repository.

- **Library packs** (`library/packs/`, format in its README): versioned JSON bundles of parts, price
  updates and reviews, sealed with a SHA-256 of their content (any later edit shows as *modified*).
  Pack parts are tagged in the picker with their pack, version and review state. Built-in parts can be
  re-priced by a pack but never replaced. Packs can be disabled or removed; designs that used their
  parts fall back to library parts.
- **Contributing**: *Library packs & review → My parts* runs an automated review of each custom part
  against its library peers. It checks a size-normalised figure of merit (thrust per motor mass, A/g,
  g/in², Wh/kg by chemistry, price per kg thrust, voltage class), tip Mach and duplicates. You then export
  a pack and open a pull request. CI (`.github/workflows/validate-packs.yml`) runs
  `node tools/platform-test.mjs library/packs/*.json` (structure, seal, review, index entries).
- **Review**: a maintainer opens the submission, checks each part against its datasheet and approves or
  rejects it. The approval stores reviewer, date and the part's SHA-256, so a later change to the part
  voids it. The reviewer then saves the reviewed pack or installs the approved parts.
- **Prices**: any part with a unit price can get *Update price…* in the picker (entered in the region's
  currency, stored in USD with date and source). Updates show in the picker and the BOM header, and can
  be exported as a price pack. Live shop prices are not fetched: few shops offer an API and browsers
  block cross-site requests (CORS).
- **Exchange rate**: the EU price basis uses the daily ECB reference rate from the Frankfurter API
  (api.frankfurter.dev, no key), cached for 24 h. The static 0.93 is used offline and by the Node tools.
- **Projects** (*File → Projects & history*, *Save revision…*): each revision stores the design, KPIs
  (AUW, T/W, hover time, cost), author and note. History shows deltas per revision, a field-level
  diff and restore. Saving on top of an older revision, or two people saving in parallel, creates
  a branch; it is flagged until resolved. The status bar shows the open project, revision and unsaved state.
- **Team folder** (Chrome/Edge, File System Access API): pick any shared or synced folder (network drive,
  OneDrive, Dropbox…). Sync writes one `<name>.liftcad-project.json` per project and merges
  everyone's revisions by id. Other browsers exchange the same files with Export/Import.
- **Share & embed**: the link holds the whole design (nothing is uploaded), plus any custom or pack parts
  and updated prices it uses, so it opens on machines without them. `embed.html#d=…&theme=light|dark|auto`
  is a live card (KPIs, top view, check status) for iframes. A static HTML card (no script) and
  Markdown are offered for e-mail, wikis and pull requests. Links only work for others once the app is
  hosted, e.g. on GitHub Pages from this repository.
- `node tools/platform-test.mjs`: hashing, tamper detection, validation, composition, review, revisions,
  merge and branching, share links, embed escaping.

## Compliance (js/compliance.js, js/maintenance.js)

Indicative pre-design aid, not legal advice. The SORA tables are transcribed from the EASA AMC & GM to
Regulation (EU) 2019/947 (SORA 2.5, Annex to ED Decision 2025/018/R).

- **EU category**: open A3 (privately built, < 25 kg, VLOS, ≤ 120 m, no dropping), specific (SORA), or
  certified. Hints for STS-01/02 (need C5/C6) and PDRA-S01/S02.
- **SORA 2.5**:
  - Ground risk: the iGRC column comes from the tip-to-tip dimension and the maximum commanded speed. The model
    estimate can be overridden with a flight-controller speed limit, and the tab tells you when a lower limit
    would drop the column.
  - Mitigations: M1(A/B/C) floored at the controlled-ground-area value, then M2. A parachute in the equipment
    list is credited as M2 medium by default.
  - Air risk: initial ARC from the airspace encounter category (auto from height and population, or chosen),
    with the strategic reductions Annex C allows.
  - Then the SAIL, TMPR, containment robustness (Tables 8–13) and the 17 OSOs with their required
    robustness. Where LiftCAD holds evidence (maintenance plan, motor-out T/W, C2 link, flight controller,
    mission plan, gust tests), the OSO table points to it.
- **Volumes** (Annex A.5.2):
  - contingency volume for a multirotor stopping at 45°, or for a parachute;
  - ground risk buffer by the 1:1 rule, ballistic descent or parachute drift (opening time, descent rate, max wind);
  - adjacent area (3 min at max speed, 5–35 km).
- **Mission link**: with a mission plan, flight height and VLOS/BVLOS default from it.
- **US**: Part 107 below 55 lb, otherwise a 44807 exemption. Checklist of waivers and other rules:
  §§ 107.31 / 107.51 / 107.39, Part 137 for spraying, Remote ID (Part 89), LAANC, night lighting.
- **Maintenance plan** (OSO #03): tasks are generated from the parts, by area: airframe, propulsion,
  energy, avionics, parachute, spray system, generator / fuel cell / tether. Intervals in flight hours,
  cycles or months, with labour and parts cost (est.). Manufacturer instructions take precedence.
- **Cost of ownership**: depreciation (BOM less residual value), insurance, energy and wear (Performance tab),
  maintenance parts and labour, optional crew. Shown per flight hour, per year and over the service life.
- `node tools/compliance-test.mjs`: hand-checked SORA cases (exit 1 on failure), plus a summary of every template.

## Alternative power (js/power.js)

- **Hybrid**: generator mass from the datasheet. The fuel tank is estimated at 0.15 kg + 0.12 kg/L.
  Fuel density is 0.74 kg/L (gasoline) or 0.80 kg/L (Jet-A). Electrical energy = 95 % of fuel ÷ specific
  fuel consumption (g/kWh, from the vendor where published, else `est.`).
- **Hydrogen fuel cell**: stack + regulator + type-III/IV cylinders. H₂ mass comes from the vendor figure or the
  real-gas density at 15 °C. 92 % of it is usable, at a net system efficiency of about 50 % of LHV (est.).
- **Tether**: the drone lifts the air module and the full deployed cable (g/m × length). The ground supply
  is continuous at 92 % transmission efficiency, so hover is shown as ≥ 24 h.
- A DC/DC converter (≈ 0.12 kg/kW, 96 %) is added when the source output voltage does not match the pack.
- Endurance: when hover power is at or below the continuous rating, fuel or H₂ limits it. Above the rating,
  the buffer pack covers the deficit until it is empty.
- Checks warn above 90 % of the rating, and flag a backup reserve below 3 min (an error below 1.5 min).
  The planner rejects missions beyond the tether radius.
- *Suggest build* puts builds the source can sustain first, and picks the smallest buffer pack with ≥ 3 min reserve.
- Cost per flight hour (est.):
  - Battery: electricity, plus wear = pack price ÷ cycle life (LiPo ≈ 300, Li-ion ≈ 600, semi-solid ≈ 1000 cycles).
  - Hybrid: fuel, plus an overhaul reserve over the TBO.
  - Fuel cell: hydrogen, plus a stack reserve over its rated life.
  - Tether: ground electricity, plus cable wear.
- Not modelled: fuel burn-off making the drone lighter (conservative), and genset or fuel-cell transients.
- `node tools/power-test.mjs [templateId]` runs every source type on a template.

## Dynamics simulation: load cases (js/sim.js, js/simui.js, js/rotoraero.js)

A planar rigid-body model of the evaluated design in the pitch plane (wind on the nose) or the roll
plane (wind from the side). RK4 with a 2 ms step, about 50 ms per case. The **Dynamics** tab runs all
13 load cases in the background and shows them as one matrix (pass / marginal / fail, key result,
peak thrust, tilt). Click a row for its inputs, checks, KPIs and charts, and replay it on the
*Simulation* stage. The stage follows the drone and draws the ground or platform, the landing-gear
feet with their load, and the downwash while in ground effect.

| Group | Load case | What it checks | Source of the defaults |
|---|---|---|---|
| Take-off & landing | Take-off | spool-up, lift-off through the ground cushion, climb to 10 m at 1.5 m/s | PX4 MPC_TKO_SPEED |
| | Landing | 1.5 m/s descent to 10 m, then 0.5 m/s through the cushion; land detector, spool-down | ArduPilot LAND_SPEED |
| | Hard landing | contact at 2.54 m/s (or 3.11 m/s reserve); gear load against the limit, bounce | 14 CFR 27.725 / 27.727 |
| | Platform-edge landing | edge 0.25 m beyond the gear: asymmetric ground effect, tilt, slide-off | nacelle roof / deck |
| Vertical flight | Fast descent (VRS) | descent through the vortex-ring band, thrust loss and roughness, arrest | Johnson NASA TP-2005-213477 |
| | Fast climb & stop | thrust per rpm drops in climb, overshoot at the stop | blade-element theory |
| Payload | Sling pick-up | slack sling, snatch load, lift-off of the load | 14 CFR 27.865 (n = 2.5) |
| | Payload release | balloon and tilt after the release | |
| | Braking stop | 8 m/s to stop at 2.5 m/s²: tilt, overshoot, swing | PX4 MPC_ACC_HOR |
| Wind & failures | 1-cosine gust, Dryden turbulence, wind step, motor failure | position hold, saturation, swing, cable tension | MIL-F-8785C |

**Rotor thrust at a given rpm** (js/rotoraero.js), per rotor from its own air velocity:

- **Ground effect**: Kan et al. 2019, the multirotor model measured in flight
  (T<sub>IGE</sub>/T = (1 − 3R/25z)/(1 + 0.06(V/v<sub>h</sub>)³)). At the same rpm the gain is
  1/(1 − 0.12·R/z), for example +13 % at z = R. With a body between the rotors the wake fountain
  pushes the drone *up*, so a multirotor gains more than a single rotor. Only a bare rotor pair
  loses about 2–3 % at z ≈ 1.5R (Sánchez-Cuevas 2019). The washout above 1.2–2.2 v<sub>h</sub> of
  in-plane speed is an estimate. Cheeseman–Bennett (single rotor) can be chosen instead, or ground
  effect switched off.
- **Climb, descent and vortex ring state**: induced inflow from Johnson's empirical model, which
  fits wind-tunnel and flight data. Thrust at constant rpm follows blade-element theory, with blade
  pitch from the prop's P/D. In the vortex-ring band thrust drops and fluctuates (30 % peak by
  default, est.), and the effect fades near the ground.
- **Landing gear**: two spring-damper feet (25 mm static deflection, ζ = 0.3, μ = 0.5, limit 3 × W;
  all est. until you enter the gear data).
- **Controller**: cascaded PID like PX4/ArduPilot, with jerk-limited references, an attitude-rate
  limit, weight-on-gear logic, a land detector, and spool-up and spool-down.

**Validation**: `node tools/aero-validate.mjs` checks the models against the published data:

- Kan flight data within 2.4 %;
- Sánchez-Cuevas single-rotor test stand within 3 %;
- the inflow extremes of Johnson's model exactly;
- blade-element slope, zero-thrust point and implied solidity;
- the simulated gear impact against the exact damped-spring solution within 1 %.

`node tools/sim-test.mjs` runs every template through all load cases and checks the invariants:
equilibrium, lift-off in ground effect, touchdown speed, the land detector, and ground effect on/off.

**Not modelled**: yaw coupling, rotor-to-rotor wake interaction, real autopilot tuning, sensor
noise, and downwash on the sling load. Use the results to compare designs and conditions, then
confirm in flight test.

Sources:

- [Kan et al., RA-L 2019](https://par.nsf.gov/servlets/purl/10267925)
- [Carter et al., AIAA J. 2021](https://par.nsf.gov/servlets/purl/10181219)
- [Sánchez-Cuevas et al. 2019](https://zenodo.org/records/3647908/files/Multirotor%20aerodynamic%20effects%20close%20to%20obstacles-preprint.pdf)
- Cheeseman & Bennett, ARC R&M 3021 (1955)
- [Johnson, NASA TP-2005-213477](https://rotorcraft.arc.nasa.gov/Publications/files/Johnson%20AHS-SF2004.pdf)
- [14 CFR 27.725](https://www.law.cornell.edu/cfr/text/14/27.725), [27.727](https://www.law.cornell.edu/cfr/text/14/27.727), [27.865](https://www.law.cornell.edu/cfr/text/14/27.865)


## Mission planning (js/mission.js, js/missionui.js, js/services.js)

Open the **Mission** tab (the centre view switches to the map), or *Templates → Mission templates*.
Six mission templates use real sites from OpenStreetMap, each with its recommended drone:

| Mission | Site | Drone |
|---|---|---|
| Blade inspection, Vestas V112 (hub 84 m, Ø 112 m) | wind farm near Holstebro, DK | Wind turbine blade inspector |
| Leading-edge repair, 2 spots | same turbine | Wind turbine blade repair |
| Crop spraying, 15.5 ha at 20 L/ha | OSM farmland on Funen | Crop sprayer 40 L |
| Photogrammetry survey, 28 ha at 1.5 cm/px | OSM farmland on Funen | Photogrammetry & multispectral |
| Power-line inspection, 60 kV, 4.5 km | OSM power line on Funen | Corridor inspection |
| Island delivery, 10.7 km over water | Svendborg → Skarø | Long-range delivery 20 kg |

Deep links: `#mission=mis-blade-inspect` (with the recommended drone), add `&drone=current` to keep
your drone, `#dialog=missions`.

**Map tools.** Place search (Nominatim). *Find turbines* (OSM `generator:source=wind`, with hub height,
rotor diameter and model where mapped). *Place turbine*. *Pick OSM field* (the landuse polygon around the
click). *Draw area* / *Draw route*. *Place launch*. *Road access*: the nearest **public** road, excluding
motorways, private, agricultural and un-tagged service/track roads; the launch point goes 15 m off the
carriageway. Launch and turbine markers can be dragged. *Fetch live weather* (Open-Meteo) gives wind at
10 m and 100 m, gusts, temperature and ground elevation; *Apply to design* sets the design's air density.

**Planner.** The work becomes tasks:

- Turbine inspection: 3 blades × 4 sides × blade length at the inspection speed, with repositioning and blade changes.
- Repair: positioning plus contact work per spot.
- Spray / survey: boustrophedon lines clipped to the polygon, along its longest edge, with turns.
  - Spray: swath and L/ha set the line spacing and the liquid use.
  - Survey: GSD and side overlap from the camera's sensor give the height and spacing. A LiDAR uses its FOV.
- Route: the route legs.
- Delivery: the drop at B.

Tasks are scheduled into **battery sorties**. Each sortie climbs, transits with the wind triangle and
does as much work as fits. It keeps the energy to fly home and the reserve, and splits long tasks across sorties.

- **Power at every step:** the design's own model at the current mass (tank emptying, payload dropped)
  and airspeed (hover solution + forward-flight model).
- **Climb and descent:** climb power from momentum theory; descent at 85 %.
- **Wind:** a power law fitted to the 10 m / 100 m values. Station-keeping flies at the wind speed.
- **Transit:** at the best-range or cruise speed, faster into a headwind, at ≤ 40 m.

**Ground time** has editable typical values:

- setup and pack-up;
- turbine stop, yaw and blade lock, then restart;
- battery swaps and refills;
- data or cure checks.

The tab shows:

- time on site, flight time and sorties;
- a chronological time-allocation strip and a table;
- per-sortie battery use against the reserve line;
- mission KPIs:
  - turbine downtime and turbines per day;
  - ha/h, tank loads and battery sets for continuous spraying;
  - km/h for corridor work;
- issues: wind against the drone's capability, spray drift above 5 m/s, work above 120 m AGL, cold batteries, missing equipment.

The plan is saved with the design, its share link and the printed report.

Data: map data © OpenStreetMap contributors (ODbL); imagery © Esri, Maxar, Earthstar Geographics;
weather by Open-Meteo; geocoding by Nominatim. These services are free public APIs, and the
Overpass server is sometimes busy. The client rotates mirrors and backs off exponentially, as the
servers ask, and shows a retry note.

## Physics model (js/physics.js, js/design.js)

| Part | Model |
|---|---|
| Atmosphere | ISA pressure at altitude with actual temperature → ρ |
| Propeller | Static `T = Cₜρn²D⁴`, `P = Cₚρn³D⁵`. **Mejzlik props: Cₜ/Cₚ least-squares fitted to the manufacturer's thrust(rpm)/torque(rpm) polynomials** (45–100 % of the rpm limit). Others: Cₜ from pitch/diameter, Cₚ from figure of merit |
| Motor | DC-equivalent BLDC (KV, effective R, I₀) solved in closed form against prop torque. **Effective R is calibrated per motor so the model hits the datasheet max-thrust point**; KV is estimated where not published. Motors with published KV and phase resistance (EMRAX) use them directly and the max thrust is *computed* (marked "model"/*) |
| Drive limits | Prop rpm limit, motor max speed and peak torque (controller current limit) cap the operating point; the drive lowers its output voltage, and battery current follows from the duty cycle |
| Battery | Chemistry-specific OCV(SoC) curves (LiPo, LiHV, semi-solid, Li-ion) + pack resistance sag; the terminal voltage is solved robustly and voltage collapse (pack can't deliver the power) is reported as an error |
| Hover / endurance | Throttle solved for weight; endurance integrated over the discharge curve to the usable-capacity limit |
| Coaxial | Per-rotor thrust factor (default 0.86) + installed download factor (0.95) |
| Forward flight | Momentum theory (Glauert induced velocity, thrust tilted to balance drag) + profile power growth with advance ratio + flat-plate drag. Equivalent drag area 0.04·AUW^(2/3) m² (incl. rotor H-force, back-calculated from commercial heavy multirotors' max speed/tilt) + equipment drag; user override. Gives power vs airspeed, cruise endurance/range, best-endurance and best-range speed, and max speed (35° tilt / 90 % thrust). |
| Redundancy | Thrust after one rotor failure × a control-authority factor (coax 0.9, octo 0.88, hexa 0.78); quads flagged as non-redundant |
| Regulation | Indicative category per region: EU 2019/947 (Open A3 < 25 kg privately built, Specific/SORA above, Certified notes), US Part 107 / 44807 / Part 137, CAAC classes for Asia. Not legal advice |
| Arms | Cantilever bending SF at max thrust, tip deflection, Bredt torsion, 1st bending frequency vs rotor 1P/2P |
| Mass | Components + tube/plate geometry × density + clamps/mounts (scaling with motor mass) + wire sized by current + liquid-cooling loops + HV junction box (> 30S) + hardware allowance |
| Heavy-lift checks | ESC/inverter peak vs motor peak and continuous vs hover current · hover torque vs motor continuous torque (thermal) · prop restricted-rpm band (resonance) · tip Mach (warn 0.7, error 0.8) · coaxial pair units only on coaxial frames |

`node tools/validate-model.js` cross-checks the model against published figures.
It currently matches within about 5 % (e.g. MN1005 KV90 11.4 vs 11.5 g/W @ 3 kg; X9 Plus
7.4 g/W @ 12 kg vs 7.4–8.1 datasheet). The Mejzlik fits reproduce the tabulated max thrust within 1.5–2 % (e.g. 80×28: 241 vs 244.8 kgf at 2200 rpm).
`node tools/heavy-test.js 500 x12` runs the suggestion engine for a 500 kg payload (env `TW=1.6 ENDU=8` sets T/W and target minutes).

These are pre-design estimates. Validate the final propulsion choice with thrust-stand data.

## Heavy lift: what ~500 kg payload takes

The physics are unforgiving at this size: a 500 kg payload means about 1.1–1.3 t MTOW and
roughly **200–300 kW in hover** (about 4.5 g/W). With batteries that gives **about 5–9 min of hover**.
That is consistent with battery eVTOL multicopters of this class. Examples from the library (sea level, 20 °C):

| Frame | Propulsion | Battery | AUW | T/W | Hover | Endurance |
|---|---|---|---|---|---|---|
| X12 | 12× EMRAX 228 MV + Mejzlik 80×28, DTI HV-550 | 4×3 LiPo 24S2P modules (96S) | 1265 kg | 1.71 | 281 kW | 8.1 min |
| X16 | 16× EMRAX 228 HV + Mejzlik 80×28 | 7×2 LiPo 24S2P modules (168S, 620 V) | 1492 kg | 1.93 | 310 kW | 8.6 min |
| Octo X | 8× EMRAX 228 HV + Mejzlik 80×28 | 16×3 Tattu 6S (96S) | 1044 kg | 1.60 | 205 kW | 5.5 min |

T/W 2.0 at 500 kg is not reachable with this library; use T/W 1.6–1.8 (typical for heavy cargo
multirotors) or about 400 kg payload at T/W 2.0. These designs are HV systems (350–800 V):
the BOM adds an HV junction box (contactors, pre-charge, fuses, isolation monitoring) and
liquid-cooling loops, which need professional HV design.

## Component data (js/data/library.js, js/data/vendors.js)

Motors / integrated systems: Hobbywing X6 Plus G2, X8 G2, X9 Plus, X11 Plus, X13,
X13 G2, X15, X15 G2, H15MD and H15MD Plus coaxial pair units; T-Motor P60, MN1005, P80 III, U13 II, U15 II, U15XXL;
MAD M40C30 / M50C35; **EMRAX 188 / 208 / 228 MV and 228 HV** (combined-cooled; datasheet v1.7).
**Mejzlik 40", 48", 60", 70", 80" carbon props** (manufacturer thrust/torque data).
HV inverters from EMRAX's compatible-controller list (DTI HV-550, NXT W90 / E8160, EMSISO,
Cascadia CM200DX, Unitek), MAD AMPX and Hobbywing 24S ESCs, stackable 24S HV battery modules,
carbon tubes up to Ø150 mm, 8–12 mm plates, landing gear up to 2 t MTOW, 1000–2500 A HV current sensors.
Also matching T-Motor carbon props, ESCs, Tattu LiPo / semi-solid and DIY Li-ion packs,
roll-wrapped and pultruded carbon tubes, carbon plates, landing gear, Pixhawk/Cube
autopilots, GNSS, links and power modules.

- Values come from manufacturer datasheets where available. Anything estimated is
  listed in the item's `est` array and shown with an **est.** badge in the UI.
- Prices are indicative US street prices converted per region (EU × daily ECB rate × 1.2 VAT; Asia ×0.86 factory-direct).
- Vendor links are shop searches (or site-restricted searches), not deep product links, so they survive catalogue changes. Manufacturer pages are linked separately.
- Prices are dated: `LIBRARY_META` in `library.js` records the library version and price basis.
- **Custom parts**: *Library → + Custom part* (stored in the browser, included in
  suggestions, BOM and project files). To share them, export a library pack (see Platform).

## Project layout

```
index.html            app shell
css/app.css           theme
js/app.js             UI controller (panels, picker, suggest dialog, export)
js/design.js          design evaluation: geometry, mass, performance, structure, checks, BOM
js/physics.js         atmosphere, propeller, motor, battery models
js/recommend.js       build suggestion + compatibility ranking + auto-adaptation
js/viewer3d.js        Three.js parametric airframe, dimensions, STL/PNG export
js/charts.js          SVG charts
js/data/library.js    component library + airframe configs
js/data/vendors.js    regions, vendors, link builders
tools/validate-model.js  model vs datasheet check (incl. Mejzlik fits, EMRAX limits)
tools/heavy-test.js      suggestion-engine smoke test for heavy payloads
tools/build-templates.js regenerates js/data/templates.js (suggestion engine per template mission; --write)
tools/mission-test.mjs   plans every mission template with its drone (sorties, time allocation, issues)
js/data/templates.js     industry templates (frozen designs)
js/data/missions.js      mission templates (real OSM sites, road-access launch points)
js/mission.js            mission planner: tasks, sorties, wind, energy, time allocation
js/missionui.js          Leaflet map stage + Mission tab
js/services.js           Overpass (turbines, roads, fields), Nominatim, Open-Meteo
js/geo.js                geodesy, local frame, polygon area, lawnmower coverage
js/compare.js            design comparison (pinned designs, deltas, mission re-plan, overlaid curves)
js/engineering.js        mass properties / CoG / inertia / rotor loads, auto-balance, motor+ESC thermal, noise drivers
js/sim.js                load-case dynamics simulation (take-off, landing, VRS, payload, wind; planar rigid body, gear, sling, PID)
js/rotoraero.js          rotor aerodynamics: ground effect (Kan, Cheeseman–Bennett), Johnson VRS inflow, blade-element thrust
js/simui.js              Dynamics tab + animated Simulation stage
js/calib.js              thrust-stand CSV import and fit (C_T, C_P, KV, R)
tools/sim-test.mjs       runs every template through all 13 load cases and checks the invariants
tools/aero-validate.mjs  checks the rotor aerodynamics against published test and flight data
js/power.js              hybrid / fuel-cell / tether power systems, source endurance, turnaround and cost per flight hour
tools/power-test.mjs     battery, hybrid, fuel-cell and tether variants of a template
js/compliance.js         SORA 2.5 (iGRC, mitigations, ARC, SAIL, containment, OSOs, volumes), EU category, US FAA pathway
js/maintenance.js        maintenance plan and total cost of ownership
tools/compliance-test.mjs SORA table assertions + template summary
js/platform.js           library packs (hash, validation, composition), part review, project revisions/merge, FX, share links, embed text
js/platformui.js         packs & review, prices, projects / team folder, share & embed dialogs (browser storage)
embed.html, js/embed.js  embeddable live design card
library/packs/           published library packs + index.json (contribution guide in its README)
.github/workflows/       CI: pack validation, platform tests, model regression
tools/platform-test.mjs  platform logic tests; with pack files as arguments, validates them (CI)
vendor/leaflet/          Leaflet 1.9.4 (BSD-2)
ROADMAP.md               development plan
serve.py              local server
```

## Roadmap

See [ROADMAP.md](ROADMAP.md). The following phases are implemented:

- Phase 1: industry templates, mission equipment, forward flight, redundancy, regulatory hints.
- Phase 2: mission planning on real maps.
- Phase 3: comparison, Pareto trade-offs, variations across airframes, operating envelope.
- Phase 4: hybrid, hydrogen and tethered power; battery turnaround, cycle life and cost per flight hour.
- Phase 6: SORA 2.5 pre-assessment, EU/US checklists, maintenance plan, cost of ownership, documentation pack.
- Phase 5: gust and payload dynamics, mass properties and balance, thermal estimates, noise drivers, thrust-stand calibration.
- Phase 7: library packs with review, dated prices and live exchange rate, projects with revisions and team-folder sync, share links and embeds.

From Phase 5, full-frame vibration modes, STEP export and absolute noise dB are deferred.
