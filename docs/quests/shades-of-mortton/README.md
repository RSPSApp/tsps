---
quest: Shades of Mort'ton
key: shades_of_mortton
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Shades of Mort'ton

Built from a local revision 243 recording of the whole quest (`local 1003264`, "t…" below) and checked against nine
more: local 1002826, 1002829 and 1002237, com 2004149, 2004151 and 2004152, and rsprox 227/01846, 227/1000572,
227/1000574 and 231/03088. The plugin is `server/plugins/quests/quests/ShadesOfMortton.Quest.js` (stages, kills, temple,
oils, items) with its units in `server/plugins/quests/shadesofmortton/`: `Talk`, `Cure`, `Journal` and `Diary`. The
pyres, the catacombs and their chests are the minigame's (`server/plugins/minigames/shadesofmortton/`).

## Variables

| Variable | Value | Set by |
| --- | --- | --- |
| varp 339 morttonquest | 5 | Yes. to the Diary's question (t75) |
| | 10 | the first serum 207 (t135) |
| | 15 | "Great, that's what I wanted to hear..." shown (t228) |
| | 20 to 40 | each of the five shades |
| | 45 | the box as Razmire takes two remains (t405) |
| | 47 | the box as Ulsquire takes one (t929) |
| | 50 | "I couldn't do it alone..." shown (t962) |
| | 55, 60 | the first build, the altar allowed |
| | 65, 70 | sacred oil, pyre logs |
| | 75, 80 | logs on a pyre, the fire |
| | 85 | "Great! Well done my friend!" continued (t1218) |
| varp 340 bits 0, 1 | | Ulsquire ever cured, cured now |
| bits 2, 3 | | Razmire ever cured, cured now |
| bit 4 shadeattack | | a shade's attack; not the quest's, and not sent here |
| bits 5, 6 | | Ulsquire, Razmire cured for good (serum 208) |
| bit 7 made_perm_serum | | serum 208 made at the altar (t1106) |
| bit 29 | | Razmire has told where the Shade Lair is (t1251) |
| bit 30 | | the Apothecary has the Diary (t1701) |

## Facts the plugin relies on

- **A cure is the player's, the look is everybody's.** Serum 207 cures for 201 ticks (t160-t361, t400-t601, t922-t1123);
  an open box or menu holds the end back (t726-t930) and logging out ends it (1002826 t10995). The NPC itself looks as
  the last player to talk to him left him: a player who hasn't cured him gets nonsense and leaves him afflicted.
- **Using a serum starts the talk.** The first time his thanks stand in for the greeting.
- **Serum 208 pays, each of the two.** The dose, the bit and the coins come as his thanks are continued (t1207-t1212,
  t1241-t1245). Ten recorded payments were 180 to 213 coins; the Wiki has 180 to 220.
- **Villagers** (231/03088 t3515-t3520): the dose, the cured form and a line of thanks; the reward with its box as that
  is continued.
- **The Diary on the Apothecary** (t1686-t1705): 335 Herblore experience for the Diary, once.
- **Starting** needs Priest in Peril only; the Wiki has 20 Crafting, 15 Herblore and 5 Firemaking as not required to
  start. Each is asked for where it is used: the serums, the repair, lighting a pyre.
- **Razmire's two stores** are open from stage 45 (t415-t423).
- **The Shade Lair's doors**: "The door seems locked. Perhaps you need a key." without one (t1417), the iron door's sound
  as they swing open (t1370), and a line and the same sound on leaving (t1407).
- **The scroll** shows the purple silver key and lists the points and the two skills only (t1218), with jingle 154.
  The key is at zoom 400 and 78,128 (rsprox.com `ea2716803db74e4eaff10031ee015b01` t407,
  `9e40ac5d69c94d94b0438fc9987bea4f` t149, both revision 243).
- **The journal** was recorded at stages 5, 15, 25, 45, 50, 70 and 80.

## From the Wiki

- Ulsquire at stages 10 to 40 and 55 to 79, Razmire at 55 to 79 and at 40 without the remains, and Ulsquire at 45
  without them.
- A serum used before the player has made one, and more serum 208 on someone already cured for good.
- The villagers' rewards and their odds (Mort'ton local), the smashed table, and the Apothecary offered a second Diary.

## Ours

- The Diary opens one tick after "Yes.", once the conversation has closed; live opens it on the same tick (t75).
- With nobody talking to them Razmire and Ulsquire look cured for 300 ticks and a villager for 100: no recording shows
  when they turn back by themselves.
- The journal at the stages no recording opened it (10, 40, 47, 55 to 65, 85) is worded from the recorded lines around it.
- A villager whose thanks are cut short (an attack, another click, a logout) still gives the reward.
- The refusal of serum 208 below 15 Herblore (the level is the Wiki's).
- The words for the villagers' rewards other than coins ("The local gives you some coins.").

## To record

The villagers' other rewards; Ulsquire between stages 10 and 40 and between 55 and 79; the journal at stages 10, 40, 47,
55, 60, 65 and 85; Razmire or Ulsquire left alone after a cure.

## Findings

- **open** Lighting the Flamtaer fire altar (4091 at 3506,3316) can fail on live; here every attempt lights it. In [5da7a057](https://rsprox.com/recordings/5da7a0577277491b8173df00b3aa4767/?from=48&to=61#t50) another player's attempts at t50 and t54 light nothing. Three recorded attempts lit at once (t57 there, [ea271680](https://rsprox.com/recordings/ea2716803db74e4eaff10031ee015b01/?from=53&to=166#t58) t58 and t163). There is no public recording of the odds or of the lighters' Firemaking levels, and the Wiki gives no chance.

## Runs

No run yet.
