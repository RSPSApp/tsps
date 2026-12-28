---
quest: Devious Minds
key: devious_minds
status: passed
tested: 2026-12-23
tester: agent
model: claude-opus-5-6
commit: ea4bc45637
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to (walks skipped)
---

# Devious Minds

Aligned with a whole-quest recording (RSProx local recording 1003239, revision 243: the monk's first talk at tick
203, the theft at 882-930, completion at 1471). The plugin is
`server/plugins/quests/quests/DeviousMinds.Quest.js`; the cutscene and the journal are in
`server/plugins/quests/deviousminds/`. The words are the "Devious Minds", "Monk (Devious Minds)" and "High Priest
(Entrana)" transcript pages, with the High Priest's repeated last talk added from the recording in osrsreboxed-db.

## Stages (varbit 1465 devious_main, varp 622)

| Value | Set by (recording tick) |
| --- | --- |
| 10 | the monk's "Yes, now pay attention." is shown (t220), not the choice before it |
| 20 | the bow-sword is handed over, with its box (t485) |
| 30 | the monk's line that gives the orb is shown (t502); the orb itself comes with the box after it (t503) |
| 40 | the orb's pouch is placed on Entrana's altar; the theft starts (t882) |
| 50 | the High Priest's line that sends the player after the monk is shown (t943) |
| 60 | the dead monk is searched (t1146) |
| 70 | the High Priest's "This is not good." is shown (t1322) |
| 80 | the end of the report to Sir Tiffy (t1471) |

Beside it: `devious_altar` (1466: 1 with the pouch, 2 scorched, 0 again once complete), `devious_monk` (1467: 2 gone
from the theft's start, 1 dead at Paterdomus once the priest has spoken, 2 after the second report),
`devious_monk_met`, `devious_monk_orb_given` and `devious_cutscene`.

The plugin's own stages 2, 3 and 5 (blade ground, sword strung, orb in the pouch) are not sent: live has no value for
them.

## Facts the plugin relies on

- **Start.** Low Smithing, Runecraft or Fletching is warned about before the menu and doesn't stop the start by
  Smithing alone; the prerequisites do (Wiki transcript).
- **Whetstone.** Using a mithril 2h sword on Doric's whetstone grinds it: seq 2999 and sound 1485 a tick after the
  click, the blade and its box on the next. The whetstone's own Use asks first (Wiki transcript, not recorded).
- **Stringing** takes a bow string or a charge of the bow string spool (Wiki), plays sound 2606 and gives 50
  Fletching experience.
- **The orb** goes only into a large or colossal pouch that isn't degraded (Wiki). The small pouch's refusal is recorded;
  the medium and giant ones' are the Wiki transcript's. Fill on a pouch does the same as using the orb on it.
- **Entrana.** The monks don't notice the orb in a pouch; the bare orb is refused.
- **The theft** (t882-930) plays in a private copy of the island. The tick table is the header of
  `Cutscene.DeviousMinds.js`. However it is left (logout, death), the pouch is gone and the High Priest has
  the next talk; a logout leaves the player by the altar, a death takes its usual respawn without his talk opening.
- **Colossal pouch.** The Wiki says only that it survives the blast. Giving it back as the plain pouch when the orb is
  placed is our decision.
- **Lost on death:** the bow-sword, the orb and the large pouch with the orb (Wiki item pages). The monk gives another
  orb when it is lost. A colossal pouch with the orb is kept as any other: its Wiki page doesn't say.
- **Rewards:** 1 quest point, 6,500 Smithing, 5,000 Fletching and 5,000 Runecraft experience; jingle 154.

## Not recorded

Medium, giant and colossal pouches with the orb, the whetstone's Use, Check on the orb's pouch, Wield on the
bow-sword, a start without the requirements, and the journal before the start, between the theft and the High
Priest's talk, and when complete. Live also hides loc options during the theft (hidelocops); this server has no
such packet.

## Findings

- **open** Fill with the loose orb held puts the orb in the pouch even when essence is held too. The recorded Fills
  (t623, t636) had no essence, so live's order isn't known.
- **fixed** (2026-12-25) An item no plugin takes gave no "Nothing interesting happens." on an NPC, here the orb's pouch
  on an Entrana monk (t831). Shared: `UseItemPacketListener.itemOnNpc`.
- **open** Entrana's monks heal without "You feel a little better." (t841). Shared code.
- **fixed** (2026-12-27) The altar wrote "Prayer points" where live has "Prayer Points" (t796).
- **fixed** The quest rating box (interface 983) opens with the scroll (t1471; [quest completion](../../quest-completion.md)).
- **open** Sir Tiffy: "Something else." then "Do you have any jobs for me yet?" closes the chat when Wanted! is done
  and The Slug Menace is not; his transcript page points on to that quest.
- **fixed** The monk's first talk went on into his second greeting before the start menu.
- **fixed** Two of the theft's monks set off a tick late; an empty message box stayed up during the scene; a second
  click on the whetstone started the grinding again.

## Runs

### 2026-12-23 · agent · claude-opus-5-6

- **Start:** a new account by the monk at Paterdomus, prerequisites complete, Smithing 64 (boosted with a stout),
  Fletching and Runecraft 50. No teleport command, stage setting or item grant after the first talk.
- **Route:** Doric's whetstone, back to the monk, the Mage of Zamorak and the Abyss, the law rift and altar, Entrana's
  church, Paterdomus, Entrana by boat, Sir Tiffy in Falador Park.
- **Result:** varbit 1465 at 80; 1 quest point, 6,500 Smithing, 5,000 Fletching and 5,000 Runecraft experience, once.
  A repeated talk, a relog and the saved account were checked. The cutscene and the scroll were watched as clips. The
  "fixed" findings above came from this run and its clips; the first talk was played again after the fix, the
  others are covered by tests.
- **Not checked:** sounds and jingles by ear, a real death with the quest's items, a dropped connection, the bow
  string spool in game, Secrets of the North.
