---
quest: The Giant Dwarf
key: giant_dwarf
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Giant Dwarf

No native playthrough recorded; natural completion pending.

## Findings

- **fixed** The spinning machine only accepted fuel in one order and gave no feedback. Coal or logs may now go in first, missing or repeated fuel gets a message, and a tinderbox on an empty machine says so. [Quick guide](https://oldschool.runescape.wiki/w/The_Giant_Dwarf/Quick_guide). Fixed in #3796.
- **fixed** Varp 482's helper bits did not match retail. Capture 105545 (a full run) sets 572 at Veldaban's task, 573 at Blasidar's commission, 575 from the start until the model is finished, and on completion clears 576/2781/2782 and sets 581/582. All are now sent.
- **fixed** Lighting the spinning machine opened message boxes and always worked at 16 Firemaking. Nine recorded attempts show seq 2143 and synth 2594 every 2 ticks with the busy varbit set, a roll on each try, and both failure lines after the sixth failed roll (+12), even at 40 and 47 Firemaking. The per-roll chance, (32 + level)/256, is inferred.
- **fixed** Hugi the librarian never offered "Do you know anything about King Alvis' clothes?" once Between a Rock... had been started or completed, so the clothes could not be found. His menu now has both quests' questions. No capture shows both quests at once: putting this quest's question last is ours. [#785](https://github.com/RSPSApp/tsps/issues/785).
- **fixed** The company secretaries and directors talk at every stage. Outside the company part the secretaries have their own page's talk without "Is there anything I can help you with?", which leads into the quest's tasks. A director brushes off anyone who has not done enough for them, greets their own member with one of the four "joined the company" lines and a supporter who promised to speak up without joining with one of the seven "completed enough tasks" lines, and after the quest has the "But..." talk for anyone else. The Red Axe's two have their one line. Sources: [the quest's transcript](https://oldschool.runescape.wiki/w/Transcript:The_Giant_Dwarf) and the [secretaries'](https://oldschool.runescape.wiki/w/Transcript:Blue_Opal_Secretary) and [directors'](https://oldschool.runescape.wiki/w/Transcript:Blue_Opal_Director) own pages. Ours: before the quest and in its earlier parts the directors use the "not completed enough tasks" lines, as no page names that time.
- **fixed** The secretaries answer "Who are you?", "Where am I?" and "I have to go!" in the quest's menu too, from their own pages. The quest's transcript leaves the three without lines. "Where am I?" has one of three answers, drawn at random.
- **fixed** The journal had one line per item for the whole of the gathering stage, and none of the words Quest Helper looks for, so its guide stayed at "Talk to Vermundi ... open the Quest Journal to re-sync" until the item itself was carried. It now has the whole journal, with a line for each part-step. See [Journal](#journal).
- **open** The bar tasks a member's director gives for coins after the quest. The Wiki has the talk but not the pay.

## Journal

No recording opens this journal and the OSRS Wiki has no transcript of it. `server/plugins/quests/giantdwarf/Journal.GiantDwarf.js` takes its lines from:

- **QH**: the texts Quest Helper compares with the live journal (its `TheGiantDwarf.java`), letter for letter, "one boots" included.
- **RS Wiki**: the RuneScape Wiki's [Transcript:The Giant Dwarf/Journal](https://runescape.wiki/w/Transcript:The_Giant_Dwarf/Journal), RuneScape 3's journal of the same quest. OSRS may word these lines differently: they count as ours until a recording shows them.
- **Ours**: every line break that is not QH's, no blank lines between paragraphs, and the words named below.

| Part | Lines | Source |
| --- | --- | --- |
| Not started | "I can start this quest by talking to the Dwarven Boatman ..." | Ours, as before (the RS Wiki names Commander Veldaban) |
| Stages 5 and 10 | The boat, "I must speak to Commander Veldaban", the promise, "I must speak to Blasidar" | RS Wiki |
| Stage 20 | "Blasidar the sculptor asked me ...", "I must find some items for Blasidar ...", "Now that the model has all his props ..." | RS Wiki |
| Boots: not asked | "I must find an exquisite pair of boots ..." | RS Wiki |
| Boots: Saro | "I should seek out the eccentric old dwarf in Keldagrim-" | QH; "West, and ask him about the pair of boots he bought recently." RS Wiki |
| Boots: Dromund | "I must find some way to get the pair of boots from the" | QH; "eccentric old dwarf." ours |
| Boots: one stolen | "I have sneakily stolen one boots from the old dwarf." | QH; "I have stolen one boot. Now I must ..." RS Wiki |
| Boots: both | "I have the exquisite pair of boots that the sculptor needs." | QH; "I should bring this pair of boots to Riki ..." RS Wiki |
| Clothes: not asked | "I must find some clothes that exactly match ..." | RS Wiki |
| Clothes: Vermundi | "I should speak to the librarian in Keldagrim-West. He" | QH; "should be able to help me with the designs ..." RS Wiki |
| Clothes: librarian | "library of Keldagrim-West. I should " | QH; the words around it RS Wiki |
| Clothes: book held | "with the book on dwarven costumes that I got from the" | QH; the words around it RS Wiki |
| Clothes: book given | "I must get coal and logs." | QH; "I need to fuel the dwarven spinning machine next to Vermundi." RS Wiki |
| Clothes: machine loaded | "I have to start up the dwarven spinning machine in the" | QH; "palace market by lighting the logs." RS Wiki |
| Clothes: machine lit | "I should ask Vermundi, the owner of the clothes stall in the" | QH; the rest RS Wiki |
| Clothes: made | "I have the exquisite clothes that the sculptor needs. Now I" | QH; the rest RS Wiki |
| Axe: up to the repair | Santiri, Hugi, Reldo, Thurgo, the sapphires, the sharpened blade | RS Wiki; "I must find an Imcando dwarf to sharpen the blade." once the sapphires are on is ours, its line shortened |
| Axe: restored | "I must give the restored battleaxe to Riki, the sculptor's" | QH; "model." RS Wiki |
| Struck lines of all three, stages 30, 40 and complete | | RS Wiki |

The iron bar line shows once Thurgo has had his pie, the only step of his the server keeps. Finished lines stay, struck out, as in the recorded journal of Between a Rock....

## Runs

No run yet.
