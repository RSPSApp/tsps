# Haunted Mine: Treus Dayth encounter

## Scope

The quest's existing key/cutscene summons the owner-only Treus at its captured spawn tile.
A room Area drives combat after the three-tick introduction, using the real room map and its
already-spawned loading cranes / mine carts. No generated definitions or map data are edited.
The new controller affects quest NPC 3616 only; Nightmare Zone forms are unchanged.

- Materialized Treus uses floor tiles reachable from the owner's walking component, excluding
  crane footprints and cramped dead-end landing tiles. His initial cinematic spawn is retained.
- His spawn tile is walled in, so the summon scene ends with one glide of its own: seven ticks
  after the summon he fades out and glides to open floor (rev 243 run, ticks 1484-1497), then
  holds still there until attacked.
- Taking an attack starts the retreat cycle. He becomes the cache's non-attackable faded form,
  glides through obstacles, and reappears on connected, walkable ground. Existing HP is retained;
  pending incoming damage is denied once he is in the faded form, but a hit landing on the
  fade-out tick still counts (ticks 1611, 1632, 1653). He stays visible for a time that shrinks
  with his hitpoints but never drops below 5 ticks, the shortest captured window, so ranged and
  magic can land. Freezes cannot stop the encounter movement.
- The hint arrow follows the same NPC: at the end of the summon `current_hint_arrow` (varbit
  14192) goes to 7, the arrow is reset and then set on his NPC index (rev 243 run, tick 1491; the
  only hint packet of the fight, 7 ticks after the summon; here it goes out when the
  introduction ends, 3 ticks after it). His faded glide is sent as teleports without the jump flag
  (ticks 1492-1496), so the client keeps him, and the arrow, in view. Normal combat targeting supplies facing while visible;
  movement is blocked and the scripted combat method adds no generic hits or attack sounds.
  Fading and suspension release the target; reappearance and re-entry reacquire it.
- Outside an active crane or cart lane, pickaxe projectiles roll Ranged damage up to 15. Protect from Missiles reduces
  the damage to two thirds (maximum 10), rather than fully blocking it. A nearby visible Treus
  sometimes uses a standard melee roll up to 8 instead.
- A loading crane swings at a fighter directly beside it, against one of its sides and not at a
  corner (Wiki: "the square directly adjacent to them"; in the rev 243 run every swing aimed at
  such a tile, and no tick settles the corners either way). It faces and begins its swing on the same tick, plays sound 1608,
  and applies up to 10 typeless damage on the next tick. The target is committed when the
  swing starts: moving around the crane does not cancel that pending impact. Shared cranes
  cannot select an opposite-side player without a matching visible swing.
- A cart rests at one end of its run. Two ticks after an engaged fighter steps on the run (rev 243
  run, ticks 1565 to 1567 and 1585 to 1587) it sets off, if a fighter is still on the run then:
  running across the tracks does not start it (Wiki: "can be easily avoided by running across
  the tracks instead as the cart will only move when the player is in its target range"; ticks
  1509, 1532-1533, 1539 and 1558: crossings drew no cart). Once started it rolls to the other
  end, a tile a tick without stopping, as teleports without the jump flag and with no animation
  (ticks 1567-1580: 2781,4462 to 2795,4462), and rests there, whoever is left on the run (the
  fighter left the run at tick 1593 and the cart rolled on to its end at tick 1600). On the tick it rolls onto the fighter's tile the fighter is
  shoved one tile on, also one tile past the cart's last tile: an exact move over client cycles 10
  to 30 from the tile left, `human_stumble_back_continuous` (1441) and a facing back at the cart,
  with a hitsplat and `cart_hit` (1603) every tick (ticks 1569-1580: 0, 0, 0, 5, 5, 0, 7, 0, 0, 5,
  8, 4). The Wiki gives up to 9 a tick. The runs are a table in `Encounter.HauntedMine.js`, from
  the tiles the carts were seen resting on (rsprox 1768, 1846, 3063 and two private runs). The
  carts advance once per world cycle, while each owner's collision is
  checked on that owner's post-movement turn. Players without an active encounter take no damage.
- The innocent-looking key stays on its existing crate spawn (2788,4455), with wandering and
  ordinary NPC stepping disabled by the room Area. It is reachable from beside the crate.
- Fade-out 1439 starts on T; transformation to faded form 3617 begins on T+1 with the first
  glide step. Gliding sends one or two tiles per tick. Arrival plays fade-in 1438, sound 1601,
  and faces the player; the body restores to 3616 on the following tick. Attacks cannot replace
  fade-out, fade-in or the faded body's animation on those transitions.
- Leaving the room suspends damage and clears pending impacts while preserving boss HP.
  Re-entry resumes the same fight. Logout, death, timeout and shutdown remove owned Treus,
  pending work and hints. Idle machinery returns home when no active fights remain.
- Only the quest's existing owned-boss death handler advances to stage 9. The crystal-mine key
  is then obtainable through the existing interaction; the controller awards no items, XP or QP.

## Source and cache evidence

