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
- **fixed** The secretaries answer "Who are you?", "Where am I?" and "I have to go!" in the quest's menu too, from their own pages. The quest's transcript leaves the three without lines. Four of the pages lack the random mark on "Where am I?" and two name the White Chisel by mistake; the quest plugin corrects both.
- **open** The bar tasks a member's director gives for coins after the quest. The Wiki has the talk but not the pay.

## Runs

No run yet.
