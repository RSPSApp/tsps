# Wyrms

Wyrms (Karuulm Slayer Dungeon, Wyrmscraig Cavern) and wyrmlings (Neypotzli, Wyrmscraig) lie on the ground until attacked, then rise and fight (Wiki: "When encountered, they will be slithering on the ground. However, once attacked, they will levitate off the ground and attack the player.").

| Family | Dormant → awake | Attacks |
| --- | --- | --- |
| Wyrm | 8610 → 8611 | melee (max 10) when beside you, magic (max 13) otherwise |
| Shadow Wyrm (superior) | 10398 → 10399, bloodthirsty 12584 → 12585 | melee (max 28, bloodthirsty 41) when beside you, magic (max 25, bloodthirsty 37) otherwise |
| Wyrmling | 13031 → 13032 (Neypotzli), 16297 → 16296 (Wyrmscraig) | melee only (max 5) |

## Before

The dormant and awake forms were never switched, and their combat animations were guessed from an unordered list (`npc-animations.json`):
- **Dormant wyrms** attacked with their rise animation and died with the player's death animation.
- **Awake wyrms** attacked with `wyrm_death` and died with `wyrm_walk`.
- **Wyrmlings** punched like a player.
- **Wyrms only meleed:** the engine gives a hybrid NPC one style, melee.

## Waking and sinking

`DormantNpcs.plugin.js` ([dormant-npcs.md](dormant-npcs.md)), family trigger `attacked`:
1. **A player attacks a dormant wyrm:** the tick after the swing, shot or cast (hit or miss), it becomes its awake form with that form's hitpoints and plays `wyrm_transition_up` (8268). The attack goes ahead; a refused one (too low a Slayer level) doesn't wake it.
2. **While it rises,** it doesn't move or attack.
3. **2 ticks after it starts to rise** it attacks whoever woke it, cutting the animation (90 client cycles) short. A hit landing meanwhile doesn't delay it.

   rsprox 1150 (131 wyrmling rises): the swing came the tick before in 68 of the 69 rises that came with a hit, and the attack 2 ticks after in 105 of the 121 followed by one within 12. The reviewer's 1002438 shows the same for a wyrm and a superior Shadow Wyrm: swing, rise and hitsplat a tick later, attack 3 ticks after the swing. Ranged and magic from afar aren't recorded; they wake it the same way here.
4. **Out of combat for 20 ticks,** it walks back to where it lay and sinks with `wyrm_transition_down` (8269, 60 cycles: 2 ticks), dormant again and healed.

## Combat

`server/plugins/npcs/Wyrms.plugin.js`, data in `server/plugins/npcs/data/wyrms.json`:
- **The style:** melee when the target touches the wyrm's footprint along an edge, magic otherwise, chosen as each attack starts. Its reach is magic's (10), so a wyrm attacked from a distance casts rather than walking in, and only uses magic (Wiki).
- **Max hits:** the hit is rolled up to the NPC's max hit (13, the magic one) with protection prayers applied, and a melee hit is scaled down to 10.
- **Animations and graphics (cache names):** `wyrm_attack_melee` 8270, `wyrm_attack_magic` 8271, the projectile `wyrm_range_proj` 1634, the impact `wyrm_range_impact` 1635 (a missed cast splashes).
- **Death and block:** `npc-combat-defs.json`: `wyrm_death` 8272 (120 cycles: `deathTicks` 4), no block animation. Wyrmlings share the wyrm's animations: their idle and walk are the same in the cache.
- **The projectile:** starts at cycle 30, lands at 43 + 3 a tile from the wyrm's centre, heights 150 and 64 as sent. A recording seen by the reviewer of RSPSApp/tsps#7866 (1002438, not public) has those starts and heights for a wyrm and a superior Shadow Wyrm, with ends 52 and 55. The per-tile rule is the drake's (start 44, end 57 + 3 a tile, [drakes.md](drakes.md)), which gives exactly 52 at 3 tiles and 55 at 4.
- **Hit sound:** 4084, sent to whoever hits it (`npc-combat-defs.json`). It isn't a rise sound: in rsprox 1150 it comes with 287 of 323 ticks in which a wyrmling was hit, and with none of the 57 rises without a hit.
- **Other sounds** are in the animations themselves (rise 4127/4114, sink 4073, melee 4085, magic 4070), so the client plays them.

## Estimates (no capture yet)

- **When it sinks:** 20 ticks out of combat, as the crabs.
- **The tile the projectile's flight is counted from:** its centre, where our projectile starts; the recording's distances aren't known. The nearest tile a 3x3 wyrm casts at is 3 from its centre, which fits the recorded 52.
- **Wyrmlings' rise, attack and death animations:** the wyrm's, inferred from their shared idle and walk.

A capture would settle these. It should include: attacks on a wyrm from range, then letting it melee, then walking away until it sinks; and the same with a wyrmling.

## Known issue

**The magic projectile jumps off its line a few times in flight.** Its graphic (`wyrm_range_proj` 1634) animates with `verzik_phase2_lightning_spot` (8115, 22 frames looping over all 22). The client's projectile code advances and loops those frames correctly. Either the lightning frames themselves shift the bolt sideways (and live OSRS looks the same), or our client draws this model's frames off the path. A capture or video of a wyrm casting will tell which.

## Superior wyrms

A Shadow Wyrm spawns in its dormant form and lies still until its player attacks it, unlike the other superiors, which go for the player (`slayer:superior-engages`). It then rises with its own `superior_wyrm_transition_up` (8761, 60 cycles: 2 ticks), the tick after the swing, and attacks when that is over. It casts `superior_wyrm_range_proj` (1814) and otherwise shares the wyrm's animations, impact and sink.

The Wiki lists a single max hit (28; 41 bloodthirsty). The NPC max hit formula gives exactly that for their melee, and 25 (37) for their magic; it also gives the ordinary wyrm's known 10 and 13. The split is inferred. A recording seen by the reviewer of RSPSApp/tsps#7866 (1002438, not public) shows the rest: spawned burrowed, it did nothing for 14 ticks with the player 4 tiles away, rose the tick after their swing, first attacked 2 ticks later, and hit 28 in melee. Nothing is recorded of the bloodthirsty one; the Wiki lists both as not aggressive.
