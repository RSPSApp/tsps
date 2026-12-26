---
quest: One Small Favour
key: one_small_favour
status: passed-with-issues
tested: 2026-12-10
tester: agent
model: claude-opus-5-5
commit: ed66d3547f
cache: osrs-243
start: fresh
travel: travel_to
---

# One Small Favour

Rebuilt against a revision 243 RSProx recording of a whole run, from the start at Yanni to both
lamps rubbed. Numbers below are its ticks. Captain Shanks (stage 15) was not recorded; his lines
come from the Wiki transcript. The dialogue record is osrsreboxed-db PR #202.

## How the quest plays

**Stages.** Varp 416 (`onesmallfavour`) takes live's values. Yanni's lamps box sets 280 when it is
continued (t8486: the completion message, jingle 154, the scroll and the points). The quest is
complete at 285, the cache's end state, set when the second lamp is rubbed (t8529). The Wiki has
the quest green in the list, and King's Ransom and Swan Song startable, only then. At 280, Yanni
gives back a lamp that was dropped and not used; a lamp in the bank still counts as owned. The
Wiki says he does; the wording is ours (the finish's box). Only two lamps ever pay: past two, a
lamp's Rub refuses with our own message and keeps the lamp. Saves from
the earlier plugin's numbering are migrated on login (`one-small-favour:save-version`). A save that
finished on it (285) counts the lamps it still owns, carried or banked, as unrubbed; save version 3
gives a version 2 save, which counted both as used, the lamps it still owns back.

| Stage | Set by | Tick |
| --- | --- | --- |
| 5 | Yanni's "Yes." | 246 |
| 10 / 20 | The forester's blunt axe box / Brian keeps the axe | 456 / 925 |
| 25-70 | Aggie, Johanhus, Fred, Seth, Horvik, the Apothecary, Tassie | 1170-2429 |
| 75-90 | Hammerspike, Sanfew ("Yep, it's a deal."), the Guthix rest, Bleemadge, Arhein | 2805-3533 |
| 95 / 100 | Farsight / searching the sculpture | 3710 / 3815 |
| 105-120 | Cromperty, Tindel, Rantz, Gnormadium | 3940-4466 |
| 125 / 130 | The eighth light placed / Gnormadium's switch line | 4963 / 4973 |
| 135-145 | Rantz's mattress, Tindel's iron oxide, Cromperty's scroll | 5085-5284 |
| 150 / 152 / 155 / 160 | First cast / the Slagilith dies / second cast / Petra's last line | 5449 / 5524 / 5552 / 5582 |
| 165-185 | Farsight's quarrel, the vane searched, loosened, parts taken, fixed | 5708-6168 |
| 190-230 | The report, Arhein, the T.R.A.S.H., Sanfew, the gang (one kill per five) | 6206-7193 |
| 235-275 | Tassie's lid lesson, salts, Horvik, the cages, Jimmy, Aggie, the axe, the log | 7366-8281 |
| 280 / 285 | Yanni's lamps box / the second lamp | 8486 / 8529 |

Varp 417 holds the landing lights (taken and fixed bits, all lit), Petra's camera bit, the vane's
three parts, and the gem supply counters, as the cache's `osf_*` varbits lay them out.

**Scenes.** The sculpture pan (t3787-3797: song 147, jingle 146, four camera shots), the light
switch (t4973-4989: the chat closes for ten ticks while the camera sweeps the lights), both casts
(t5442-5454, t5545-5556), Petra walking out (t5564-5570) and the vane's own animation (t6168).
Each holds the player while it plays and ends cleanly if the chat is closed early.

**Pigeon cages and pot.** The five cages come from the three spawns behind Jerico's house, which are back
at once (normal worlds: rsprox 229/2785 t312-t1480; rsprox.com, rev 243, 3dbbd0ed20244e8bbb768da411822849@440;
Wiki, Pigeon cage: respawn 0), and the pot from the Barbarian Village
helmet shop (Wiki). The quest lays none of its own.

**Ours** (no recording or Wiki value):
- The sculpture scene triggers on entering the chamber (2604-2624, 9826-9844). Live started it
  as the player neared, at 2608,9834.
- The scroll is cast from up to 6 tiles from the sculpture. The capture cast from 5.
- Heating a bowl or cup of water on a fire or range gives our own message; the Wiki gives none.
- Brewing Guthix rest after the quest has started but before Sanfew's lesson gives our own
  message. Before the quest, it gives the Wiki's.
- The start refusal names the requirements in our own words.
- A hand-out to a full inventory lands on the floor. Live's behaviour isn't recorded.
- Each gang member counts once toward 215-225; a respawned member killed again adds nothing.
- The roof ladder (Agility 36) and an anvil repair (Smithing 30) refuse below level, boosts
  counting, as the Wiki's Seers' Village requirements say. The refusal messages are ours.

**Not covered.**
- The Wiki's stepwise herb-tea mixes (items 4464 onward). Guthix rest is made in one step from
  a cup of hot water holding all three herbs, as the capture did.

## Findings

- **fixed** Gnormadium and Captain Bleemadge were spawned twice: npc-spawns.json already places
  their multinpc parents (1359, 6090), the ids live clicks. Fixed in this branch.
- **fixed** Picking Jimmy's cell from outside answered as Open; live says the gate is unpickable
  from this side (t1471, t7965). Fixed in this branch.
- **fixed** Captain Bleemadge kept the Guthix rest: the hand-over box moved the stage to 86 before
  the step that takes it. The tea now goes as that box is continued, with no cup back (t3297).
- **fixed** Searching the vane with room gave the three parts and then the no-room box too.
- **fixed** The NPCs' everyday options the dump leaves empty ("Chat about Gliders", Captain
  Shanks's "Hmm, I'm interested in a boat trip.", ...) ended the chat; they now go on to the NPC's
  own talk. The NPC's greeting plays twice on that path: live's isn't recorded.
- **fixed** Petra stopped after one step: the rock pile, back on its tile since t5459, blocked her.
  She now walks to 2617,9836 as live does (t5566-5570).
- **fixed** The quest list's overview showed no start sentence for the quest.
- **fixed** (review) An Escape before the last vane part's box left the quest at 180 with every part
  fitted; 185 now comes with the third fitting. Cromperty took the oxide before the box that sets
  145. Boosted levels were refused at the start. Paid hand-outs to a full inventory kept the
  coins and lost the item. The quest counted as complete at 280.
- **fixed** The Slagilith took full damage from any weapon. It now takes a third of the damage of a
  player not wielding a pickaxe, here and in the Nightmare Zone
  (`server/plugins/npcs/Slagilith.plugin.js`; Wiki: Slagilith; Mod Ash, 21 January 2020).
- **fixed** The Slagilith stayed until it died or the player logged out. It now goes five minutes
  after it rises (Wiki: "The Slagilith will disappear within 5 minutes after it is summoned."; the
  exact five minutes are ours); another cast brings a new one.
- **fixed** (#8752) After Big Chompy Bird Hunting, Rantz shows as 14794 (multinpc 1470, varp 293 at 65), which the
  quest didn't list: he asked the favour, but agreeing left the quest at 110 and Gnormadium kept his everyday talk.
  The recording's Rantz is 14794 too, and agreeing sets 115 (t4359).
- **open** The rock pile woken by the first cast is shared by everyone; logging out mid-wake is
  handled in code but has no test and was not probed in game.
- **open** A herbal tincture dropped and replaced by the Apothecary can be picked up again, so the
  player holds two; Horvik takes one.

## Runs

### 2026-12-10 · agent · claude-opus-5-5

- **Start:** fresh account with Rune Mysteries, Jungle Potion, Druidic Ritual and Shilo Village
  set complete, skills from `::master`, placed at Yanni with `::tele` (the only teleport).
  `::infhp` was on for the Slagilith and the gang.
- **Route:** Quest Helper's order from Yanni to the lamps, by walking, gliders, ships, ladders
  and trapdoors; every fight was fought.
- **Result:** varp 416 went 0 to 285 in live's order; 2 quest points, the steel key ring and two
  lamps (10,000 XP each), once. Stage, points and inventory held through a relog and the save.
  Three recovery paths (tincture, iron oxide, weather report) worked.
- **Found and fixed:** the Guthix rest, the vane search and Captain Shanks above; the three
  scenes were then filmed (sculpture pan, light switch, Petra's release).
- **Not checked:** gems crushing while cut. Petra's walk and the
  talks after completion with Horvik, Phantuwti and Bleemadge were checked afterwards.
