# Freezes

What happens around a freeze once it lands: Ice spells (Rush, Burst, Blitz, Barrage), the
Bind-type curses (Bind, Snare, Entangle; see [standard-binding-spells.md](standard-binding-spells.md)),
the Binding Tentacle and the Zamorak godsword. `CombatFactory.freezeTicks` applies the freeze
and its five-tick immunity as before, takes who froze the target and the kind of freeze
(`"ice"`, `"bind"`), and emits `combat:frozen` `{ target, source, ticks, kind }`.
`server/plugins/combat/Freezes.plugin.js` owns what follows.

## Freeze resistance

From the [Freeze](https://oldschool.runescape.wiki/w/Freeze) page (revision 15388216): "Some monsters,
mostly bosses, possess freeze resistance, which reduces the duration in which they are frozen. If the
monster possesses 100% resistance, then they will not be frozen at all even if the spell successfully
hits them." The value is the Wiki infobox's `freezeresistance`, exported per NPC id as
`freeze_resistance` (a whole percentage, 0 when the page has none) in
`data/definitions/npc-status-immunities.json` by osrsreboxed-db's `scripts.monsters.status_immunities`
and read by `NpcDefinitionLoader.applyStatusImmunities` (`NpcDefinition.getFreezeResistance()`).

- `CombatFactory.freezeTicks` refuses a 100% NPC outright (no timer, no `combat:frozen`), and shortens
  any other freeze to `ticks * (100 - resistance) / 100`, at least one tick.
- Size alone resists nothing: the Wiki's Freeze page has no size rule, and large bosses can be frozen
  (General Graardor's "Ourg Freezer": "Kill General Graardor whilst he is immobilized"). A large NPC with
  no resistance (K'ril, Dusk, Dawn) is frozen for the whole duration; a partial resistance (Scurrius,
  Dreadnoth the Jellied, the Scarred greater demon) shortens it.
- An NPC whose own page makes it immune although its infobox gives no resistance carries the NPC flag
  `"combat:unfreezable"`, set where its plugin spawns it, and is never frozen or bound: Tekton ("He is
  also immune to binding effects, should the spell somehow land on him."), Desert Treasure II's Ancient
  Guardian ("the guardian is immune to freezes from the spells themselves"). The ice sceptre's accuracy
  bonus (`AncientSceptre.canBeFrozenNow`) follows the same rules.
- A `combat:freeze-duration` listener that already applies the NPC's resistance exactly sets
  `event.resisted = true` and the generic rule leaves it alone: the Phantom Muspah's page states "33% freeze
  resistance, meaning it will only stay frozen for 66% of the base freeze duration", which its hook keeps.
- **Data pin.** `npc-status-immunities.json` is the unedited output of RSPSApp/osrsreboxed-db#71, merged as commit
  `c6fedd9203ef92cee30a7a051f4a98dd040baafa` (PR head `da6799dc29bc529466ec894c31deb1e88447fa6c`; the merge adds only
  dialogue files, so `docs/npc-status-immunities.json` is the same blob `061bdae2b6f2` at both), regenerated twice byte-identically from unchanged inputs: sha256
  `a648aad7da1a64715ee0cbaedf14cc74b1e3f45c4cafd3ed4cffb395f1e66553` (3,947 records). The previous file
  (`146a93b0...06e1`, producer master and `29cfa63287`) predates the producer's revision-242 inputs, so the same
  import also brings that unregenerated drift, independent of this change: 60 NPCs added (revision-242 ids such as
  Bork 16640, Dreadnoth the Jellied 16665, Archive Guardian 16659, the Pete Kayer set), 2 removed (3284 Hengel,
  3285 Anja) and Venator 16213-16217 no longer poison/venom immune. Removing `freeze_resistance` from the new
  file gives exactly an unmodified regeneration at the same inputs. Merge after the producer PR.
- Not covered: whether each Wiki value matches live OSRS (no capture); the Wiki's PvP freeze rules are above.

## PvP range

From the [Freeze](https://oldschool.runescape.wiki/w/Freeze) page: a freeze one player puts on
another "will only restrict movement whilst both players remain within the 10-tile maximum player
weapon range. Moving outside of this range will cause the frozen target to become free to move",
and only X and Y are compared, so a player who climbs a ladder keeps the freeze while above
their target.

- The plugin watches each player-on-player freeze with a task for as long as the freeze lasts.
  When the two are more than 10 tiles apart on X or Y (plane ignored), it ends the freeze.
- The freeze immunity keeps running from the original freeze, so an early release does not
  open a refreeze window. The page doesn't say what happens to the immunity.
- If the caster logs out, the freeze runs its course. The page doesn't cover it either.
- Ice spells, binds, the Binding Tentacle and the Zamorak godsword pass their caster. Boss and
  NPC freezes don't, and are left alone.

## Messages

rsprox captures of Ice Barrage freezes in PvP: recordings 451, 604, 612, 623, 624, 629, 2236
and 2238 (revisions 228 and 233).

- Ice spells: `<col=ef1020>You have been frozen!</col>` as a spam (filterable) game message,
  sent in the same tick as the impact graphic and the projectile. An NPC's ice barrage sends it
  as a plain game message instead (the Lunar Isle Suqahs: normal-world recordings 241/911550
  tick 8739 and 243/930045 tick 4470). Those are the only NPC casters recorded; other NPC ice
  freezes (the Ice Troll King, Mage Arena followers, sea-charting trolls) follow them as ours.
- The buff bar's "Bound." timer (`buff_bar_start`, struct 3092) starts at a player's freeze with
  its end tick, map_clock + 32 for Ice Barrage (242/911931 tick 2223, 243/922282 tick 385,
  241/911664 tick 15645), but not at an NPC's: none of the Suqahs' freezes in 241/911550,
  241/911554 or 243/930045 sent one. Every NPC freeze skips it as ours.
- An NPC's ice freeze sends no thaw warning: none of the Suqahs' 37 freezes in those three
  recordings did. Every NPC ice freeze skips it as ours; an NPC's bind still warns (the Chaos
  druid's recorded bind, `ChaosDruid.plugin.js`).
- The Suqahs' freeze is far shorter than Ice Barrage's 32 ticks. In 243/930045 the player clicked
  to walk on each of the 8 ticks after the freeze message (tick 4470) without moving and moved on
  the 9th (4479); in 241/911550 the player moved 9 ticks after the freezes at 8739 and 9608 (a
  click 6 ticks after 9608 did not move them), and re-freezes came 16 to 37 ticks apart. That fits
  an 8-tick freeze, which is what theirs lasts ([below](#the-suqahs-ice-barrage)). The other NPC ice
  freezes keep their own cited lengths (Ice Troll King and Mage Arena followers 32 from the Wiki's
  Ice Barrage, the sea-charting trolls' estimated 3).
- `<col=ef1020>The freeze cast upon you is beginning to thaw.</col>` follows 29 ticks after it
  (604, 623 twice, 624, 2238 twice) or 30 ticks (451 twice, 612, 629, 2236 twice). The plugin
  sends it when the freeze has three ticks left as tasks see it, which gives 29 when the target
  takes its turn after the caster and 30 when before.
- Bind-type spells send nothing when they land and
  `<col=ef1020>The holding effect is beginning to fade.</col>` before they end (the Freeze and
  [Bind](https://oldschool.runescape.wiki/w/Bind) pages; the text in Leagues recordings 1102 and
  1858). It uses the same three-tick point; no non-Leagues capture times it.
- Casting a bind on a target that is still immune: "The target is currently immune to that spell."
  ([Snare](https://oldschool.runescape.wiki/w/Snare), Trivia). Recorded difference: Leagues V's
  Entangle says "Your target is currently immune to that spell." (Leagues recording 95).

## The Suqahs' ice barrage

`server/plugins/npcs/Suqah.plugin.js`, tests in `server/tests/suqah-ice-barrage.test.cjs`. The
[Wiki](https://oldschool.runescape.wiki/w/Suqah) has two varieties: one with only melee attacks and
one with a shield that also casts, never "out of melee range". The rest is from normal-world rsprox
recordings (241/911550, 241/911554, 243/975051 and one more).

- **Who and how often:** only Suqah 787 was recorded casting: 49 casts to 344 melee attacks, so one attack
  in eight. 788 to 792 made 7,652 melee attacks and never cast. 793 was seen attacking 6 times, too few to
  tell; it keeps to melee here.
- **The cast:** no animation and no attack sound. On its tick the player gets projectile 368 from their
  tile to the Suqah, sound 172, and graphic 369 with sound 168 delayed 56 cycles. The next attack is 6
  ticks later.
- **The hit:** 10 damage a tick later, every time (40 of 40), with the 8-tick freeze.
- **Splash:** all nine casts on a player still frozen or in the five ticks of immunity after it showed
  graphic 85 and sound 227 and no hitsplat.
- **Walking on:** the two players who left the tile they were cast at took the 10 but weren't frozen
  (243/975051 ticks 2715 and 3125); the 38 who stood still all were.
- **Protect from Magic** stops the damage (Wiki). That it also stops the freeze is ours: no cast on a
  praying player is recorded.
- **Not built:** the Wiki's Water Wave. None of the 393 attacks was one.

## Acting while frozen

A freeze "restricts movement ... without disabling other actions", and forced movement through
"adjacent game objects such as ladders or cave entrances" still works (Freeze page).

- A frozen player's walk click gets no reply: recordings 623 and 451 show move clicks during
  the freeze with no message (we used to say "A magical spell has made you unable to move.",
  which appears in no recording).
- Objects and NPCs the player already reaches from their tile still work: a frozen player climbs
  the ladder or talks to the NPC next to them. Before, these clicks were refused while frozen.
- Anything further away answers "I can't reach that!" and is dropped, not queued for after the
  freeze. Recording 2238 shows it for a loc 14 tiles away (`clanwars_ffaexit`, clicked over and
  over until the freeze ended) and for an Attack on a player four tiles away. NPC clicks use the
  same reply; no capture shows one.

## Not changed

- In recording 2238 the frozen player's first step comes 33 ticks after "You have been frozen!",
  and they are still held at 32. Our 32-tick freeze frees them one tick sooner in the same turn
  order, because a timer set during a tick counts that tick down for anyone who takes their turn
  after the setter. That is how every `TimerKey` timer counts, so it needs its own change and
  more than one recording.
