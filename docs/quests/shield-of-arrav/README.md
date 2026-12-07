---
quest: Shield of Arrav
key: shield_of_arrav
status: passed-with-issues
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 1d8d2bbe5
cache: osrs-243
start: fresh
travel: walk_to
---

# Shield of Arrav

Reworked against two revision 243 recordings of whole runs by two partners,
ShieldOfArrav-BlackArmGang ("BA") and ShieldOfArrav-PhoenixGang ("PH"). Numbers below are their
ticks. The earlier recordings are rsprox 1705 and 1710 (revision 227), 3218, and local 1001349,
1001350 and 1001353 (revision 240). A hand play-test is still to come.

## How the quest plays

**Variables.** The saved internal stages (0, 1, 2, 3, 4, 6, 7) are unchanged. Live's values are derived from them.

| Event | Phoenix varp 145 | Black Arm varp 146 | Tick |
| --- | --- | --- | --- |
| Continue past Reldo's book line | 1 | 0 | BA70, PH572 |
| Read the book | 2 | 0 | BA137 |
| Reldo's rumours line shows | 3 | 1 | BA261 |
| Baraek's 20-coin box | 4 | | PH948 |
| Straven's task line shows | 8 | | PH1176 |
| Straven's key box | 9 | | PH1281 |
| Continue past accepting Katrine's task | | 2 | BA640 |
| Katrine's crossbow box | | 3 | BA1180 |
| King Roald | 10 | 4 | PH1913, BA1468 |

| Varbit | Meaning | Tick |
| --- | --- | --- |
| 13716 | 1 started, 2 complete | BA70, BA1468 |
| 11510 / 11511 | Charlie asked about the gang / paid in full | BA442 |
| 11513 | The Weaponsmaster is dead for this player; 0 again at Katrine's hand-in | BA1072, BA1180 |
| 11514 | Shield half given: 1 Phoenix, 2 Black Arm | PH1748, BA1369 |
| 11515 / 11516 | Straven's two member talks | PH1322, PH1306 |
| 16795 | The lamp is used | BA1474 |

**Joining.** Both gangs can be investigated. Paying Baraek or taking a task doesn't commit the player;
handing in the report or the crossbows does.

**Gang doors** are pass-through gates in `Doors.plugin.js`. The player walks over and the door is back
two ticks later. Leaving is never refused.
- Weapons store: needs the key, carried or on the keyring. The unlock message comes on arrival and the door
  opens a tick later (BA1049-1050). Without it, a box says the door is locked
  (local 1001349 tick 669). The key used on the door works like Open (local 1001353 tick 471).
- Phoenix hideout: Straven stops anyone who isn't a member, with his own talk (PH1180, local 1001349 tick 639).
- Black Arm ganghouse: the Wiki gives "This door seems to be locked from the inside." to a player who hasn't
  joined and "The door is securely locked." to a Phoenix member. BA653 shows the second text to a player on
  Katrine's task. We follow the Wiki.

**Straven's menu** offers "I know who you are!" only once Baraek has told the player where the gang is:
present at varp 145 = 4 (PH1132), absent at 3 (BA1115, local 1001349 ticks 623 and 643).

**The Weaponsmaster** spawns as the multinpc 5211, which varbit 11513 hides. A player who killed him on
Katrine's task no longer sees him and can take the crossbows; others still see him.
He has the Wiki's stats and 350-tick respawn. Ours: his death counts only while that task is open, and joining either gang brings him back.

**Jonny the Beard** (5213) becomes attackable at varp 145 = 8 and is hidden from 9. His report belongs to
the killer alone (PH1234).