Gameplay: [Treus Dayth](https://oldschool.runescape.wiki/w/Treus_Dayth),
[Haunted Mine](https://oldschool.runescape.wiki/w/Haunted_Mine), and
[Abandoned Mine](https://oldschool.runescape.wiki/w/Abandoned_Mine).

Verified against `osrs-242_2026-11-03` gamevals and actual map/NPC placements:

- `hauntedmine_boss_ghost` 3616; `hauntedmine_boss_ghost_faded` 3617;
  `crane_posessed_mine` 3618; `hauntedmine_boss_cart` 3620.
- `ghost_update_tendrill_attack` 5540 / `_summoning` 5545;
  `bossghost_fade_in` 1438 / `_fade_out` 1439.
- `mining_crane_attack` 1452,
  `pickaxe_summon_effect_spotanim` 308 / `pickaxe_travel_spotanim` 309.
- `lotr_trackstraight`, curves and point tiles come directly from the room's cache placements.
  Machinery anchors come from its registered static NPCs; no replacement actors are spawned.
- `bossghost_summon` 1437 is the initial appearance, with sound 1595. Sequence 5545 is a
  pickaxe-summoning attack, not the initial summon.

The [PR review's transcript excerpts](https://github.com/RSPSApp/tsps/pull/7216#issuecomment-7364806745)
from [RSProx recording 1768](https://rsprox.net/download/1768) (revision 227, Leagues V) establish:

- Initial summon at 5917: 1437 and sound 1595; Attack input at 5920, attacks/machinery at 5921.
- Fade-out at 5924, faded body and first step at 5925, fade-in and sound 1601 at 5929,
  normal body at 5930. Later fade-in windows span 17 ticks. Fade sounds are 1599/1598.
- A floor summon graphic 308 at 5939, projectile 309 with start/end cycles 20/36 and sound
  1611; impact at 5941. End cycle 68 at 5944 has its impact at 5947. Accordingly impacts use
  `ceil(endCycle / 30)`, never a fixed single tick. Visible Treus uses 5545 and sound 1594.
- Crane face and swing share a tick; its recorded impacts land on T+1. A captured moving
  target still receives a hit, so the previous synthetic turning windup/dodge check is removed.

The excerpts were supplied by the reviewer; this follow-up does not claim an independent
complete transcription or a new live-client playtest.

## Parity limits requiring live comparison

This is a functional implementation, not a claim of frame-perfect retail reproduction.
The Wiki does not specify all clocks or probabilities. These choices are explicit estimates:

- Four-tick attack opportunities and a 25% adjacent melee choice remain tuning assumptions.
  Pickaxes originate at a reachable floor tile 1-5 tiles from the player, with graphic 308
  at height 50 and sound 1611. Their launch delay is the recorded 20 client cycles; the
  `28 + 8 * distance` end-cycle formula matches all seven throws in recording 1768.
  Impact is `floor(endCycle / 30) + 1` ticks after launch; the hit is queued a turn earlier
  because player hit queues run before the room Area. Source-selection distribution is estimated.
- Visible windows use `max(1, ceil(16 * currentHP / maxHP))`; the exact HP-to-window formula
  remains an estimate. Low HP permits the recording's one-tick reappearance window.
- Faded movement uses collision-ignoring cardinal paths to reachable endpoints. Path selection
  and its axis order are estimates. One/two-tile steps and a 5-17-tick fade-out-to-fade-in
  window reproduce the observed bounds, not a claim that recording 1768 proves those bounds
  for every possible fight. The normal body returns one tick after fade-in.
- Crane target-selection range/sector and its recovery timer remain estimates. The face/swing
  ordering, sound and next-tick impact now follow recording 1768 rather than private calibration.
- Idle fights expire after 1,000 ticks (ten minutes). The Wiki establishes eventual reset, not its timer.
- Ours: what starts a cart is only recorded for the one run (a fighter standing on it); a fighter
  who crossed two other runs for a tick or two (ticks 1509, 1532-1533, 1539, 1558) drew no cart.
  The two short runs on y 4456 were never recorded moving. A shove into a blocked tile moves no
  one and deals no hit. A hold with no following shove ends by itself after 2 ticks.
- The Wiki's "the cart will only move when the player is in its target range" is read as the
  condition for a cart to start, the context it is given in (avoiding the cart by running across
  the tracks). Read as a rule for a rolling cart too, it would differ from the recording (ticks
  1593-1600), which is followed there. The Wiki's carts activating "much more
  frequently" as Treus nears death are not implemented. The crane's recovery between swings is unchanged: back-to-back swings were recorded
  (ticks 1560 and 1561).
- Exact pickaxe accuracy and the unobserved sound variants still need comparison. The
  implementation uses the existing NPC's combat stats; it does not invent or override generated stats.

These limits remain open for retail capture comparison; this PR does not claim exact OSRS parity.
Private browser testing verified the encounter is playable and informed the above timing choices.

## Verification

`haunted-mine-terrain.test.cjs` now covers the real cache's reachable landing component, intro
lock, fading/invulnerability/HP preservation, faster low-HP fades, projectile/prayer damage,
committed crane impacts, crane corners, cart runs and shoves, the hint arrow, multi-fighter ordering, spectator isolation, suspend /
resume / expiry, lifecycle cleanup, stale replacement callbacks and the real quest summon /
death / key progression. A real hit-queue test forces a successful roll and verifies a
protected 15-damage pickaxe attack removes 10 HP.


Additional regressions cover stationary key behavior, same-tick face/swing and next-tick crane impacts, target
retention through the engine's real combat loop, immediate attacks after the intro before the
player retaliates, unserved rails, facing and clean reappearance. Actual hazard damage is checked
through HitQueue and PlayerSession's outgoing own-player hitsplat. Player hitsplats were also
visually verified in the browser.

The summon camera uses the wide shot at +2 and resets at +7 (recording 1768). Treus stays
on his spawn tile after the three-tick intro until attacked. Every hazard animates 5545 unless
a fade sequence has priority that tick; sound 1594 plays only for the first hazard. Fade-out
sounds 1599/1598 share a tick, and glide attacks play 1602 (inferred from two samples).
