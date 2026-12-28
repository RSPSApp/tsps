---
quest: Monkey Madness II
key: monkey_madness_ii
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Monkey Madness II

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

### Kruk (Chapter II)

Kruk follows the player anywhere in his arena. Wiki (Kruk): he can be fought by attacking and running,
"similar to fighting Commander Zilyana", or lured into the north-west corner and flinched there. He has
no ranged attack here; the Wiki gives him one (up to 37), but no recording shows it.

### Reporting to Garkor and Awowogei (Chapters II and III)

Garkor's next order, the trolls and ogres, comes after Awowogei has told Kruk his plans: the player wears Kruk's
greegree and talks to the king first (Wiki quest guide and transcript). Until then Garkor asks whether there is
news from Awowogei, with the line he had before (ours; no recording has this step).

At the end of chapter III it is Kruk who tells Awowogei that his plans have failed (Wiki guide and transcript: the
king strips him of his rank). To a player in another monkey's form he says what he did in chapter II (ours).

### The Airship Platform (Chapter III)

`server/plugins/quests/monkeymadnessii/Platform.MonkeyMadnessII.js`. No recording has the platform, so it
follows the Wiki ([Airship Platform](https://oldschool.runescape.wiki/w/Airship_Platform) and the quest
guide), its map of the platform, Quest Helper and the cache's collision map.

- The boat lands at (2066, 5404, 1), beside the ladder: the map's starting point.
- 22 Monkey Guards patrol the walkways and turn back at the ends. A player one sees is thrown into the
  sea and is back at the start, and so is one who stands in a guard's way past a bend; filled satchels
  become empty, planted charges and empty satchels stay.
- The crate gives one empty satchel a search, the barrel fills every empty one at once, and a filled one
  is planted by using it on a weak point or investigating it. The words are the transcript's.
- The vines on plane 2 (28654) cross the gap both ways, for 2 Agility experience.
- The ladder (28620) leads to the boat at any time. The sabotage is done when the player leaves by it
  with all six charges planted; after that the boat no longer goes there.

Ours: each guard's stretch and the three ticks at its ends; the sight, which is the guard's own tile and
the two ahead of him along the walkway (it covers every "semi-safespot" on the map and leaves its
safespots, apart from the vine's two bank tiles on y 5409, free); and the landing beside the boat's guard.

### Agility experience in Kruk's Dungeon

rsprox captures (241/900138, main world, ticks 9-147): the wall support, the rocky ledge, each
jump onto a pillar, the pressure pad and the log each give 5 Agility experience. It comes as the player is let
go, two ticks after the last move; a pad pays one tick after the dive, a tick before the player is let go. A jump onto a
pillar lets the player go the same way, and a walk click on that tick steps on the next; the next jump, clicked on that
tick or a tick later, comes 4 ticks after the last (ticks 42-62 and 73-97). The squeeze (ticks 116-118) gives none,
and neither does walking off the last pillar (ticks 99-105). The Wiki has no figure for any of them.

Not recorded, so they give nothing here: the vines (swing and walk-on), the gaps, the slopes of the tank route,
the monkeybars and a failed crossing.

### Looking into the holes of Kruk's Dungeon

Wiki (Hole): `Look-in` tells whether other players are in that hole's section, `Look-in-all` looks into every section. It
gives no list of sections: the four caverns, and holes 4 and 5 sharing one, are from the collision map. Recorded:

- `Look-in`, nobody: "You peek down and see no adventurers inside this section of the caverns." (rsprox 241/900138 tick
  163, main world, hole 2; rsprox 237/1156 tick 22637, a Leagues world, hole 1).
- `Look-in`, one player: "You peek down and see one adventurer inside this section of the caverns." Only in two recordings
  that are not in the shared set, so it can't be looked up there (revision 243, main worlds, hole 2).
- `Look-in-all`, one player: "You peek down and see one adventurer inside one of the caverns." (rsprox 237/1156 tick 22639,
  hole 1, two ticks after the `Look-in` there saw none).

Ours, no recording shows them: "You peek down and see no adventurers inside any of the caverns." for an empty
`Look-in-all`; for two or more players, "2 adventurers inside this section of the caverns" (`Look-in`) and "2 adventurers
inside the caverns" (`Look-in-all`), so the digits and the `Look-in-all` ending are both ours.

### Kruk's form and Glough's laboratory (Chapter III)

The trapdoor takes any greegree off, and greegrees work again by the monkeybars ([docs](../../greegrees.md)).
Only Kruk's form gets a grip on them (Transcript, Monkeybars). The laboratory's stunted gorilla is the
player's own, at Quest Helper's tile. On it the player fights the tortured gorillas in the lower room, down the
stairs (12263), and steps off on a holding area. The passage leads back to Kruk's Dungeon.

- The stairs down need the gorilla until the three are beaten, and the holding areas work after that
  (Transcript). The passage needs the player to get off first (Wiki); its message is ours.
- On the gorilla the player has its levels (Wiki: "using your stunted gorilla's stats"): Attack 180,
  Strength 90 and Defence 110, from the cache's rider, `mm2_player_gorilla` (7099).
- After a logout only the gorillas still to be beaten are there.

After the quest the same way leads to the hunter area ([Maniacal monkey (Hunter)](https://oldschool.runescape.wiki/w/Maniacal_monkey_(Hunter)):
"investigating the jungle grass", over the monkeybars, "then continue north through the passage"). The player
lands at (2911, 9095), the tile beside the passage as in the laboratory (ours).

### Riding a stunted gorilla

`server/plugins/quests/monkeymadnessii/Ride.MonkeyMadnessII.js`. No recording shows it. In the hunter area a player in
Kruk's form climbs on any of the stunted gorillas, and a maniacal monkey trap is set only from its back (Wiki:
"To set a trap, mount a stunted demonic gorilla while holding the Kruk monkey greegree"). Here and in the
laboratory the rider looks like the cache's `mm2_player_gorilla` (7099).

- Every holding area lets the player off, and the passage out needs that first (Wiki).
- Leaving the area any other way, taking the greegree off, dying or logging out ends the ride.
- Climbing on says the laboratory's line (Transcript).
- Ours: the gorilla climbed on stays where it is, and the refusals' messages on foot, on the trap and at the passage.

The trap is a banana on a large boulder (`Traps.Hunter.js`, kind `monkey`). A monkey within reach walks to the
boulder's edge, through whoever stands there ([docs](../../entity-collision.md)). It is caught 41% of the time at
level 60 and 89% at 99, for 1,000 Hunter XP and a damaged tail, or an undamaged one 1 in 5,000 with its own line
(Wiki). A miss leaves the bare boulder, free to set again. The banana goes either way, and with Dismantle (ours).
Not built: a caught monkey is hidden for a while instead of walking on while its tail grows back.

### The Stronghold's gorillas (Chapter IV)

Four tortured gorillas (7097) come in for the player once Nieve is recruited. Recording 920747 (revision 243, rsprox.com)
shows one appear at (2438, 3455) and walk to the player a tile a tick, then fight; ours: the other three come in
beside it, and they go on walking until they are within six tiles, wherever the player stands. They are the player's
own, gone on logout, and a logged-out player gets them again when talking to Nieve.

Nieve follows the player (7109, the player's own, one each) from the recruiting until the four are beaten. Wiki: she follows and "attacks only the last monster you fought", once the player has taken a few of its hits. No recording shows her at this point (the only 7109 recording is a walk after the quest), so the timing is ours: she joins after three ticks of the gorilla fighting the player, hits every four ticks for 0 to 7, only at the player's own gorillas, and her blows leave it one hit point, so the kill, its credit and everything it gives stay the player's and she changes no experience or loot. She is gone with a death, a teleport out of the Stronghold, a logout and the end of the stage; she swings the spear stab (1711, human_zamorakspear_stab) when she hits, ours: the cache holds only a guess for 7109 and no recording shows her in a fight, so her boss-fight form's ordinary weapon swing is used.

### The Crash Site cavern at the quest (Chapter V)

`server/plugins/quests/monkeymadnessii/Cave.MonkeyMadnessII.js`. Wiki (Quick guide): the fight in the cave "takes place
in an instance"; four tortured gorillas wait outside ("use Magic and Ranged", "you can run past them"), inside the
player fights two tortured and two demonic gorillas, and "when you kill one of the tortured gorillas, a demonic gorilla
will jump down into the fight". The Wiki does not say the cave can be entered before that part of the quest. So from the
Garkor's breach to the end of the cave the player is in their own copy of the cave, with those six, and only the two
inside count; the cave's static gorillas stay for everyone else and after the quest. Ours: where each stands (the
tiles of the static gorillas of the same cave), that what is left outside goes when both pairs are beaten, and that a
player who leaves, logs out or dies is put in a fresh copy that holds only what is still to be beaten (the kills are
saved). A logout is saved at the real cavern's landing. A death puts the grave (and, for an Ultimate Ironman, the drops) outside the instance, on the tile at the cavern's entrance where the rope leads out (Wiki, Quick guide: the gravestone stands outside the instance next to Garkor; the exact tile is ours), where a player at this stage can walk to it. A Hardcore Ironman's death there is an ordinary one. A save made at the real cavern at this point of the quest is put into a copy at the next login.
Once Glough is beaten, the cavern's Enter is the recorded teleport to the real cavern, with its demonic gorillas, and no copy is made.

### Glough (Chapter V)

Glough attacks every six ticks. Melee (4666) lands one tick after the swing, with a splash
and knockdown. His stamp (7183) sends rocks along the line to the player and lands after two
ticks. His spell (7176) holds the player for five ticks, moves them on tick two and hits on
tick five. He keeps his target through the move.
Between rooms, while he walks to the next one, he cannot be attacked and nothing hurts him (hits already on
their way, poison, recoil); the fight goes on from where he arrives. This is ours: no recording or Wiki text says
whether he can be hurt on the way.

| Room | Adjacent | At range |
|---|---|---|
| One | Melee | Walks into reach |
| Two | Melee or stamp, weighted 1 to 2 | Stamp |
| Three (stationary) | Melee or stamp, weighted 1 to 2. After taking damage he can also cast, with weights 1 to 2 to 1. | Stamp or spell, weighted 1 to 2 |

#### Which source each value follows

The [Glough infobox](https://oldschool.runescape.wiki/w/Glough_(monster)) gives 575 Hitpoints,
a normal melee maximum of 61 and a six-tick attack interval. The
[Monkey Madness II guide, Chapter V](https://oldschool.runescape.wiki/w/Monkey_Madness_II)
supplies the phase-specific rules below. The PR reviews checked these sources on 2026-12-20.

- In room two, Protect from Missiles limits a stamp to 21. The raw maximum of 42 is inferred
  from the plugin's half-damage prayer model.
- In room three, a damaging melee hit knocks the player back and can deal up to 66.
- He can cast from range. Beside the player he needs to have lost health since his last spell.
  Recoil counts and zero damage does not. A pull brings the player into melee reach unless
  blocked by terrain.

The attack weights, standing tiles, animation timing and direction of the spell use the
author's account of five brazier rematches (about 330 attacks, 51 spells). A melee majority
among the last seven incoming hits, including misses, produces a throw. Otherwise he pulls.
The exact throw distance, treating magic like ranged, the room-three stamp and spell maximum
of 44 and the 11-tile spell range remain estimates. Retreats still use walking.

**The recordings behind these values are the PR author's own and are not in the public
archive.** The project's rsprox index (revisions 223-243) has no recording of this fight: no
recording names Glough's demon NPC, and the two that have Zooknock (243/923545, 243/930086) have
no Glough. The author gave no recording ids, dates or world type; the only part a reviewer can
read is one excerpt in the PR (#7675), revision 243.1, name-free, of a throw and then a pull
in room three (condensed here; the full excerpt is in the PR body):

```
[434] player human_levitate (7208), delay 15; Glough (7102) giant_basic_spell_loop (7176), delay 15
[436] player moved (2076, 5651) -> (2076, 5655): exactmove delay2=24 (4 tiles), human_blown (368)
[437] player human_blown_end_getup (785)
[438] Glough sequence -1
[439] player hit 0
[453] player 7208, delay 15; Glough 7176, delay 15
[455] player moved (2076, 5651) -> (2076, 5650): exactmove delay2=6 (1 tile), 368
[456] player 785
[457] Glough sequence -1
[458] player hit 0
```

The excerpt supports the five-tick sequence. It cannot establish the world type or dates of
the rematches. Under the source rules in `server/docs/agents/sources.md`, the Wiki
takes precedence on the disputed mechanics until qualifying evidence is available.

The local transcript readers are `scripts/rsprox-glough-attacks.cjs`,
`scripts/rsprox-glough-pushpull.cjs` and `scripts/rsprox-glough-timeline.cjs`.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q076); PRs: [#1143](https://github.com/RSPSApp/tsps/pull/1143).
