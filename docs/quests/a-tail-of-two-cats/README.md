---
quest: A Tail of Two Cats
key: a_tail_of_two_cats
status: in-progress
tested: 2026-12-30
tester: agent
model: Codex
commit: 5f37a7024851b07520713c3eb825cd7cf8421258
cache: osrs-243_2026-12-09
start: fresh
travel: not run
---

# A Tail of Two Cats

Three public recordings on rsprox.com (revision 243, normal worlds, 2026-12-01) play the quest from
start to finish: `dee90af81a064f0c9aef3eb9bf6127e5` (Unferth to Reldo), `f9b30c6f79494ebc8a358e863230864c`
(Bob's memory to the cure) and `91ccd60ef3f64047adcb3029131b470a` (Bob's holiday, the end and the present).
The plugin follows the recorded route. The tests
`server/tests/tail-of-two-cats-*.test.cjs` name the ticks. Only the second recording reaches the Sphinx choice
(t928). The player picks option 2 at t930 and sees the summary at t931. A full native route was not replayed in a client.

## Findings

- **checked** The durable-to-wire map is explicit and matches the helper: 1→5 (Hild), 2→15
  (catspeak amulet), 3→20 (Gertrude), 4→25 (Reldo), 5→30 (Bob), 6→35 (Sphinx), 10→40
  (chores), 20→45 (Unferth ill), 30→50 (Apothecary), 40→55 (cure), 50→60 (Bob back), 60→65
  (finish), 70→70. Two steps between them: 10 once Hild has asked for the runes, 28 once Reldo
  reads until his talk ends (25 again if interrupted). Every value resolved a helper step and the returned step matched the plugin's
  stage meaning; cache DB row 142 completes at **70** and the completion stage is 70.
- **checked** The five chore sub-varbits (`twocats_chores_*` 1029-1033) and the Bob/Neite
  visibility bits (6144, 6145) are re-sent from `player:bootstrap-complete`, so the cache
  object/NPC transforms survive the login bootstrap.
- **accepted difference** Bob roams from his spawn at Unferth's house (spawned alone at server start)
  in legs to random reachable tiles, kept inside a box over Misthalin, Asgarnia and the northern
  desert (Wiki) that also takes in the Kandarin tiles recordings show him on (Catherby; and, on
  members' worlds at revisions 241-243, East Ardougne, Seers' Village and Camelot, so the west
  edge is x 2638, wider than the Wiki's region); how often he sets
  off, how far a leg goes, when a stalled leg is given up and the box's edges are ours
  (`tailoftwocats/Roaming.TailOfTwoCats.js`). He is the world's only Bob.
  The catspeak amulet(e)'s Open/Locate opens its compass
  (interface 48) and lights the eyes and mouth when the nose points at the nearest Bob; the
  choices no source shows are listed in `tailoftwocats/Locator.TailOfTwoCats.js`.
- **accepted difference** The potato patch grows in 20 minutes here (Wiki: 15-35), as the plugin
  header says.
- **accepted difference** The Sphinx's long cutscene plays as a talk with its stage directions in
  the chat. The long version is unverified. The summary is as recorded.
- **recorded** Bob and Neite's holiday starts at tick 508 of `91ccd60ef3f64047adcb3029131b470a`.
  Track 484 starts at 509. The carpet (513), the King Black Dragon's lair (548), the return carpet
  (615) and the ship (680) each use a private map. The carpet dialogue runs on a timer. The lair
  and ship lines wait for Continue. The player returns outside Unferth's house at 712 and advances
  with "Phew!" at 717.
- **recorded** The ranger's bones (526) appear at (2268, 4696, 0) at tick 601. The second
  [recording](https://rsprox.com/recordings/8733c804f4c8487eb660ac96337e6d37/?from=602&to=603)
  shows the same pile at 602. Both packets specify a 100-tick reveal and 200-tick lifetime.
  Neither player waits for the reveal. The bones stay in the private lair as a scene prop.
- **differences** Scenery options stay visible. The follower can return before the recorded kitten
  (722). The scene leaves area music and recent quest updates to the existing systems.
- **inferred** A death, teleport, disconnect, shutdown, displacement or replacement window interrupts
  the holiday without advancing it. Bob can tell the story again. We have no public recording of
  an interruption. The tests cover shutdown even when the server stays online. A save made inside
  one of the scene's copies and then a crash bring the player back outside Unferth's house.
- **checked against the recordings** The start line and message, Hild's enchantment, Reldo's reading,
  Unferth's hair, the chatheads and line breaks, the scroll, the present and its lamps.
- **ours** What cuts a talk short (a death, a move, a teleport, a logout, a window): the talk is over
  and can be had again. A displaced conversation never resumes.
- **recorded** The quest shows 15 and Unferth's hair shows 2 as Hild casts (t16788).
  Two ticks later she replaces the worn amulet in slot 2 and takes five death runes (t16790).
- **ours** The exchange saves stage 2. The same exchange in a carried slot or with a full
  pack is inferred. A cast can finish after movement or another window ends the talk if
  the player remains online, the plain amulet stays in place, five runes remain and no
  enchanted amulet is owned. Otherwise Hild can try again.
- **layout** At t16760 Hild’s line breaks after “he”. The test checks the sent text with a
  substituted name. Other name widths can change the visible wrapping.

## Capture-search note (rsprox.net archive, 2026-11-03)

Varbit 1028 returns three submissions (3274 revision 234, 1710 revision 227, 1149 revision
237) but those are login writes of varp 568; none of the three decoded files contains any
`started a new quest` message at all, let alone this quest's. Submission **3219** (revision
232) has two text hits for the name and no start/completion line
(`rsprox-3219.bin` SHA-256
`62F8098DDBDB06A6DECF4951D279F584C928953E1D6BB7C5A73CCCBA85AAB4DA`). NPC 8034 (Bob) returns
**0**, and the `twocats_chores_*` hits all resolve to the same login varp write.

## Runs

### 2026-12-27 — source and recordings

- The three recordings above were read tick by tick against the plugin, and what differed was
  changed; the tests play each part, and the quest from start to end, with the client's own packets.
  No client was run.
- **Not checked:** the doctor's outfit (the recorded player wears the nurse's) and anything that
  interrupts a talk, which no recording shows.

### 2026-11-03 — source/cache/helper audit

- **Start:** none played. A fixture account was moved through every durable stage with
  `::quest` to compare the wire value and the helper step; it is not a playthrough.
- **Wire:** varbit 1028 `twocats_quest` in varp 568 bits 0-6; cache DB row 142 completes at
  **70**. Wire values listed above; all are helper keys.
- **Rewards (source):** 2 Quest Points, a Doctor's or Nurse hat, and a present containing two
  antique lamps (2,500 XP each, skills 30+) and a mouse toy; the plugin matches the Wiki.
  Not observed live; the 5 Kudos are not modelled.
- **Not checked:** the whole route (Unferth, Hild, amulet enchant, Bob, Gertrude, Reldo,
  Sphinx/Neite, five chores, Apothecary disguise and cure, Bob's return), cutscenes, hat
  recovery, full-bag present, repeat/relog, post-quest dialogue, visuals and jingle.
