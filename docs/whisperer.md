# The Whisperer

The members-only plugin owns the postquest normal encounter after Desert Treasure II. A completed player needs a real Blackstone fragment; the bank placeholder does not qualify. Ketla's generated reclaim conversation grants a lost plain fragment at its handout step; one in a bank, a grave, Death's Office or an item retrieval service isn't lost. The owner-only private cathedral includes both realms, inherits cache clipping and preserves each approach tile. North/south wakes push three tiles away from the figure; no east/west/diagonal displacement is invented. Public rope/teleporter access uses named hooks independently of quest progress.

## Current behavior

Normal combat has900HP, threshold specials at720/495/270, impact-time prayer checks, increasingly mixed three-projectile volleys, static four-tile tentacle rays, mirrored melee hits, binding pursuit, sanity/prayer changes and140HP enrage (of a maximum that stays900). Each shot animates its alternating hand and uses fixed cycles30/90 with raw heights350/100. Launched shots survive a later melee recovery or phase transition; final death, departure and stop cancel all remaining encounter damage. Tentacles show spawn/attack/path/hit/removal at+0/+1/+2/+3/+4, with one hit per wave across realm transfers.

Specials retain teleport preparation and actor materialization at+6 seeds/+5 columns/+4 souls. Seeds use all four24/28-tile patterns and40ticks after materialization (awakened:27, or23 for the12-light-seed pattern). Screech uses eight20/40/60HP columns (awakened:20 to100, see the last section), native40-pixel headbar2 and blasts at+17/+23/+29. Water-wave graphics, delayed column projectile/HP impacts and removal remain separate phases. Souls use twelve one-HP actors in2/3/3/4 sets, vulnerable in shadow, with per-set rewards. Completing a special emits depletion/result messages. Fragment switching begins with materialization; screech closes switching at+14 (awakened+16).

Binding uses the melee transformation, cast sequence10254 and cast/impact graphics177/2466. Captured Chebyshev distances2/3/4/5-or-more select220/200/180/170cycles; awakened casts use140cycles at every recorded distance and chase from cast+3. The corresponding impact occurs at+8/+7/+6/+6 (awakened+5). A freeze spell on her never cancels the impact: it takes hold four ticks after its cast, releases the player, and she shoots again two ticks after the revert (see the last section). After the third special, below100HP cancels pursuit and restores autos two ticks later while preserving the launched bind's original deadline. Crossing the next special threshold replaces the post-special bind. No optional-bind skip probability is invented (one ordinary-world sample skipped the bind after the first special).

