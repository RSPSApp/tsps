# Knight Waves Training Ground

The top floor of Camelot Castle: eight Round Table knights in order, melee only, a safe death, and
Chivalry/Piety plus the Camelot respawn on completion.

Implementation: `server/plugins/minigames/KnightWaves.plugin.js` and
`server/plugins/minigames/knightwaves/`.

## Sources

- **Recording `local 1003266`** (revision 243, ticks 266 to 4460): the squire, the room, every knight, leaving, a death,
  the ending, and Merlin afterwards. Ticks below are its own.
- **OSRS Wiki:** the [activity page](https://oldschool.runescape.wiki/w/Knight_Waves_Training_Ground), the knights' own
  pages, [Transcript:Squire (Camelot)](https://oldschool.runescape.wiki/w/Transcript:Squire_(Camelot)) and
  [Spawning](https://oldschool.runescape.wiki/w/Spawning#Respawn_point).
- **rsprox 1149** (revision 237): Bedivere's drain.
- **Cache:** the knights 4361-4354 carry their combat definitions in `monsters-complete.json`.

## Waves

| Wave | Knight | ID | Drained | Source |
| --- | --- | --- | --- | --- |
| 1 | Sir Bedivere | 4361 | Strength | rsprox 1149 |
| 2 | Sir Pelleas | 4360 | Defence | t436 |
| 3 | Sir Tristram | 4359 | Strength | t1018 |
| 4 | Sir Palomedes | 4358 | Attack | t1083 |
| 5 | Sir Lucan | 4357 | Defence | t1244 |
| 6 | Sir Gawain | 4356 | Attack | Wiki |
| 7 | Sir Kay | 4355 | Defence | t3242 |
| 8 | Sir Lancelot | 4354 | Defence, Strength | Wiki |

Every accurate hit takes five levels, even one that does no damage. The Wiki lists Attack for Lucan too; none of his recorded
hits took any.

## Rules

- **Entry:** King's Ransom complete, no follower. Either door, or "Yes" to the squire once a wave is done. The room is the
  player's own copy of the top floor, entered at 2753,3507 with "Remember, only melee combat is allowed in here."
- **Knights:** the first comes two ticks later at 2758,3508. The next comes on the tick the last one starts to fall, and
  stands in his smoke until the third tick after (t407-410).
- **Melee only:** a prayer answers "Prayer isn't allowed during this hand to hand combat."; Ranged and Magic bring up
  Merlin, and the chat repeats him once he is continued (t1018-1025).
- **Leaving:** either door puts the player at 2750,3506 at once. The knight reached is kept, also after a teleport or logout.
- **Death:** safe, and nothing is said of it. The player wakes at 2751,3503 with everything they had.
- **Timeout:** a knight leaves without a word about 1,000 ticks into his fight; only a new visit brings him back.
- **Ending:** four ticks after Lancelot falls the player is outside with Merlin, who stays 17 ticks. 20,000 XP each in Attack,
  Strength, Defence and Hitpoints, Chivalry and Piety, and the Camelot respawn on offer. Merlin sets it when asked,
  in his workshop (t4438), and sets it back (t4447).
- **Afterwards:** the doors answer "You have already completed the Knight Waves."

## Implementation

| File | Owns |
| --- | --- |
| `Common.KnightWaves.js` | tiles, wave table, drains, attributes, varbits, messages |
| `Room.KnightWaves.js` | the copy, the doors, the knights, deaths, logouts, the timeout and the ending |
| `Combat.KnightWaves.js` | the drains, and the melee-only and no-Prayer rules |
| `Squire.KnightWaves.js` | the squire's talk (King's Ransom emits `knight-waves:squire`) |
| `Rewards.KnightWaves.js` | XP, `respawn-point:grant` and the prayer sync |

Persistence: `knight-waves:wave` (0-8, varbit 3909), `knight-waves:instructed` (varbit 3908) and `knight-waves:rewards`.
`PrayerUnlocks.plugin.js` asks `knight-waves:is-complete` and `knight-waves:progress`.

## Verification

`server/tests/knight-waves.test.cjs` plays all of it on the real plugins, map and packets.

## Limits

- Gawain's and Lancelot's drains are the Wiki's: no recorded hit of theirs shows one.
- Throwing knives are refused from the first throw. The recording fought with rune knives in hand from t985, with Attack XP and
  none used up, before Merlin objected at t1018; one sample, not followed.
- Merlin's box comes back on each attack auto-retaliate makes with a bow in hand: the recording had auto-retaliate off.
- Winning counts however the room is left once Lancelot falls (logout, teleport): ours.
