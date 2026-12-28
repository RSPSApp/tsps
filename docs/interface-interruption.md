# What opening an interface interrupts

What live OSRS does to the player's walk, route, combat and skilling when a side-tab button
opens an interface. Sources: rsprox captures (recording ids and ticks below), checked across
348 worn-items clicks and about 2,400 clicks on other side-tab modals in revisions 223-230 (most
of them revision 227 Leagues V worlds), and a further 272 clicks in revisions 231-242. Ticks are the tick the server handled the click, which is
sometimes one tick after the packet's tick in the transcript.

Only normal-world recordings are sources for main-game behaviour here. A Leagues, Deadman or
Grid Master recording is marked "corroboration only", and where no normal-world recording shows
the behaviour, the line names what tsps rests on instead. Seven-digit ids such as 227/1000433
are submission ids: subtract 89967 for the revision 227 file name (227/910466).

## View equipment stats (worn-items 387:1): a full stop

On the open tick, live:

- **Walk:** stops, and the walk is cleared. It does not resume after close: the player stands
  until a new click. 238/01227 t514 (a minimap walk, closed by the next walk click at t516) and
  t805 (no step at t806, a new minimap click at t807). Leagues V, corroboration only:
  227/1000433 t11626, 227/1000226 t4713, 227/01751 t3614-3620, 227/01723 t11330; Leagues VI,
  corroboration only: 237/01171 t331.
- **Pending object or NPC route:** cancelled. In 228/00603 the player runs to the Varrock
  sewers tunnel (clicked t263) and reaches the tile beside it at t269. The screen opens at t270,
  the shortcut never runs, and the player clicks the tunnel again at t275. Leagues V, corroboration only: 227/1000561 t12352 (a rope); Leagues
  VI, corroboration only: 237/01107 t2052; Deadman, corroboration only: 241/1001440 t6213.
- **Face target and animation:** cleared. `sequence -1` and `spotanim -1` are sent on the open
  tick of all 77 distinct opens on normal worlds in the index (80 open clicks), even idle (224/01463 t659, 228/00603 t270,
  238/01227 t805). `face_pathingentity` null is recorded only in Leagues V (227/1000296 t5356,
  corroboration only); tsps clears the face target with the combat interaction
  (`Player.stopAction`).
- **Repeating skill:** stops. Recorded only in Leagues V (227/1000507 t226: mining's animation
  resets and no swing follows; corroboration only). tsps follows it because the open is the same
  full stop as a walk click (`Player.stopAction` calls `stopSkillable`).
- **`busy` varbit 12393:** set to 1 while the screen is open (238/01227 t805-807).

It is **refused** with "You cannot open the equip screen while in combat!" while the player is
fighting a living NPC, or being hit by one. The refusal interrupts nothing: the next swing lands
on its normal tick (233/00476 t1240-1241 refused between casts at t1238 and t1242; 238/01227
t480-481). Standing still while an NPC hits the player is refused too (238/01227 t455). Leagues
V, corroboration only: 227/1000539 t1780-1781, 227/1000194 t4761, 227/00080 t243-244; Leagues
VI, corroboration only: 238/01225 t235-238. The player is still refused while walking away from
an NPC that keeps hitting them; that is recorded only in Leagues V (227/1000539 t1775,
corroboration only), and tsps rests on its combat attacker window (below). After a kill, the
refusal lasts through the NPC's death animation, and the screen opens on the tick the NPC is
removed. In 240/1001355 the goblin beside the player takes its killing hit at t1963 and starts
dying at t1964; the Guide prices click at t1964 is refused, and the screen opens at t1969, the
tick the goblin is removed (Guide prices uses the same rule). Leagues V, corroboration only:
227/01885 t20818-20821 (the equip screen itself, refused while `abyssal_death` plays) and
227/1000296 t5356. tsps keeps
the killed NPC as the player's dying opponent until its death ends
(`Combat.noteDyingOpponent`, `CombatFactory.inLiveCombat`).