Every owned boss, figure, tentacle, column and soul has `combat:no-regen` before area ownership through removal. Final death freezes kill time and restores sanity on the death animation tick and grades actual avoidable damage; protected melee chip preserves perfection. Death/exit/logout removes actors and resets realm/HUD state. Counts, PBs, first-five-kill grave discounts, native personal/world statistics and normal combat achievements persist. Slayer assignments exclude speed awards. Desert Treasure II's own fight has a weaker Whisperer (the last section). An Awakener's orb offers an awakened kill: its own count (varp 3972), 250 HP enrage with awakened stats (her awakened levels over her own attack and defence bonuses, which the Wiki's Awakened infobox, revision 15432211, gives unchanged), 3/64 uniques, no Slayer bonuses. Open: the ancient blood ornament kit.

## Primary sources and capture boundaries

The current [Whisperer](https://oldschool.runescape.wiki/w/The_Whisperer), [strategies](https://oldschool.runescape.wiki/w/The_Whisperer/Strategies), [Floating Column](https://oldschool.runescape.wiki/w/Floating_Column), [Blackstone fragment](https://oldschool.runescape.wiki/w/Blackstone_fragment) and [Tentacular](https://oldschool.runescape.wiki/w/Tentacular) pages supply normal mechanics and restrictions. Cache241 establishes IDs: plain fragment28357, active28356, placeholder28358; NPC12203–12212; sanity interface834; varbits15064/15065/15067/15069 (dt2_lassar_in_shadow_realm is 15162, Lassar's overworld shadow realm during the quest, never sent by this fight). The fragment and transport corrections from the later base review are retained.

The original source audits decoded [1703](https://rsprox.net/download/1703) (revision226, ordinary-world quest) and [3281](https://rsprox.net/download/3281), [3285](https://rsprox.net/download/3285), [3299](https://rsprox.net/download/3299) (revision234, Grid Master) using [official source d997d071](https://github.com/blurite/rsprox/tree/d997d071bc2783664d1658a80f4d1f881b355119), runtime1.0.5. A later ordinary-world live recording (two kills and a death at zero sanity, revision243) was compared privately in the section "Ordinary-world live run, 28 December 2026". Quest and event recordings corroborate presentation; they do not establish ordinary damage, healing, prayer, attack rates or RNG.

Normal variants in the event recordings are independently classified by level791, three-shot volleys, three screeches and twelve souls. Later level1146 actors are awakened and excluded. Capture3285 SHA256 is `8cfd915cc9172769c3b871b17640f5b6141468f8e3796abf75d3ff461dace3da`;3281 is `f5c74b17e6d3b96380b11f76eb8cbd07c444f4aeec951f25e60ba7093a111b92`;3299 is `2cdae59cc4d39fe356137483853b3d66021f675854ee801c7f3d4c9434b478b8`. Raw account-bearing logs are not committed.

| Behavior | Retained evidence |
| --- | --- |
| Fragment/feedback |1703 updates15925/15957 show active28356/plain28357. It establishes pulse/depletion, special/result, bind and enrage wording. Later captures establish current pink/purple/red/green colors |
| Wake |1703 pickup827 at15841, flyback9799/spawn10227/sound3201 at15842, transform at15846. Normal event actors corroborate north three-tile displacement and transform+4 |
| Volleys |1703 ranged2444 at15850/51/52 and magic2445 at15860/61/62 alternate10237/38 and10243/44. Old byte heights87/25 cannot distinguish raw348 from350; later234 packets establish350/100, angle254, progress128 and a tile source |
| Tentacles |3285 example20914 spawn,20915 attack,20916 path graphics2447–2450 with5/10/15/20cycle delays,20917 hit,20918 removal |
| Screech |3285 normal actor47055 teleports20971, appears20972, charges20974, materializes columns20976 and blasts20988/20994/21000. All21 normal water waves corroborate the footprint and protected column rectangles |
| Binding |3285 casts21405/21484/21929/22106/22149/22553/22603/22776/23058 show form12205, sequence10254, launch80, heights580/0, angle16, progress150. Across22 classified casts, distances3/4/5+ match200/180/170cycle arrivals |
| Enrage |Normal event sequences separate HP restoration, appearance+4, realm transfer+5 and first shot+7, retaining shots already launched |

Ordinary footage supplies independent normal-world bounds:

- [Noob Friendly2024 guide](https://www.youtube.com/watch?v=Xc3_IIKmEKI), SHA256 `4c2d11881d5addc43c6f8d75b3d7a2524f3ed89a9209122b9471a597432182f1`: a stationary675HP special exit omits a visible bind. This does not establish its optional selection rule.
- [Ordinary thralls kills](https://www.youtube.com/watch?v=_tSCuWmbjos), SHA256 `468d2346a27ec0030b9f85c533cfda1b63211db48286838d84230b7d9f818840`: bind graphics and uncountered movement constrain natural freeze below the former12ticks. The hold is now7ticks, measured on later recordings (see the last section).
- [Max-mage footage](https://www.youtube.com/watch?v=JUi2ZBkEih0), first600s SHA256 `fb84b719ab92302ade2bd25e70210897e1057bbfe29ddaa91f941ce902783ac2`: approach preservation, south-side wake displacement and clean column bars. The roughly three-tile distance is a calibrated visual inference, not a packet measurement.
- [Wiki screech clip](https://oldschool.runescape.wiki/images/The_Whisperer_-_screech_dodging.mp4), SHA256 `bc6791a81881aafcd5d85d4fd5d13fd11113c4e378543b13036a927ee9645407`: waves precede column hits by about two ticks and columns disappear afterward. Approximate frame times are not exact tick timestamps.
- [2026 ordinary guide](https://www.youtube.com/watch?v=RfZ8Sp28EEA), SHA256 `ccb12c27e2dce0c24f2054329888b5be4428dfea6c7cfe3054c567a276e8411d`: walk-up mirrored melee corroboration; edited segments do not establish optional-bind RNG or below100HP timings.

## Remaining source limits

This is functional normal content, not complete1:1 parity. The28–42 melee distribution, floored two-thirds protected share, zero-sanity damage at other than99 hitpoints, column-health distribution beyond published guarantees, bind selection and distances below2 remain provisional. General east/west/diagonal wake behavior is unmeasured. No ordinary-world recording has a full soul chant. Awakened numbers that neither the Wiki nor a recording gives stay provisional.

## Integration and validation

The branch retains PR893 `a92357d8add71092ec5618f710e1f5b6744cca1c` and PR896 `ca5a794d7fda0bcf39491d1e32b6cc94566708ad`. Named transport/fragment hooks, generated Ketla dialogue integration, messages, visited varbit and colored duration/PB output coexist with the later phase/achievement/record work. Only unnamed scoreboard parents need a guarded generic fallback. Source-generated JSON is unchanged from main.

Tests use real cache definitions, players, NPC processing, inventories, private areas and hit queues. Added integration regressions preserve launched volleys during melee recovery and cancel them on stop; existing real-NPC clocks verify boss/column/soul HP. The own-worktree MCP smoke verified north6371→6374 wake,900HP boss, a threshold screech with all eight columns, and exit reset of realm/HUD with no visible encounter actors. Client animation feel was not visually retested. Final build/suite totals are in the integration PR.


### Whole-footprint diagonal pursuit regression (24 October 2026)

The local release d583823ab still restricted diagonal movement to size-one actors,
while upstream065d29b68 already permits all sizes when their entire footprint can
travel. This is an observable normal Whisperer movement gap, separate from choosing
an unmeasured binding duration. Two real MovementQueue regressions now cover it.

Original [RSProx recording3285](https://rsprox.net/download/3285) has normal actor12205
walk from2655,6360 at23066 to2654,6361 at23067 and2653,6362 at23068. The player remains
at2649,6369. The recording belongs to an altered world; these NPC coordinates establish
geometry only, not an ordinary freeze timer, damage roll or probability. Capture
SHA2568cfd915cc9172769c3b871b17640f5b6141468f8e3796abf75d3ff461dace3da;
filtered derived stream SHA256fb8225e522011e3311443d6a80e86581ea74d81300eaf2343f19549733110864.
No player names, chat, saves or raw video are included in the regression.

The first test asserts the NPC's size remains3 through transformation and follows
both recorded steps using actual cache clipping. A second overlays an obstruction
at2654,6363 in its private area: this blocks the diagonal's outer3x3 corner while
leaving the cardinal west fallback open. It must square that corner, not pass
through it. The old size-one guard was temporarily restored and rebuilt: the first
regression failed at2654,6360 instead of2654,6361; restoring upstream and rebuilding
passes both. The upstream change is regression-only; the local integration selects
just the already-merged generic guard correction and excludes unrelated movement,
raid, client and generated-data changes.

This audit also reacquired two original ordinary videos: ManaCharge's [full kill](https://www.youtube.com/watch?v=gqwJCArI818)
(uploaded15August2023) explicitly uses freeze counters; ImperatorBTW's [three tips](https://www.youtube.com/watch?v=5_WV8Wbhv4s)
(uploaded6August2023) is an edited guide. Neither establishes a controlled natural
expiry. Extile's previously incomplete [guide](https://www.youtube.com/watch?v=KsA9ENMEQII)
is now recovered completely; its normal wake is consistent with known N/S faces,
but its countered/edited binding sequence does not resolve8versus9ticks. The earlier
incomplete-download note is historical, not the current source availability.

A ten-tile centre-distance probe was rejected as an oracle: the Wiki does not define
that distance convention for every direction and illustrates specific N/S lanes.
Review also caught stale compiled movement code after switching branches, so all
subsequent guard comparisons rebuild first. No binding/pursuit constant is changed
from those exploratory failures. Wake directions, optional-bind selection, natural
expiry, melee distribution/recovery and other listed numerical gaps remain open.

### Bind pursuit movement-pass alignment (24 October 2026)

The intended five-tick first step was one tick late in the encounter. World processes
NPC mechanics before player mechanics; the cathedral advances the fight from the
owner's player-area pass. Queueing a route on cast+5 therefore cannot move the NPC
until cast+6. The route is now prepared on+4 so the registered NPC first steps on+5.
The authored pursuitTicks5 is retained, and an already-adjacent target is still not
meleed before+5. No freeze, phase deadline, flight, damage or selection value changes.

This audit selects actual binding projectiles2467, then checks each actor's current
combat-level update. Across original [3281](https://rsprox.net/download/3281),
[3285](https://rsprox.net/download/3285) and[3299](https://rsprox.net/download/3299),
there are22normal791casts. Seventeen have a subsequent recorded walk, all first on
+5; five have no walk in the inspected14-tick window. The apparent+3cases instead
belong to fiveAwakened1146casts and are excluded. Animation masks can be replayed
when the player changes realm, so they are not treated as independent cast packets.
These are altered-world normal actors; the result supports this already-intended
first-step schedule, not all ordinary movement/counter timing or RNG.

Examples:3281cast2710 firstwalk2715;3285cast21929 firstwalk21934;3285cast22106
firstwalk22111;3299cast15300 firstwalk15305. The17movingcast ticks are
3281:2710/2844/2897/3057/3811/4482/5577/5812;
3285:21405/21484/21929/22106/22553/22603/22776/23058;
3299:15300. Excluded1146examples include3285:23306/23403 and3299:15652/15801/15943.
No sample-derived optional-bind probability is introduced.

Regressions run real NPC queues before player timers and fight processing, matching
World order. The first-step test failed on the old implementation (still stationary
at+5), then passed after correction. Adjacent melee remains+5. A real
CombatFactory.freezeTicks counter after route preparation cancels the queue, keeps
the NPC stationary and suppresses the in-flight player bind. Existing impact/phase
assertions remain; the old mock-route test now distinguishes queue preparation+4
from actual movement+5. Natural player expiry8versus9, optional binding selection,
post-melee recovery and the remaining ordinary numerical gaps remain unresolved.
(The counter, the hold and the melee recovery were settled later: see the last section.)

## Paired melee retaliation, 24 October 2026

The current [Whisperer Speed-Runner strategy](https://oldschool.runescape.wiki/w/Whisperer_Speed-Runner)
explicitly recommends double Vengeance on the two equal melee hits. The prior
raw HitDamage path bypassed Vengeance and recoil entirely: real-player regressions
left Vengeance active and the boss at 900 HP despite damage to the player.

Both physical strikes now use the normal PendingHit/CombatFactory queue. Their
single original damage roll, partial-prayer snapshot and one-tick separation are
retained. A generic optional `PendingHitConfig.bypassProtectionPrayer` flag
(default false) prevents ordinary full prayer blocking from being reapplied to
the already mitigated amount. Armour effects occur once per impact; an actual
Elysian regression rejected a dummy zero-hit workaround that produced two effects.
The explicit flag also reaches multi-hit and first-success special roll paths;
callers that omit it retain existing behavior.

Real recoil and Vengeance regressions cover both strikes, rearmed Vengeance
between them, protected chip and ordinary hazard controls. Player HP and its
perfect-kill callback resolve before reflected damage reaches the next NPC pass.
A lethal reflected hit freezes the already-imperfect result and cancels the
second strike. Finish/departure zero both the pending parts and their cached
PendingHit total; otherwise a cancelled zero hit could still consume retaliation.
Applied hits release their tracked references.

Test fixtures now use the actual World clock when processing scheduled hits and
complete the binding test's setup teleport before accepting combat. Fresh build
and 85 Whisperer plus 7 HitQueue checks pass (92/92). Independent code review
found no important issue and independently repeated those 92 checks. Full-suite,
native staging and local integration results are reported with the PR.

This fixes the published retaliation behavior, not the unresolved melee damage
distribution, rounding, recovery, freeze duration or optional-bind RNG. No client,
Claude content or generated data is changed.

## Capture parity pass (24 November 2026)

A packet-by-packet comparison of [3281](https://rsprox.net/download/3281),
[3285](https://rsprox.net/download/3285), [3299](https://rsprox.net/download/3299) and
[1703](https://rsprox.net/download/1703) against this plugin found presentation and timing gaps.
[1754](https://rsprox.net/download/1754), [1827](https://rsprox.net/download/1827) and
[3168](https://rsprox.net/download/3168) have no fight: 1754 is the Siren's staff examine (already
present), 1827/3168 are the Ancient Vault statues after the quest. Ticks below count from the
teleport sequence 10247; recorded examples are from 3281 unless named.

| Change | Evidence |
| --- | --- |
| Special announcements are sent with the appearance (+1), not with the pulse | seeds 2628/2629/2634, screech 2671/2672/2676, souls 2912/2913/2915 |
| Souls pulse at +3 with 10257 and twelve 668 projectiles; the souls appear a tick later with 9047 | 2915/2916 |
| The chant result follows the depletion by three ticks, with a type-116 `Strange Whisper| <unfinished sets>.` in Sanitas, Mors, Vita, Oratio order | 2933/2936; 3285 failed chants list all four |
| The result's message brings soul impact 2469 (Shadow Realm) or 2468 (normal realm) on the player in slot 2 and area sound 7310 (range 15) at the Whisperer. It lands on whom it affects: the player for a failed chant or a finished Vita, Oratio or Sanitas set, her for a finished Mors set, both for a full one (the older failed chants, 229/911000 and 3285, show it on her too) | ordinary-world runs; 226/01703 16108; Grid Master: 3299 15712 and 15856 |
| Shadow souls chant every three ticks with 5545; at timeout they clear the text, fade (5542), fly into the boss and leave three ticks later. The projectile is 2458 in the Shadow Realm and 2457 in the normal realm | 2922/2925/2928/2931, 2933, 2936; 2457 at 3281 3803/4518/5456/5613, 3285 21476/21921, 3299 15330 |
| Screech's depletion message is sent at +14 when switching closes | 2685 |
| The boss shows headbar 35 (80 wide) counting down each special: seeds 40 ticks, screech 11, souls 17 from the soul spawn | 2635-2668, 2677-2687, 2917-2933 |
| Seeds: 2459 on each seed when it appears, 2463 and sound 7263 per stomp, boss 10252 at the end. Then dark seeds still standing vanish; light seeds still standing at the timeout hatch, and so does the last light seed when its stomp ends the special (no stomp burst). Each hatch sends leech projectile 2456 into the player. Shadow Realm: vanish 2461, hatch 2462, sound 7311. Normal realm: 2464, 2465, 7480 | 2634, 2642-2664, 2668; 3285 20965 (11 vanish, 9 hatch), 21848, 23397 |
| After seeds the player stays in the Shadow Realm a few ticks so the end effects play there: 3 ticks in the ordinary-world run and most captures, 2 in 3281/3285; after a souls timeout 7 | 2668 -> 2670, 2933 -> 2940; ordinary-world run 327 -> 329, 525 -> 528, 952 -> 955 |
| Columns rise with 10226 and graphic 2450 on each footprint tile. Shadow columns show HP in their model (49311/49308/49309 for 60/40/20); normal columns keep one of 49310/49312/49313 | 2676/2681, all eight 3281 screeches |
| Shadow Realm models: boss slot 0 49220, tentacles 49250/49247/49253 | 2639, 2739 |
| The nine entrance tentacles at 2652-2660, 6384: 47584 from the wake, 47585 in the Shadow Realm, 47586 on the kill | 2611, 2734, 2761 |
| Server SynthSounds with their recorded delays: ranged/magic impact 7316/7343, tentacle spawn 7301 and attack 7369/7367/7319/7364 (+ area 7321 per path), melee 7359/7444, screech charge 7365/7308/7275 and blast 7437/7325/7293/7415/7459, bind 151 and 7461 | 3281: 53 ranged and 34 magic impacts, 41 tentacle waves, 24 blasts |
| Enrage shows a 140 heal hitsplat (type 6) | 2729 |
| The Odd Figure plays 10228 when it returns. The respawn is 15 ticks: every recorded kill shows 15, so the recordings beat the Wiki's 30 | 3281 2761->2776, 2971->2986, 3170->3185, 3851->3866; 3299 15366->15381; ordinary-world run 836->851 |
| Statues past the vault say "The statue is holding a medallion" once given theirs | 1827 tick 495, 3168 ticks 10602/10870/10949 |

Not changed: loc 32545 placed on destroyed column tiles, the exit delay after a full souls
disturb in the Shadow Realm (no recording; it exits after 7 ticks, as the other results do), headbar fills within one of the recorded value, the Awakened-only
"takes advantage of the souls you left behind" line (3285, 23359), and the open numerical
questions above. (Loc 32545 and that line were added later: see the last sections.)

## The end of the soul chant, 28 December 2026

- The chant runs its whole time, also once every soul is down (3299: the last souls fall at 15704 and 15843, and it ends
  at 15709 and 15853). It used to end as the last soul died.
- What it brings comes three ticks after it ends, with its message: the sets' rewards (3299: sanity 44 to 59 at 15712; 75
  damage to her for the Mors set of a full result, one hit), or a failed chant's damage to the player and healing for her (normal world,
  229/911000: ends at 181, both at 184). The rewards used to come as each set fell.
- A failed chant takes 40 hitpoints and 40 sanity and heals her 75, all on the message's tick (229/911000, 184: 112 to 72
  hitpoints, 65 to 25 sanity). In 3285 (21479, 21924 and 22144) it is 34, 34 and 75; that recording's tentacles also take
  less than here. The Wiki says 50 and 100 and names no sanity loss. The awakened form's 75 damage is the Wiki's; that it
  costs as much sanity, and that she heals 75 there too, is ours. (Recorded since, for a partial chant: see the last
  section.)
- She holds the exit 7 ticks after the timeout whether the player is in the Shadow Realm or not: the visited varbit
  clears at +6, the teleport follows at +7 when the player is in the Shadow Realm, and the bind casts at +8 (3281: 3803 to
  3811 and 5456 to 5464; 3299: 15709 to 15717 and 15853 to 15861; ordinary-world run 692 -> 700, 1097 -> 1105).
- Sounds: 7297 goes with souls that fly into her, so a full result has only 7415 and 7312.
- Every tick she takes a hit plays 7487 once, an area sound at her centre: all 170 in the ordinary-world run (revision
  243) have range 10, while the older captures 226/01703, 3281, 3285 and 3299 have range 9 (262/267/132/55). Rebounds
  (1703: 15848 and 15849) and the killing blow (16244) have it too, and two hits on one tick have one (3299: 15713).
- No normal-world recording has a full result; both are Grid Master (3299).

Awakened columns were recorded since (see the last section).

## The kill in the Shadow Realm, 22 December 2026

She pulls every player into the Shadow Realm for her last 140 HP, so nearly every kill ends there. Her loot used to be
laid on her tile in that realm, one tick before the player was moved back to the cathedral, where it could not be seen
or taken; the kill count, the drop message and the collection log still said it was theirs.

The 16 post-quest kills in 3281 (8), 3285 (6) and 3299 (2, one of them awakened) all run the same way, counted from the
death animation 10260:

| Tick | Post-quest and awakened | Desert Treasure II (1703, one kill, animation 10261) |
| --- | --- | --- |
| +4 | script 1833 fades out, sound 3963 | |
| +5 | the player is in the cathedral as it fades in; she stays behind, out of view | |
| +6 | kill count, duration and the loot, in the cathedral | kill count, drop message and the fade out |
| +7 | | the player is in the cathedral as it fades in, and the loot is there |

- Loot goes to the same tile of the cathedral (`npc-drops:location`), whichever realm she dies in. For a player who has
  left by the kill count, or died with her: [npc-drops.md](npc-drops.md), "Desert Treasure II's bosses".
- The change of realm only moves a player who is in her arena. One who has teleported stays where the teleport went.
- 12204's `deathTicks` is hand-set to 6. The captured 5 (`npc-captured-death-ticks.json`) is the tick the player changes
  realm and loses sight of her, not her removal.
- After the quest's kill the private cathedral ends a tick after the count while the player stays standing there. What
  they own in her arena now stays, with its owner and its remaining time, instead of being removed with the instance.
  The instance's copies of the quest's keys and schematics, all outside the arena, still go with it.
- Not changed: live lays the loot up to 3 tiles from her south-west tile, in a direction that varies between kills
  (3281 2761 at +1,+3; 3851 at +3,+1; 4563 at -1,+3). Ours lies on her south-west tile. The rule is not known.

`server/tests/whisperer-loot.test.cjs` plays each of these kills and picks the loot up.

## Desert Treasure II's Whisperer, 22 December 2026

The quest's kill used to be the post-quest fight: level 791 with 900 hitpoints. The quest has a weaker Whisperer of its
own (12206, and 12207 while she binds), recorded in the one quest kill there is (1703, ticks 15842-16251).
`questFight` in `whisperer.json` holds what differs; her levels, bonuses, drops and immunities come with 12206.

| | Post-quest | Desert Treasure II | Source |
| --- | --- | --- | --- |
| NPC, level | 12204/12205, 791 | 12206/12207, 587 | 1703; health bar NPC varp 1683 at 15846 |
| Hitpoints | 900 | 660 | 1703, 15846 |
| Specials at | 720, 495, 270 | 528, 363, 198 (80, 55, 30%) | 1703: still a volley with 530, 367 and 202 left, a special with 498, 306 and 148 |
| Heals to at the enrage | 140 | 100 | 1703, 16154; Wiki quest guide |
| Enraged shots | every 2 ticks | every 3 ticks | 1703: 28 shots, 16161-16242 |
| Max hits: magic, ranged, melee | 36, 40, 42 (x2) | 26, 28, 30 (x2) | Wiki infobox (Quest); ranged 28 recorded at 15883 and 16224 |
| Tentacle | 20 damage, 20 sanity | 10 damage, 10 sanity | 1703, 15857, 15983 and 16179; Wiki, Tentacle |
| Death animation | 10260 | 10261, 6 ticks before the kill count | 1703, 16245 and 16251 |

- Her melee runs from 16, the lowest hit recorded (16+16, 22+22), to the Wiki's 30. The lower bound is ours.
- Unchanged: a failed screech and a failed soul chant do what they do post-quest. The Wiki disagrees with itself (its
  infobox gives the quest form 45 and 50, its quest guide 35 and 30 with a smaller heal), and the recording fails neither.
- The Odd Figure is hidden from a player between the kill and the end of the quest: 1703 has no 12203 from 16251 until
  the player leaves Lassar. She is also hidden until the cathedral's cutscene ends (12203 from 15829), as the cutscene's
  own copy (12213) stands on her tile. Other players still see her.
- The map's own 12206 (`npc-spawns.json`, 2399,6369) no longer spawns, as 12204's already did not. She stood in the
  Shadow Realm's cathedral, outside any fight, and dropped the full loot.

`server/tests/whisperer-quest-boss.test.cjs` plays the quest's fight, and the post-quest one beside it.

## Parity round, 28 December 2026

A run on this server and the public recordings were compared packet by packet. Public citations are
[3281](https://rsprox.net/download/3281), [3285](https://rsprox.net/download/3285),
[3299](https://rsprox.net/download/3299) and [1703](https://rsprox.net/download/1703). The first three are Grid
Master (event-world) recordings: their damage numbers are reduced by relics, so their base values come from the
Wiki and other recordings.

| Finding | Live behavior (ticks) | Fix |
| --- | --- | --- |
| Shadow Realm seeds, columns and entrance tentacles invisible after a realm switch | Every switch fades out with script 1833 `[0,255,0,0,20]` and synth 3963, sets varbit 15065 (`whisperer_shadow_realm_visited`) to the destination realm, then moves and re-sends all realm locs on the next tick with script 1833 `[0,0,0,255,20]` and script 1834 three ticks later (3281 2638-2642, 2669-2673; 3285 20981, 21371; 21506-21510) | `Fight.switchRealm`/`beginRealmFade`/`finishRealmFade` fade and delay the jump a tick; seed locs (47573/47574/47575), column safespots (47577) and the nine entrance locs (47584/47585) are registered with `ObjectManager`, so clipping is right and `onRegionChange` re-sends them after the scene rebuild (a loc sent before the rebuild in the same tick is dropped by the gateway). Columns and souls `telejump` across the realm jump so they appear on the teleport tick. |
| Pillar HP bar showing after the first hit | Normal-realm columns never show the default hitpoints bar (3285 20990: only hit 17 20 and, in the Shadow Realm, headbar 2 values 40/27/14) | `npc.setHealthBarVisible(false)` on every column; headbar 2 remains Shadow-Realm-only |
| Walking on top of pillars | A 2x2 blocking loc 47577 (`whisperer_screech_safespot`) is added on every column tile in both realms with the column (3285 20976 normal, 20981 shadow) and replaced after destruction (32545, 20991) | The 47577 loc is registered in both realms with the column and deregistered with it (one tick after the blast that destroys it), adding 2x2 solid clipping to the private area |
| Lost souls had no colours | 12212 added in the Shadow Realm on 3281 2919 carries body-customisation recolours per chant set: Oratio 39746/39735/40749/40720, Sanitas 33602/33591/33581/33552, Mors 26434/26423/26413/26386; Vita keeps the cache colours. The first chant is on that same tick and every three ticks after (2919/2922/2925/2928/2931) | `setTypeCustomisation({recolours})` on 12212 for the set (over the cache's recolourFrom 13122/13111/13101/13072), reset when the NPC returns to 12211; telejumping keeps the souls visible for the first chant |
| Screech wave hit one tick late; sanity without its splat | Sanity and its 71 splat land at the blast's +1 (3285 20989: sanity 70 to 31, hit 71 39); the hitpoints splat 16 and the column hits 17 land at +2 (20990) | `Common.sanityLoss` at cast+1; the hitpoints hit at cast+2 lands through `HitQueue.landDueNow`, the same tick as the column hits. `Common.damage` sanity drains also show the 71 splat before the hitpoints splat (3285 20966, 21479; 1703 15857) |
| Tentacle ray and dark seed land a tick late | Tentacle hit with its 71 splat at spawn+3 (1703 15857); dark seed hit 16 on the stomp tick with graphic 2461 (3285 20943) | `Common.landNow` after the damage is queued in `processTentacles` and the seed stomp |
| Seed stomp graphics | Light stomp 2460 in the normal realm, 2463 in the Shadow Realm; dark stomp 2461 normal (3285 20938-20943; shadow dark stomp unrecorded, 2464 is ours). Timeout keeps the realm pairs already recorded (normal dark 2464/light 2465, shadow dark 2461/light 2462) | `graphics.seedStomp` and `graphics.seedDarkStomp` per realm |
| Sanity-gain splat missing | Perfect seed ending gives +15 sanity with hit 72 15 (3281 2668; 3285 21848); Sanitas at the chant result gives +15 with 72 15 (3299 15712) | `Common.sanityGain` shows the 72 splat; Sanitas uses it |
| Column health roll capped at three 40-HP columns | One 60 HP column plus one to four 40 HP columns: 1x40 at 3281 2681/3299 15273, 2x at 3281 2867, 3x at 3285 21424, 4x at 3285 20981 | Extra 40s roll 0-3 instead of 0-2 |
| Special timer never showed fill 0 | Headbar 35 ends with fill 0 before removal (3285 20965, 20987; 3281 2933) | The timer shows fill 0 on expiry; removal follows a tick later (one update cannot carry a bar and its removal) |
| Enrage transition a tick early | Heal at K, appearance (10248), pull message and fade at K+4, teleport and fade in at K+5, first shot at K+7: 14 normal samples (3281 2729, 2733, 2734, 2736; 3285 21502, 21506-21509), and an enrage entered in the Shadow Realm also shoots at K+7 (3285 23126, 23133) | `beforeDeath` offsets raised one tick (the lethal hit lands before the fight tick advances) and the pull fades with varbit 15065 and script 1834 |
| Soul chant result timing (upstream) | The chant runs its full time after the last soul falls, and its rewards or failed-chant damage/heal come three ticks later with the result message (3299 15712; 3285 21479) | Ported the three upstream Whisperer commits (soul outcome at the result tick with `landDueNow`, failed chant 40 hitpoints/sanity and 75 heal, her hit sound 7487 once per tick) |

Tests: `whisperer.test.cjs` (137), `whisperer-quest-boss.test.cjs` (11, including a real-tick screech-timing and
realm-switch regression) and `whisperer-loot.test.cjs` (5).

Left out, still open:

- The column-hit area sound live sends at each column on the blast tick (`sound_area_v2 id=-1 range=10`, 3285 20990)
  is not sent: the recording does not establish what `-1` plays.
- Column NPCs still appear one tick after the pulse here (live adds them on the pulse tick, 3285 20976); the blocking
  47577 does appear with activation. Headbar 35 fills differ by at most one pixel from live on a few steps.
- Failed seeds deal the Wiki's 75 hitpoints and 75 sanity; the only recordings of the failure (3285 20966, 23398) are
  relic-modified (26 and 22 of both), so the unmodified base is still the Wiki's.
- The Shadow Realm's dark-seed stomp graphic (2464) is inferred from the normal realm's 2461.
- The optional bind skip is not modelled: one ordinary-world sample (first special) skipped the bind and shot again at
  last blast +11; every other special in the ordinary run and captures bound. Whether it is random, conditional or
  Awakened-only is unknown.
- Seed exit timing varies by one tick in live: the ordinary run's first seeds showed fade +1 / teleport +2, its other
  two kills and most captures +2 / +3; the plugin uses +2 / +3.
- The zero-sanity ramp is recorded only at 99 max hitpoints (10/20/30/40 at +3/+5/+7/+9); the ceil(k * max / 10)
  scaling is an inference for other hitpoint levels. A long zero-sanity survival, an Awakened special, and an
  ordinary-world full soul chant are still unrecorded.

## Ordinary-world live run, 28 December 2026

A revision-243 ordinary-world post-quest recording (two kills and a death at zero sanity, compared privately by
ordinal) settled the ordinary sanity rules, zero-sanity death, the special exits in both realms and ordinary damage
numbers. Ticks are the recording's server ticks.

| Finding | Live behavior (ticks) | Fix |
| --- | --- | --- |
| Zero-sanity damage and message | Sanity 1 -> 0 at 326 with the darkness line on that tick; hits at +3, +5, +7, +9: 10, 20, 30, 40 on 99 HP (the fourth capped to the 26 left); no 71 splat; sanity recovers 0 -> 1 at 338 while dead | The line and ramp start in `changeSanity` on the crossing to zero; hits every 2 ticks for `ceil(k * max hitpoints / 10)`, landing through `landNow`; stopped when sanity rises or the fight stops |
| Sanity grid and recovery delay | Drain and recovery pulses every 4 ticks from the session's arrival (38 -> 130/134, 452 -> 512/516), not the fight start; in the material realm +1 only when at least 9 ticks passed since the last loss (87 loss -> 98 first recovery; 154 -> 166; 487 -> 496); still recovers at 0; Shadow Realm -3 sanity and -3 prayer each pulse | The grid anchors to `Session.startedAt`; `sanityLossTick` gates material recovery; no early return at zero |
| Varbit 15069 | `sanity_last_damage_taken` set to that tick's map_clock on every sanity loss (70 writes), never on a gain or reset | `changeSanity` writes it with the world cycle on every decrease |
| 15162 sent by the fight | Never sent post-quest (nor during the fight in 1703); live's 15162 is Lassar's overworld shadow realm earlier in the quest | Removed `realmVarbit` from sync, session end and login recovery |
| Varbit 15065 lifecycle | Set on entering the Shadow Realm (fragment click or enrage pull); cleared at a special's exit tick even if the player already switched back manually (698, 1033, 1103), and at the next fight's first special start after a kill's fade left it set (835 -> 925); not cleared by a manual switch back or the kill fade | `Common.setVisited` tracks the session's state; `Special.start` clears a stale value; manual switches back leave it alone |
| Special exits and bind timing | The hold is per special and realm-independent: the varbit clears (and fade out plays only if still in the Shadow Realm) at hold-1, the teleport and fade in land at hold, and the bind casts at hold+1: screech 6 (last blast cast + 3 -> fade + 8, teleport + 9, 10254 at + 4, bind + 10), seeds 3 (fade + 2, teleport + 3, bind + 4), souls 7 (fade + 6, teleport + 7, bind + 8). Crossed thresholds still start the next special at hold | `Specials.finish`/`resume` hold the fight, play 10254 a tick after a screech, clear 15065 at hold-1, and schedule the bind a tick after resume; `shadowExitTicks` seeds 3, screech 6, souls 7 |
| Screech ending in the Shadow Realm | Closed from the open list: boss 10254 at last blast + 4, fade out with 15065 clear and sound 3963 at + 8, teleport and fade in at + 9, script 1834 at + 12, bind cast at + 10; a player already material gets only the 15065 clear and the bind | Same hold path as the other specials (above) |
| Fight duration and sanity reset | Duration runs from Disturb to the death animation tick: 459 -> 830 = 371 ticks = 3:42; 855 -> 1182 = 327 = 3:16. Sanity resets to 100 on the death animation tick (39 -> 100 at 830; 71 -> 100 at 1182; 9 -> 100 at 16245 in 1703), not the lethal hit | `onDeathAnimation` freezes `elapsedTicks` and sends sanity 100; `finish` no longer does |
| Sanity reset on death/exit | Player dies at 335; at 341 the death line, sanity 1 -> 100, teleport, boss removal and overlay close land together | `Session.end` sends sanity 100 when below 100 before `closeSanity` |
| Odd Figure respawn | Kill count 836 -> figure 12203 added at 851: 15 ticks, as 3281 and 3299 already showed | `respawnTicks` 15 |
| Bind flight and awakened pursuit | Normal cast at 2 tiles flies 220 cycles (cast 330, impact +8), as 3/200, 4/180 and 5+/170; awakened casts fly 140 cycles (5/5 casts at 8-10 tiles, impact +5) and chase from cast + 3. After an ice-spell counter the next volley shoots two ticks after the revert | `nearArrivalCycles` adds 2: 220; awakened uses `awakenedArrivalCycles` 140 and `awakenedPursuitTicks` 3; the counter branch sets `nextAttack` to the next tick |
| Mors reward splat | A partial chant's 50 damage to her is hit 17 (other), not the player's 16 (253: hit 17, 50; boss hit sound 7487 still plays) | `hurtBoss` leaves the hit without a source |
| Boss hit sound range | All 170 casts of area sound 7487 in this revision-243 run have range 10; older captures (1703, 3281, 3285, 3299) all have 9 | `sounds.bossHitArea` range 10 |

Verified unchanged against the run: three-shot volleys and animation patterns after 0/1/3 specials; enraged pairs of
two-shot styles every 2 ticks and the K / K+4 / K+5 / K+7 offsets; tentacle hit 20 hitpoints + 20 sanity at spawn+3
with the 71 splat before 16; screech blasts at +17/+23/+29, sanity at +1 and hitpoints at +2, column hit 17 20 and
deaths; seeds, souls and their result timing; special thresholds and headbars.

`server/tests/whisperer.test.cjs` covers the grid, zero-sanity ramp, session end reset, death
animation freeze, 15065 lifecycle, screech hold/fade, Mors source, 2-tile and awakened binds.

## Second and third ordinary-world runs, 28 December 2026

Seven more kills and a death, on an ordinary world. Ticks below are by run.

| Rule | Recorded |
| --- | --- |
| Volleys come every 10 ticks with no or one special done and every 8 after two | 77 gaps of 8 against one of 10 (the first volley after a second special) over the three ordinary runs; a hitpoint trigger near 400 would also fit |
| A tentacle wave is placed around the tile the player stood on the tick before | every wave fits (normal 167/167, enraged 137/137); the current tile fits only 52 of the enraged |
| She can't be attacked from the enrage's heal to the pull, then only by Attack | enabled ops 0 at each heal splat, Attack four ticks later |
| The enrage keeps her 900 maximum (HUD 140/900) and plays 167 | second run 403, 805, 1177, 1559 |
| Her bar is headbar 19 (width 100), away while the special's timer (35) shows | 19 removed on every tick 35 is sent |
| Her idle and walk animation are 10251 during screech and seeds and 10257 during souls, cleared at the exit | second run 173, 243, 331; 197, 275, 356 |
| Lost souls: 7412 at the pulse, 7406 when they appear | 7 of 7 chants, then 2 of 2 |
| Varbit 15066 is 1 from the leeches' appearance until a dark seed or a hatch spoils the special | second run 169/190 |
| The column covered behind loses all it has left in one splat, the others 20 | third run 3943: 40 on a 40-hitpoint column |
| The first shot after a melee is 5 ticks on (one sample) | third run 3972 -> 3977 |
| The music stops (147) on the kill count's tick | every kill; 1703 16251 |
| "You have failed Perfect Whisperer" names the screech or the tentacles on the hit's tick, and says "You took avoidable damage" a tick after anything else | third run 3949, 4470; second run 190 -> 191 |

The melee form's revert, left open here, is settled in the next section. Still unrecorded on an ordinary world: a full
chant, a screech ending in the Shadow Realm, failed leeches.

## Binding, melee and the Awakened fight, 28 December 2026

Measured again on the three ordinary-world runs and on 3281, 3285 and 3299. 3299 15437-15987 is a whole Awakened kill
and 3285 23256-23408 part of an Awakened attempt; "one" below means one sample.

| Rule | Evidence |
| --- | --- |
| The bind always lands. A freeze spell on her takes hold 4 ticks after its cast (she changes back and lets the player go); one cast 1 to 3 ticks after the bind does nothing | the bind lands in all 49 casts; first run 257, 700, 956, 1035, 1105 and 9 in the second; ignored early casts: first run 529, 3299 15801 and 15943 |
| A freeze left on her from before the bind does not stop the chase | all 49 binds are chased |
| The bind holds the player 7 ticks from landing, and her melee releases them | 3281 2897, 3285 22603; released by the melee: third run 3963, 3285 21929 |
| A melee while the hold runs: she changes back 3 ticks later, steps after the player once, and a due special starts with the revert. A melee after it has run out: she changes back at once | 10 melees: 3285 21413, 21938, 22119, 22561, 22787, 23316; third run 3972, 4587; 3281 2736, 2857 |
| An enraged melee puts her next shot 3 ticks later | same set |
| A volley fully fired before the enrage still raises its tentacles | first run 779, 1143; 3285 22155; 3299 15342 |
| Screech: within 7 tiles (Chebyshev) of her centre the shot, sanity and damage all come a tick sooner | about 10 blasts, against +1 for every farther one |

Awakened:

| Rule | Evidence |
| --- | --- |
| Columns have 20 to 100 hitpoints. The 80 and 100 stand on the fifth and seventh from the west; the other six hold one 60, one to three 40s and 20s, placed at random | 3299 15610, 15758, 15899; 3285 23264. The fourth was 40 all four times: too few to call it fixed |
| "+" tentacles are two rows of three, north and south; "X" is seven of the eight directions | 3299 15959 (one); 3299 15556, 15566, 15669, 3285 23252. A north tentacle is sometimes doubled there: not copied |
| Volleys come every 8 ticks after the fifth special | 3299 15953 to 15961 (one) |
| A partial chant: each set left does the opposite of its reward. Vita heals her 100, Oratio takes 40 prayer, Sanitas 35 sanity and 35 hitpoints, Mors 75 hitpoints; her own line follows | 3285 23359 (one, only Vita finished: sanity 30 with 30 damage, then 63, on a world whose relic takes 15% off damage); prayer 73 to 33. The values are the Wiki's |
| The Shadow Realm drain takes 4 prayer | 3299 15583-15595 |
| The chant runs 34 ticks; seeds 27, or 23 for the 12-light-seed pattern | 3299 15673 to 15712 and 15817 to 15856 |
| Screech: the fragment closes 16 ticks after the teleport, and the blast graphic is at height 140 | 3299 15601, 15617, 15642 |

Against the Wiki: it says sets left in a partial chant "will restore her as normal"; the one recorded partial chant also
punishes the player for them.

Not changed: her facing while she holds, the untargetable ticks of the opening, and the exit timing of failed seeds were
not looked at. How long the lower damage lasts after a special, and her melee reach at corners, can't be tested on these
recordings.

## A run on this server against three live runs, 29 December 2026

A kill on this server was compared with the three ordinary-world runs. Changed to match them:

- Disturb: the pickup animation plays first and she wakes a tick later (9/9), so the knock-back animation is seen. She is
  back in her form four ticks after waking and shoots at eight. Her options are off until then (9/9). The Odd Figure
  faces the player beforehand (9/9).
- She turns to the player at once when she teleports for a special and when she finishes waking; chant souls appear
  facing her (9/9).
- Every enraged shot brings its tentacles (137/137), and each tentacle faces the tile it strikes (782/782). A tentacle
  hit on the player plays synth 7473 (8/8).
- The chant's last animation is delayed 60 cycles (9/9). The bind impact graphic is at height 100 (25/25).
- After the kill the sanity HUD closes at the kill count +2 and reopens (7/7; live between +2 and +5, ours +4). Graphic
  85 plays on the loot tile with the count (7/7).
- Spent seeds and covers are replaced by the invisible loc 29733, a fallen column by 32545 until the special ends.
- Game messages use live's highlight tags where recorded.
- Engine-wide: a rebuilt scene's locs are now sent before the NPC sync, so they appear on the teleport tick
  (`tests/scene-rebuild-locs.test.cjs`). Login is unchanged.

Ours, none of it recorded: the zero-sanity damage goes on through a melee and the enrage, and reaching zero again
starts one ramp over. When the enrage comes, a switch out of the Shadow Realm still waiting is dropped and a screen
faded out for it, or for a special's exit, fades back in. The sanity HUD is only closed and reopened after a kill
while its slot still holds it, so the exit's fade plays out.

Not done: synth 154 during a bind (live plays it after some clicks and not others; no rule found), the area sound `-1`,
and the engine's player hurt voice.
## Bots

`boss_fighter` with `boss: "the-whisperer"` fights by the facts in `Facts.Whisperer.js` (`sdk.data.server.bossFight("The Whisperer")`), with the fragment in
its bag and a staff, against which she has next to no defence. It goes by ring of shadows, walks through Lassar and in at the doorway, and disturbs the Odd
Figure. It prays by what flies, steps out of the tentacles' lines (`rays`) and breaks her binding with an ice spell (`grasp`). Her specials
(`specials`, `Whisper.BotScripts.js`) it knows by their announcement: it crosses over (`realm`) to tread on the light leeches and none of the dark, to see how
long each column still stands and hide behind one that does for each screech, and to silence the souls a set at a time. The expert kit (Tumeken's shadow,
ancestral) kills her in about 330 to 420 ticks.

Her countdown over a special is a bar of its own: a script reads it in an NPC's `bars`, and `hitpoints` stays her health.