**The chest and cupboard** open with animation 536, swap to the open loc a tick later with their contents'
box, and shut two ticks after that (PH1353, BA1238). They do so on every search. Wiki: a half left in the
bank goes when a new one is found, and a full inventory gets its own box (the cupboard's wording is ours,
after the chest's).

**Certificates.** The curator takes a half and gives two half-certificates (11173 Phoenix, 11174 Black Arm).
Inspecting one with both kinds in the pack asks to combine them (BA1406); using one on the other combines
at once. King Roald takes the full certificate by Talk-to (BA1452) or by using it on him (PH1902). Wiki: he
refuses one whose holder hasn't done the quest. The curator gives more halves as often as asked, until
the reward. Ours: with a certificate or half in hand, he is left to The Dig Site's letter and, once that
quest is done, to Bone Voyage and his own page. The first menu of those talks has "I'm here about the
Shield of Arrav."; the talk about a letter he is stamping has no menu. Combining two stacks of two or more needs a free slot.

**Everyday options.** From joining a gang on, Reldo offers only his trade and goodbye options. That menu
is recorded after the quest (BA1530); its use between joining and the reward is inferred. During the
quest, Baraek's fur and quest options play his own page (PH917-931). Charlie doesn't remember a first five coins
from an earlier talk: live has one bit for the full payment.

**The lamp.** Wiki: King Roald replaces a lost one. It is tracked from this change on. A player who
finished earlier is covered from their next login, if they still have the lamp. It can't be banked (Wiki; the
refusal is the game's usual line), but one banked earlier can be taken out.

**Ironmen** get the Wiki's Inspect texts for accounts restricted from trading.

**Ring of recoil.** Wiki: Jonny killed with one drops no report. A kill by recoil damage alone credits nobody.

**Journal** text is in `server/plugins/quests/shieldofarrav/data/journal.json`, split into recorded lines and ours.

## Recorded text that differs from the Wiki

| Text | Here | Other source |
|---|---|---|
| Destroying a shield half | Wiki: take it to King Roald | search the gang's hideout for another (PH1367, BA1245) |
| Katrine's member menu | "Who are all the other people here?" (BA1186) | Wiki: "Who are all those people in there?" |
| Katrine's answer | "No. Teach yourself." (BA1216) | Wiki: "Teach yourself." |
| Phoenix chest | no box before it opens (PH1354) | Wiki: "You search the chest." |
| Black Arm member to the curator | "I wonder if the Phoenix Gang might have the other half." (BA1364) | Wiki: names the Black Arm Gang first |

The dialogue rows come from the merged RSPSApp/osrsreboxed-db#193.

## Not recorded

- The journal before the book, right after reading it, with a certificate, with the Black Arm half and after
  a Black Arm completion (our lines).
- What Inspect says on the two shield halves (763, 765).
- Paying Charlie for the Phoenix Gang's whereabouts without enough coins (our reply).
- The Weaponsmaster killed by a player who isn't on Katrine's task.

- What King Roald says to "Not really." during the quest (his everyday line).
- Crossbow refusals are overhead text here; the Wiki only lists the lines.

## Open

- Reldo is spawned as 4242. Live spawns the multinpc 6203, seen as 4243 here; 4242 is his A Tail of Two Cats form.
- Bookcase 6916 answers with The Lost Tribe's own "nothing" lines; BA87 shows the ordinary ones.
- Baraek's own menu offers to buy furs the player doesn't have, and shows the Ring of Charos options without the ring.

## Runs

### 2026-12-07, agent (Claude Opus 5.5)

- **Start:** two fresh accounts, placed with `::tele` and given coins, weapons and (for one) combat levels before the quest.
- **Route:** one account per gang from Reldo to King Roald, with every door, ladder, fight and hand-over played.
- **Result:** 1 quest point, 600 coins and one 500 XP lamp each, once. Stages, varbits and items held through relogs.
  Lost items came back as described above, and full inventories at the hand-ins were fine.
- **Found and fixed:** Reldo offering the finished quest again; empty everyday options at Reldo, Baraek and the king;
  Charlie's part payment; the Weaponsmaster's respawn. Those at Reldo and Baraek were replayed afterwards.
- **Not checked:** sounds and the jingle, trade-restricted accounts, the report-in-the-bank line.

## Earlier runs

- 2026-11-03, agent (Claude Opus 5.5), commit 9c0850318: the Black Arm route on one fresh account, with the
  crossbows and the partner's half-certificate supplied. Every page and box of rsprox 1705 and 1710 matched.
- 2026-10-25, community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)): completed with two accounts.