An NPC's hit closes the open screen server-side on the hit tick, and auto-retaliate swings that
same tick. This is recorded only in Leagues V (227/1000296 t5358, corroboration only); tsps
rests on `CombatFactory.executeHit`, which closes a `busy()` player's interface on a hit.

Mid-teleport, held by a loc's delay, or while dying, the click is dropped. An object clicked
from in reach on the same tick still runs, and the screen stays shut. A route with steps left is
cancelled instead. These are recorded only in Leagues V (corroboration only: 228/02229
t236-238, a passageway; 227/1000370 t25076-25080, dying; 227/1000561 t12352, the route); tsps
follows them (`inDelayedAction` in `WornItemsDelay.js`, shared by the three worn-items screens, and
`interactionDueNow` in `EquipmentStats.plugin.js`). A player just placed (a login, a teleport, a
respawn) is held on that tick only; the end of the tick clears it. Ours:
tsps also drops the click during a forced move such as a ditch jump, which is not recorded.

In tsps this is `Player.stopAction()`, which also ends every task keyed to the player, as a walk
click does, so a make-X loop (a fletching Make-All) stops too. Live's make-X case is not recorded.
It is called by `EquipmentStats.plugin.js`
(`openFromWornItems`). Ours: "being hit" uses the combat attacker window (8 ticks after an NPC's
hit, `Combat.ts`). Live's window after walking out of reach is not recorded.

Tests: `server/tests/interface-stop-action.test.cjs`.

## Guide prices (worn-items 387:3)

Refused with "You cannot open the price checker screen while in combat." while fighting
something alive, then opened on a later click once the fight was over (240/1001355 t1964
refused, t1969 opened). tsps uses the same in-combat rule as View equipment stats
(`CombatFactory.inLiveCombat`). No capture shows whether opening it stops a walk or a route.

During a delayed action the click is dropped without a word, as for the equipment stats: nothing
opened when all three buttons were pressed in the passageway's delay (228/02229 t238, Leagues V,
corroboration only). A scripted scene that holds the player counts, such as the knockout at Desert
Treasure II's vault door. The countdown of Last Man Standing does not: it only keeps the player on the
spot, and live answers other clicks (241/900122 t157 the autocast window, t765 gear). That check comes before the combat one, as it does for the stats. Guide prices
tells Items kept on death that it opened (`worn-items:screen-opened`), as the equipment stats do.

## Items kept on death (worn-items 387:5), refused

"Please finish what you're doing before opening this menu." with sound 2277, the screen stays shut
and the first one stays open, when Guide prices or the equipment stats open on the same tick, clicked
first (228/02246 t518 and t566: Guide prices opens), and during a delayed action (228/02229 t238,
Leagues V). All five recorded lines have this button on their tick. The other two buttons pressed
second never send it (228/02246 t811, t823 and t827 after Items kept; t510 the stats then Guide
prices). A tick later it opens. tsps follows this in `ItemsKeptOnDeath.plugin.js`.

Two recorded refusals are not followed, because no cause shows in the recordings: one as a bank
closed (236/911325 t4876: the click came with the bank open, and the bank shut) and one with no
visible cause (237/01084 t2326). Items kept on death still opens in those cases.

## Other side-tab interfaces (recorded, not yet changed here)

- **Items kept on death:** walking stops, but there is no `busy` and no animation reset. This
  rests on three recordings (224/01542 t109, 224/01440 t26288, 237/04030 t29).
- **Call follower:** walking continues, and it works during a delayed action. Both are recorded
  only in Leagues V (227/1000152 t4816 and 228/02229 t239, corroboration only); tsps does not
  change Call follower here.
