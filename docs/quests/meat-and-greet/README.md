---
quest: Meat and Greet
key: meat_and_greet
status: passed
tested:
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: fresh
travel:
---

# Meat and Greet

Fresh natural main route to completion with rewards paid once and persisted. Not evidence of unassisted combat balance.

## Public recordings

Six recordings on normal worlds. They agree on every stage, line, chat head and item box they share, but for a few lines whose
words 1695 still has in an older form. Ticks are the recording's own.

| Recording | Date | World | What it shows |
| --- | --- | --- | --- |
| rsprox.com d53c688b24434f6e8f477502f0e8de91 (rev 242) | 2026-11-05 | 547 | the whole quest, t1133-2645 |
| rsprox.com 8b105f45c5924287a09411ccef9d1f0d (rev 243) | 2026-12-12 | 346 | the den (t6809-6911, two wolves), the minotaur (t7783-7967) |
| rsprox.com c610ddfe5d614d4bb1d40b25b10f4007 (rev 243) | 2026-12-16 | 336 | the den with the alpha kept away (t4889-4969), the minotaur (to t6014) |
| rsprox.com 464c82fd0640467b905888cfb0ad4607 (rev 243) | 2026-12-23 | 313 | the recipe to the end, t357-1412; the minotaur t767-1261 |
| rsprox.com ba7ba008e2e84947a5ee401cb30b2ea4 (rev 243) | 2026-12-20 | 343 | the start to the meat, t437-987; the alpha kept away, t838-919 |
| rsprox.net 1695 (rev 226) | 2024-10-30 | 367 | the whole quest, t7987-8789 |

No public recording has a lost kebab, a full pack, a failed taste test, an interrupted talk, a death,
or a way out of the arena other than the kill.

## Recorded facts

- **Crawl** (each way): sequence 11580 with sound 2454 (3 loops, delay 4) and the fade out; the minimap off a tick on; the move
  after two ticks; the picture, the minimap and the controls back after four (d53c688b 1580-1584 and 1634, 8b105f45 6811 and
  6905, ba7ba008 836-840 and 923-927). The den and the arena are multicombat areas (varbit 4605).
- **The alpha** says "Grrr!" with sound 652 (range 15, from its middle) as the picture comes back. It swings every four ticks
  (6559, sound 909). Its call, "Aarrooooo!" with sound 1736, comes with its first swing 12 or more ticks after the arrival and
  again 36 later, whatever its hitpoints (8b105f45 at +12 and +48, at 93% and 71%; d53c688b and 1695 at +14). An alpha kept off
  the player never calls (c610ddfe, ba7ba008), as the Wiki says.
- **The pack**: a wolf comes at 1485,9502 two ticks after the call and sets off two later, past the alpha to 1480,9502 or 9503;
  the second stops at 1481,9504. It shoots every four ticks: 6559, sound 652 (delay 4, range 12), projectile 337 from cycle 20,
  ten cycles a tile, up to 3 damage, through Protect from Melee (8b105f45 6835-6890).
- **The alpha's death** (6558, sound 911): the tick after the last hit, varbit 11184 goes to 3, the exit loses its question and
  the wolves say "Aarrooooo!" and run, two tiles a tick, to 1485,9501, gone after three ticks. The alpha goes after five.
- **The minotaur**: three melee swings, "Moo!" two ticks before the magic one (11585, 2950), which lands two ticks after it: 2951
  or the splash (85), each with its sound. Under half and under a quarter of its hitpoints it shouts "Moooooo!" (11586, sound
  9707, a camera shake) and swings a tick faster, with the magic every third swing; at exactly a half (1695 8661-8671) or a
  quarter (c610ddfe 5876-5887) it does not yet. The swing after a magic one takes 5 ticks, then 4 at its fastest;
  what the player lands on it meanwhile, a splash too, brings that swing to two ticks later (1695 t8687, 923870 t5632).
  It is gone four ticks after its death (d53c688b 2484-2488, 464c82fd 1256-1260, 8b105f45 7963-7967, c610ddfe 6010-6014).
- **Prayers** go off, without a sound, as the player is moved into the advert (d53c688b 2359, 464c82fd 728) and back to the lobby
  after the kill (d53c688b 2491, 464c82fd 1263, c610ddfe 6017).
- **The spice box** opens on the tick of the continue of "Sure thing!" (d53c688b 1342, ba7ba008 627, 1695 t8056).
- **The way back**: the camera is reset as it goes; stage 22 and the fade a tick on, the move two after that, the picture two
  after that, and Lelia speaks two later as the player steps up to her.
- **Heads**: Emelio's lines name the multinpc 14061 and the connoisseurs' 14063 and 14064 (Lucas' would be 14062), the others the
  NPC itself (13337, 13807, 13806).
- **The scroll** uses the settings from #10536. The test kebab (29898) appears at (78, 127) at zoom 400,
  with "Access to Emelio's Kebab" and "Shop" on separate lines. Jingle 152 lasts 6,325 ms (d53c688b t2645).
  The quest test checks these packets through Emelio's final conversation.

## Findings

- Live's alpha stays on row 9501 in the fight; ours may step off it.
- The swing after the minotaur's magic now and then comes a tick or two sooner on live: 13 times in d53c688b, 464c82fd,
  c610ddfe and 1695, in all three phases, each with an attack of the player's on the cast tick or the next. Not modelled.
- Ours, no public recording: when Lelia goes over to her short talk (once she has said why the minotaur must be dealt with), that
  a talk ends when its player is taken out of it or something opens over it, every way out of a scene but the recorded ones, and
  which kebabs count as lost (one in the bank, a grave, at Death's Office or on the ground does not).

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q072); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varbit 11182 = 26; QP 1->2, Cooking +8,000 XP.
- **Checked:** repeat dialogue (Emelio), relog, logout/offline.
- **Not checked:** Alpha and Minotaur fights used NPC HP-lowering aids after real hits; Overlay, full-bag, recovery and branches unchecked.
- **PRs:** [#1140](https://github.com/RSPSApp/tsps/pull/1140).
