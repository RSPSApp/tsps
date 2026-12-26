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
lamps rubbed. Numbers below without a recording's name are its ticks. Captain Shanks (stage 15) was
not recorded; his lines come from the Wiki transcript. The dialogue record is osrsreboxed-db PR #202.
Checked again on 25 December 2026 against the public recordings below.

## Public recordings

All on rsprox.com, revision 243, normal worlds, cited by their first eight characters.

| Recording | Date, world | What it plays |
| --- | --- | --- |
| [e7f12737](https://rsprox.com/recordings/e7f127373dd146d79ac1b1603ea7f384/?from=380&to=2010) | 2026-12-19, 407 | the start to Sanfew's deal (0 to 80), t385-t2005 |
| [fc1f7ab9](https://rsprox.com/recordings/fc1f7ab9c36e4a679f535cbdc740a0b3/?from=380&to=3290) | 2026-12-20, 452 | the start to Rantz (0 to 115), t384-t3282 |
| [a21ec6db](https://rsprox.com/recordings/a21ec6dbc3d6490bac21c937a4a143b1/?from=5230&to=9520) | 2026-12-17, 409 | the start to the animate rock scroll (0 to 145), t5238-t9515 |
| [7f3bb30e](https://rsprox.com/recordings/7f3bb30ef5774ffe830869429df59511/?from=2700&to=6450) | 2026-12-21, 352 | Gnormadium to both lamps (115 to 285), t2725-t6440 |
| [c5626bac](https://rsprox.com/recordings/c5626bac1a624b5ba2c357712bce254c/?from=1&to=2870) | 2026-12-17, 410 | the first cast to both lamps (145 to 285), t21-t2864 |

[c5ebcfaa](https://rsprox.com/recordings/c5ebcfaaf93d46f9bb935590bfaf8742/?from=16100&to=16399) (revision 242, 2026-11-10, world 309) does not
play the quest; it has Cromperty's answers about his teleportation block, which this page repeats.
[rsprox.net 466](https://rsprox.net/download/466) (revision 233, 2025-09-11, world 367, normal) has the quest complete at login and plays none of
it; it seals four airtight pots and opens two.

## How the quest plays

**Stages.** Varp 416 (`onesmallfavour`) takes live's values. Yanni's lamps box sets 280 when it is
continued (t8486: the completion message, jingle 154, the scroll and the points). The quest is
complete at 285, the cache's end state, set when the second lamp is rubbed (t8529). The Wiki has
the quest green in the list, and King's Ransom and Swan Song startable, only then. At 280, Yanni
gives back a lamp the player has nowhere: one in the bank, on the floor, in a grave or at Death's Office still
counts as owned. The
Wiki says he does; the wording is ours (the finish's box). Only two lamps ever pay: past two, a
lamp's Rub refuses with our own message and keeps the lamp. Saves from
the earlier plugin's numbering are migrated on login (`one-small-favour:save-version`). A save that
finished on it (285) counts the lamps it still owns as unrubbed; save version 3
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

**Hand-outs.** What a box hands over or takes goes with its continue and the stage, not as the box shows:
the blunt axe (e7f12737 t527), the herbal tincture (t1375), the weather report (c5626bac t909, t1014),
Seth's cages (t1894), the sharpened axe (t2315) and the log for it (t2622), the vane's three broken parts
(t576). The clay, both mattresses, the oxide and the breathing salts come as their boxes show. A box closed
before its continue leaves the pack and the stage as they were.

**The Apothecary.** A one-tick empty box with no continue stands where he turns to look, picks the salts up
(827) and stumbles (846): e7f12737 t1385, t1400, t1404. At 62, a talk left before the pot is smashed, he
is asked "What about the breathing salts for Horvik?" and gets them out again (t1406-t1433).

**Menus.** Sanfew's has "A dwarf I know wants to become an initiate." only once he has been asked "Do you
accept dwarves?" (e7f12737 t1911-t1923, fc1f7ab9 t1892-t1904). Cromperty goes straight to his questions
for a player without the essence claim (7f3bb30e t3442-t3451, a21ec6db t9479-t9495). Arhein introduces himself
first to a player he hasn't met (a21ec6db t7439-t7455).

**Scenes.** The sculpture pan (fc1f7ab9 t2779-t2788: song 147, jingle 146, four camera shots) starts a tick
after the player comes up the passage to 2608,9834, and their walk goes on after it (a21ec6db t7780-t7792). The light switch (7f3bb30e t2973-t2990): the chat closes
for ten ticks while the camera sweeps the lights, and the camera is back with the player's last line. The
casts: the walk to 2616,9835, and three ticks after its last step (two after the click, for a player already
there) "You prepare to cast the spell..." (c5626bac t21-t33, t189-t200, 7f3bb30e t3912-t3919, t3977-t3984). The second cast hits the wall (map animation 160, c5626bac t196, 7f3bb30e t3980).
Each holds the player while it plays, and their clicks do nothing, as live drops them (fc1f7ab9
t2780-t2788, 7f3bb30e t3915, t3980).

**Petra** comes out four ticks after the second cast and talks; she wanders as she does (c5626bac
t205-t240). The player is free by then: a talk left at 155 leaves her standing there, Talk-to has it again
from the start, and the scroll only says "You're a little too busy fighting to cast that right now."
(7f3bb30e t3984-t4022). She goes with the player's last line.

**The vane.** On an anvil: the hammering, the mended part a tick on, its box a tick after that. The pillar
and the directionals pay Smithing XP (the pillar 333 and the directionals 333, c5626bac t673 and t696; the
directionals 334 and the pillar 333, 7f3bb30e t4425 and t4443; 333.3 each is inferred) and set bits 17 and 19 of
varp 417; the ornament does neither. The mended part is in the slot of the broken one used. 185 comes as the last fitted part's
own box is continued, and nothing is said in the chat after the box that follows (c5626bac t772-t782).

**The roof.** The ladder and the trapdoor play the reach (828, delay 10), and the player is on the other floor a
tick later (c5626bac t510-t511, t587-t588, 7f3bb30e t4332-t4333, t4389-t4390).

**The airtight pot.** A lid slides onto a pot at once, in the pot's slot, whichever is used on the other
(c5626bac t1645, 7f3bb30e t5366, rsprox.net 466 t2146, t3672). Open takes it apart: "You open the pot.", the lid in
the first free slot (466 t2267); with a full pack, "You don't have enough inventory space to separate the lid
from the pot." (466 t2468).

**The gang** attacks with sound 2567 (c5626bac t1385-t1423, 7f3bb30e t4973-t4994), from
`server/scripts/npc-recorded-sounds.json`.

**The scroll** shows the mahogany log at zoom 400, position 78,128, with jingle 154 (c5626bac t2837,
7f3bb30e t6427).

**Held scenes.** The sculpture camera sets `busy` (varbit 12393) one tick after it starts
(fc1f7ab9 t2779-t2780). Both casts (c5626bac t22-t33, t189) and the switch (7f3bb30e t2959-t2990)
set it at the start. The scene clears it when it lets the player go. Ordinary talks still lack this flag.

**Chat heads.** `server/plugins/quests/data/one-small-favour-chatheads.json` holds the animation of every
line of this page that a public recording has; they agree on each. A line none of them has keeps the default.
Seven lines break where live breaks them, and one opens with live's space (`Heads.OneSmallFavour.js`).

**Pigeon cages and pot.** The five cages come from the three spawns behind Jerico's house, which are back
at once (normal worlds: rsprox 229/2785 t312-t1480; rsprox.com, rev 243, 3dbbd0ed20244e8bbb768da411822849@440;
Wiki, Pigeon cage: respawn 0), and the pot from the Barbarian Village
helmet shop (Wiki). The quest lays none of its own.

**Ours** (no recording or Wiki value):
- The far sides of the area that starts the sculpture scene (2608-2624, 9833-9844).
- With the Slagilith up, the scroll gives the "too busy fighting" message recorded with Petra out.
- Leaving a scene early. A teleport, a death, a logout or anything else that moves the player ends it
  there: the camera and the walking are the player's again, the rock pile sleeps, and the stage stays. So
  does another chatbox, any modal window or an input prompt, even when answered in the same turn. The sculpture scene then plays
  again, and the scroll can be read again.
- A line, box or menu of the quest still open when the player has been moved away goes on to nothing, and so
  does one covered by another chatbox, a modal or a prompt. A creation menu stays mounted and opens only once. A lone box closes on its own
  continue. A forced move counts from its start (`Talk.OneSmallFavour.js`). The hammering and the climbs too.
- 333.3 Smithing XP for each of the two parts, from gains of 333 and 334.
- A second click on the vane, the anvil or the roof's ladder does nothing while the first is under way.
- A Smithing boost that runs out during the hammering: the part is not mended, with the refusal below.
- The eighth light's box and the last vane part's, left any other way than by their continue, settle 125
  and 185 all the same, as do a logout and a login: nothing would be left to use.
- Missing coins or pigeon cages end a sale without a handover. Gnormadium sells only the gem named
  in his offer, and only if the player still needs it and he has stock.
- A lost item is one the player has nowhere (`OwnedItems.Quests.js`): one in the bank, on the floor or in a
  grave is not handed out or sold again; found again before it is paid for, it costs nothing. Horvik counts
  the chicken cages the same way, and Tassie the lids and pots.
- Cromperty's second scroll: 100 coins as he says, taken as the player agrees. The transcript has no step for it.
- Petra goes with a logout, and when only the player's last line is left unread.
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
- **fixed** Petra stopped after one step on the rock pile's tile and then walked a scripted way out. The
  public recordings have her wander freely while she talks; she now does.
- **fixed** The quest list's overview showed no start sentence for the quest.
- **fixed** (review) An Escape before the last vane part's box left the quest at 180 with every part
  fitted; leaving that box now settles 185. Cromperty took the oxide before the box that sets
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
- **open** The rock pile woken by the first cast is shared by everyone, as on live (c5626bac t31-t38).
- **fixed** Johanhus's welcome and the Apothecary's "No, I can... I can order plenty" are live's words
  (e7f12737 t892, t1447; `Heads.OneSmallFavour.js`; a21ec6db t6452, two days older, still has the
  Apothecary's as the transcript does). The transcript page differs, so they belong in osrsreboxed-db too.
- **open** Sanfew's menu has "Chat regarding Eadgar." on live (e7f12737 t1902), "Ask questions relating to
  Eadgar." here: his own page has those words, and osrsreboxed-db is where to change them.
- **open** The jungle forester's menu differs between recordings (e7f12737 t508 has "Who are you?", fc1f7ab9
  t511 "Have you seen any Kharazi tribespeople in the jungle?" in its place); what decides it is not known.
- **open** With Current Affairs under way or done, Arhein's menu at 88 and 190 has "I think I might have
  misplaced that duck." and a "More options..." page (fc1f7ab9 t2502, 7f3bb30e t4670). Ours hasn't.
- **open** A gang member's kill counts a tick before it drops its bones, the Slagilith's a tick after its
  drop (c5626bac t1391, t185). Both count with the drop here.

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