- **Diary journal (`journalscroll`), CA overview:** each opens a main modal with `busy` 1. The
  diary still does in revision 237 (237/01102 t16149, Leagues VI, corroboration only). The
  Collection log did too in revision 227 (Leagues V, corroboration only). By
  revision 232 it opens as a `floater` overlay (232/03099, 241/1001409, 242/1001896),
  as tsps does.
  - A repeating skill pauses while one is open and resumes after close without a re-click.
    Recorded only in Leagues V (corroboration only): 227/00555 t24898-t24918 (karambwan
    fishing), 227/00562 t153-t177 (mining), 227/01757 t8544-t8548 (fishing, the diary). The
    first two cases were recorded while the Collection log was still a modal.
  - Walking depends on the layout. Recorded only in Leagues V (corroboration only):
    - Resizable-modern (`toplevel_pre_eoc`): the walk pauses and resumes on the close tick
      (227/00552 t12937-12940, 227/00100 t8867-8869).
    - Resizable-classic (`toplevel_osrs_stretch`): the walk goes on (227/1000342 t8963,
      227/1000285 t11778).
- **Quest journal, skill guide, All settings:** each opens as a `floater` overlay, not a modal,
  and does not set `busy`. Walking continues (226/01694 t5389; Leagues V, corroboration only:
  227/00067 t228, 227/00101 t8689). All settings refuses with "Please finish what you are doing
  before opening the settings menu." while another screen is open (229/00289 t110-111, with the
  house viewer open) and during a delayed action (228/02229, Leagues V, corroboration only).

## The player's teleport: a full stop as the cast starts

A teleport the player makes ends their route, their following, a make-X loop and a repeating skill on the tick it starts,
before its first animation (`TeleportHandler.endActions`: every task keyed to the player, then
`player:interaction-cleared` with the reason "teleport"). A refused cast ends nothing.

- osrs-docs, Entity Interactions, Interruptions, lists a teleport the player invokes, with a click on Varrock Teleport as
  the example. Its Queues page has a make-X loop end when an interface closes, as a teleport closes them.
- I found no normal-world recording with a payout due during a cast.
- The home and minigame teleports, with their 24 ticks, can't be cast at work: "You can't use that teleport at the moment."
  Leagues V, corroboration only: rsprox.net 1718 t6948 and 75 t3210 (both revision 227) refuse the click of a player who is
  fishing, and in 75 the catches go on. Ours: the same for chopping and mining at ordinary trees and rocks, Ent trunks and
  the engorged bloodwood tree, and that these casts end a make-X loop on the click. A Motherlode Mine vein, a dense
  runestone and a crashed star don't refuse them: the cast ends the mining.
- Something new ends these casts until tick 21. osrs-docs, Queues, has the home teleport as a weak script, which a click on
  a tile, an entity or an item removes; on rsprox.com `7feea696aa1a4ec4b9cf37adbb3c06f2` (revision 241, a normal world) a
  click on a tree at t480, two ticks into the cast, resets the animation and the graphic on its own tick; the walk to the
  tree starts on that tick too.
  So do a spell or an item used on an inventory item, an item dragged in the inventory or taken off, and a window opened or
  closed (Queues lists each). The window is recorded in 240/911370 (a normal world): the animation picker opens at t7348, two
  ticks into the cast, and the steps due from t7353 on never play. Nothing is reset on the open tick, unlike on a click. A
  quest's journal or overview ends it the same way, although it is a floater: in 240/911348 (a normal world) the overview opens
  at t1756 and the journal at t1820 and t1835, and the steps due at t1759, t1821 and t1836 never play. The world map, a floater
  too, doesn't end the cast (241/911458 t4080-t4087), nor do the side tabs. No recording found has another floater (a skill
  guide, the collection log) open during a cast: here the cast goes on beside those.
- Not done: a spell on oneself and an emote don't end these casts. I found no source for either.

Tests: `server/tests/teleport-ends-actions.test.cjs`.

## Not recorded yet

The following still need deliberate captures:

1. View equipment stats while woodcutting, fishing, during a Make-All and while following:
   does the action resume after close?
2. The in-combat window after walking out of an NPC's reach, and a click during an Attack's
   approach before any hit (tsps refuses then, because the target is set).
3. Guide prices and Items kept on death in each state: walking, a route, attacking, being hit,
   skilling, following.
4. Call follower with a follower out.
5. The Collection log, the diary and the CA overview while attacking or being hit.
6. The same walk with the diary opened on each layout: modern, classic and fixed.
7. A teleport spell cast during a Make-All with material left, and mid-chop, on a normal world; the home teleport clicked then.
