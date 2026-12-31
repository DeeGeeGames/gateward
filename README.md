# Gateward

[Play Gateward](https://gateward.deegeegames.com/), a browser-only reverse tower
defense game. Scout the blockade, fit your ark and choose which ships will
hold formation and which will fly out to destroy enemy batteries.

## The Last Crossing

The main voyage takes 4,000 people from Ember Station to Meridian Gate. Cross
Cinder Reach, The Pale and The Crown in **12 passages** covering 23.04 km.
That gives nine minutes of travel at normal speed, plus as much planning time
as you want. Choose **Standard** or **Veteran**. Veteran has tougher enemies,
more reserves and less automatic recovery.

- **Plot a course.** Eight forks offer detours for supplies, repairs, rescues or
  one of two mutually exclusive fleet upgrades. The chart number fixes the
  encounter layout. Revisit the chart with **M** before launch. Only a safe
  arrival earns the chosen reward. Answer all five calls to bring home 10,780.
- **Fit the fleet.** Choose a starting doctrine or Custom. The Guns tab can
  refit a whole ship or one side of the ark at full trade-in value. Matching
  guns keep their upgrades. Use Formation to build or swap ships. Place them
  in gold salvage lanes for 140 salvage per lane, or away from red plasma.
- **Send a strike.** Each armed formation ship can destroy one charging
  battery per passage. **A** sends P1 and **D** sends P2. Select any ship on
  the strike panel by mouse, touch or controller. The chart lists firing times.
  Formation previews flight times from the proposed station. The countdown
  in combat is time to impact. Ships that cannot arrive in time stay home.
- **Defend the ark.** Guns fire automatically. Select a target to focus
  eligible guns. **P** prioritizes the next gate lock. A live lock costs up to
  340 shield and hull at the crossing. **Q** triggers Aegis for five seconds,
  reducing battery, lock, surge and plasma damage by 80%. **X** spends 100 shield to
  increase firing rate by 80% for eight seconds, once per passage. Use the
  on-screen buttons for all these commands on touch or controller.
- **Recover and adapt.** Standard grants 175 salvage and up to 80 hull at each
  refit. Veteran grants 140 and up to 45. Check Supplies for an extra package
  and a report of losses and gun activity. Review the route and manifest on
  arrival or defeat. Retry the same chart or start a fresh one.

Each fitting stop is saved on the current browser origin in
`gateward.voyage.v1.checkpoint`. Leaving mid-passage resumes at its last
fitting. Victory or defeat retires the checkpoint and updates
`gateward.voyage.v1.archive`. When another tab changes a checkpoint the older
tab can keep playing with saving suspended. Short operations have separate
records and leave a saved voyage in place. If a checkpoint cannot be read,
the title warns you before replacing it. A failed save leaves the previous
checkpoint in place and shows a warning in the chart and fitting view.

## Passage rules

Start with **650 salvage**, a 1200-hull ark and two frigates. A starting
doctrine spends part of this budget on preinstalled weapons.
Scout the next passage in the Fit drawer, choose weapons and formation, then
press **Launch passage**. At least one fitted gun is required. Building freezes
all simulation time, travel, income, repairs, recharge and cooldowns. No enemies
spawn until explicit launch.

In The Last Crossing, Long Wake and Iron Crossing, fixed lances target the ark
and flak batteries lock onto the nearest live formation ship, or the ark if none
are left. When a ship sorties it stops defending its arc and flies above incoming
fire, plasma and salvage. Fast corvettes can reach distant targets, while slower
cruisers carry four guns that go quiet on a strike. Use the quick Arm button to
fit a flak gun to an unarmed ship for 75 salvage. Weapons still trade at full value.

The shortest operation, **Kepler**, is a gunnery drill with three **45-second**
combat passages and no strike orders.

1. **Port battery** introduces forward and flank coverage against port armor and a wide fighter screen.
2. **Crossfire** brings three bombers to port and two armored ships to starboard. Players can shift a frigate toward the bombers or invest in the ark’s broadside guns.
3. **Gate approach** brings a flagship, armored escort, four bombers and two fighters.

Defenders enter in forward formations; capital ships maneuver into attack positions while fighters and bombers intercept the convoy.
The convoy automatically travels each route at a fixed cruise speed
(about 42.67 m/s). Four reactor units are reserved for cruise and cannot be transferred; engine damage cannot stall it. The remaining six units can be split between weapons and shields. Weapons,
shields and subsystem damage retain their existing combat effects. Passage
completion depends on surviving the bounded travel period, not killing every
hostile. Survivors and projectiles are left behind at the exit. The next defense
never deploys during fitting. A disabled convoy ship or a lost escort at any
point makes the crossing an arrival with losses, even if a refit restores the
chassis. Zero ark hull ends the crossing, including at the exit.

Short operations grant **200 salvage and up to 120 hull** at each refit.
All mounts, engine, sensors and generator regain full integrity; platform chassis
recover to full hull for free. Destroyed platform weapons remain lost. Existing
shield charge and cooldowns carry over and freeze during fitting. No passive
salvage or kill-all bonus applies; kills still earn existing enemy salvage rewards.
Restart creates a fresh build, budget, platforms and passage sequence.

## Fitting and formation

The ark retains eight mounts: port 1–4 and starboard 5–8. Each platform has two
mounts: **P1 uses 9–10; P2 uses 11–12**. Select any mount in the Fit drawer or on
the battlefield. Fit flak (75), rail (115), beam (125) or missile (135); upgrade
twice with the existing 80% / 120% base-price upgrade costs. Selling during
fitting refunds **100% of the weapon and upgrades**. Fitting, selling, upgrading
and formation changes are rejected during combat, pause and loss of focus.

Choose a position on the six-slot inner or eight-slot middle ring in Fit. Slots hold
one platform each. Select **Move / swap ship**, preview a destination and confirm.
Confirming an occupied destination **swaps the occupants**, preserving
their identities, weapons and upgrades. The platforms follow fixed ark-relative
stations automatically. Inner and middle rings offer different coverage and exposure. Their guns face
outward from that station with **120° arcs**, while ark guns face their flank.
Real origins, range, target eligibility and arcs use these positions. Select a
gun to see coverage; the selected platform chassis is highlighted. Guns turn
before firing. Rail ignores armor, flak favors fighters, missiles provide splash,
and beams deal sustained instant damage reduced by armor.

Starting frigates have **240 hull**; additional corvettes, frigates and cruisers have
160, 240 and 400 hull, and one, two and four mounts respectively. New hulls cost
120, 220 and 380 salvage before weapons. Platforms have no shield or combat repair. Hostiles may aim
at a platform closer than the ark; nearby escorts retain their existing targeting
precedence. Incoming rounds collide with platform chassis. At zero hull all its
guns are destroyed without refund and stop firing; the chassis recovers at the
next build phase but replacement weapons cost salvage. A port rail platform and
aft flak platform are one plausible first build; ark flank guns and other weapon
choices remain useful. Balance and feel are provisional.

## Controls and secondary systems

Open **Settings & credits** on the title screen to adjust sound and display
before departure. These controls are also available while paused.

Mouse/touch: click a ship or turret to follow its ship; turret clicks still open
the fitting actions. Choose **Move / swap** and select a station on the map
or in Formation. Check reach and lane exposure before confirming the move.
Selecting a mount in the Fit drawer keeps the scout view in place.
Focus changes ease across while preserving orbit and zoom;
reduced motion skips the transition. Fleet also selects ships by keyboard or
controller, including docked fighters. Use Fit to select mounts, buy/sell/upgrade,
choose formation and launch. Left-drag, right-drag or touch-drag orbits; wheel or
pinch zooms. Reset view restores the camera and follows the ark.
Keyboard arrows, Tab/Shift-Tab and Enter operate every build and formation
control; 1–8 select ark mounts. All twelve mounts have accessible named buttons.
Space pauses; Escape cancels placement, closes the drawer, then pauses.
N cycles visible targets and then restores automatic targeting.
T opens radar. C opens escort coverage. Q activates Aegis; E assigns/releases a
hull repair crew; S does the same for sensors; I opens interdiction placement.

On a **standard controller**, move with the D-pad or left stick. Press A to
select and B to go back. View steps through controls in sequence. Bumpers
switch modes on the title screen and cycle fitting sections and systems with
the drawer open. With the drawer closed during a blockade, LB sends P1 and RB
sends P2 when a strike is available. Y toggles the last drawer. Start pauses. The right stick scrolls an open
panel. Left and right adjust sliders and lists. Press **X** to launch from
fitting or select Launch passage. A newly connected/refocused pad must release
held buttons before issuing commands. Disconnecting the active controller
pauses a live passage. During combat, press **X** for Aegis.
On a voyage, click the left stick to focus a gate lock or the right stick to
activate Overdrive.

Escorts, radar coverage, reactor transfers, shields, repair crews, priority
selection, Aegis and interdiction remain optional tools in their existing drawers.
The core convoy automatically travels and fires without these orders. Four crews
can repair ark hull and equipment during combat. They cannot repair formation
ships. On blockade passages all crews share 240 points of hull plating.
Assigning more crews speeds repairs. Plating replenishes at the next stop.
When enemies, reserves, projectiles and pending hazards are clear, **Cruise
to exit** accelerates the remaining passage. **Cruise to next battery** stops
a second before the next charging window. Press **V** or select the command
to start or stop cruising. Repairs, recharge and travel continue to use normal
simulation ticks, and the next passage starts at the player's chosen speed.
Pause, hidden document and focus loss suspend combat; restart and results keep
the existing lifecycle behavior. Sound, fullscreen and 2× speed remain in Menu.

## Validation and assumptions

ECSpresso 0.30.1 schedules bridge input, 60 Hz simulation ticks, passage
transitions and rendering. The simulation runs independently of the browser.
Three.js and the DOM display state and send orders. The convoy uses procedural turret visuals and distinct convoy
spacecraft, without new external assets. Legacy combat fixtures retain their original
rules so existing subsystem and weapon regression tests remain meaningful.

Run `bun install --frozen-lockfile`, then `bun run check`. Convoy tests protect
phase freezing, explicit launch, progression with surviving enemies and zero
engine power, purchasing/refunds, formation ownership/coverage, automatic fire,
platform loss/recovery and defeat precedence. Browser journeys and simulated
controller input do not establish physical controller/touch feel, hardware
performance, speaker output, balance or owner acceptance.

## Passage debriefs

The voyage chart opens at every stop. In short operations, Fit opens directly. Battery reports tally strikes, braced shots, direct hits, cancellations and fleet hull damage. A persistent
report records ark hull before and after combat, destroyed hostiles, combat salvage,
disabled platforms and lost weapons before automatic recovery occurs. Refit supply
and actual hull recovery are listed separately. Combat salvage counts kill rewards and recovered wreckage,
independent of spending on escorts during a passage. The final screen retains each
passage report, with optional ship-system statistics under an expandable section.

## Short operations and local records

Choose an operation before preparing the convoy. Kepler has three passages over
5.76 km; Long Wake has five over 9.60 km, alternating fighter screens, armored
columns and bomber corridors; Iron Crossing has six over 11.52 km and ends with
two flagships. Every operation starts with the same budget and two frigates.
Cruise speed, 45-second combat passages and refit rules remain consistent.

All operations are available immediately. Each operation records intact arrivals,
arrivals with losses, destroyed arks and best surviving ark hull on the current
device using the `gateward.operation.v1.*` namespace. Earlier records retain
their arrival totals and best hull. Those arrivals have unknown loss history.
Missing, corrupt or unavailable storage does not prevent play. Retry keeps
the chosen operation; the results screen also returns to operation selection.

## First crossing and controls

The title screen offers three optional **starting doctrines** purchased from
the normal budget. Balanced screen costs 505, Iron broadside costs 610,
and Forward spearhead costs 590. Custom starts with the original blank convoy.
A doctrine is only applied to an untouched initial fitting state; it cannot
silently replace a customized build. Every purchased weapon retains normal full
refit refunds. During fitting, scout symbols mark enemy starting positions on
the battlefield beside the selected gun's firing arc. They rotate with the view.
Mint rings identify targets in reach at launch, before the enemies move. In
Formation, the rings show the combined reach of the selected ship's guns at
its proposed station. The scout names threats and suggests a fitting choice.

Each surviving nonfinal passage also offers **one optional support package**.
Choose up to 100 extra ark hull, 80 more salvage, or a full shield recharge. A choice
is available only during that refit and expires on launch. Full hull/shields
cannot consume a repair/recharge choice. Reports record the actual additional
supplies separately.

Gateward uses detailed convoy hull silhouettes, procedural planetary backdrops,
phase-specific presentation, and an original adaptive Web Audio score. An arrival
with losses has its own quieter score and descending three-note cue. Music and
effects have separate levels in Menu; mute and reduced-motion preferences persist
under `gateward.preferences.v1`. Browser audio begins only after user input and
stops on pause, focus loss, hidden document, or teardown. Sound settings remain
usable if storage or audio is unavailable. No third-party music/assets are added.

Additional controls: **F** toggles fitting; **L** launches a fitted convoy. Standard
controllers use the **right stick** to orbit, **RT/LT** to zoom, and D-pad left/right
to adjust selected volume sliders. Camera input is disabled inside menus, radar,
inspectors and contextual actions; sticks/triggers must return to neutral before
camera control resumes. Mouse orbit remains available on the exposed battlefield
beside a drawer. Restarting or abandoning an unsaved run requires a second activation.
Use Save & exit to leave a voyage with a checkpoint.

Passage reports also retain **weapon activity** for every gun fitted at departure,
including weapons later destroyed. Projectile weapons report actual shots fired;
beams report seconds firing. Guns that never fire record what kept them idle,
including time with no contact in range and time with nearby contacts outside
their firing arc. The default Forward spearhead doctrine brings the
opening guns into action early; Balanced, Broadside and Custom remain available.

## Standalone development and hosting

Run `bun install --frozen-lockfile`, then `bun run check`. Use `bun run dev`
for development or `bun run preview` after building. `PORT` defaults to 3000.
GitHub Pages deploys `dist/` from protected `master` after checks pass.
The custom domain is `gateward.deegeegames.com`.

Extracted from DeeGeeGames/playground at commit
`826ad22ea048d596d3ff7355403dde73130a477d`. Gameplay, assets, tests and
persistence keys are preserved. Browser storage is origin-scoped: existing
records and preferences on experiments.deegeegames.com do not automatically
transfer to the new domain. No cross-origin save transfer is implemented.
