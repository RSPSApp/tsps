---
quest: What Lies Below
key: what_lies_below
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: f3fa1c290
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# What Lies Below

A fresh account played the quest from Rat Burgiss to completion: the outlaws and folder, Surok's
errand, the statue tunnel and Chaos Altar, the letters, Zaff, the instanced fight and cure, and the
reward. Behaviour follows an rsprox capture of the whole quest (rev 242, not on rsprox.net, local
id 105917); post-quest Rat also matches https://rsprox.net/database capture 3172. Wiki dialogue
errors that need the dumper are still showing.

The summon message and the ring work with King Roald below 5 hitpoints, the Wiki transcript's
condition. The Wiki quick guide says 2 or less; the capture fits both.

## Findings

- **open** Rat's hand-in says "Varrock Place Library" (live "Palace"), "A letter for me? Let me see." is missing after "Yes! I have a letter for you.", and Surok's delivery repeats "I have the things you wanted!". All come from the Wiki dialogue dump and need an osrsreboxed-db correction.
- **open** Not captured, so from the Wiki or unverified: the ring used too soon, leaving the fight by its door, Surok throwing the player out before Zaff, the history bookcase message, and the tiles those exits land on.
- **open** `travel_to` plans the Chaos Maze ladder at 2259,4846 as Climb-up 16683, but the loc is 16679 with Climb-down; the ladder was clicked directly.
- **fixed** The cache spells Anna Jones's and the second Surok's option "Talk-To", which the shared dialogue player never answered, so neither spoke and the quest could not continue past Rat's letter in the library.
- **fixed** Stages, Surok's second form (varbit 9654), the statue (3524/3529), the tunnel and portal tiles, folder and page messages, the animations and sounds of the letter, dig and altar, both cutscenes, the instanced fight, the completion prompt and scroll now match the capture. The diary, history book and Zaff's instructions can be read; the history book comes from the library bookcase; Zaff sells battlestaves only after Surok is sealed.
- **fixed** The King shouted the Shield of Arrav, Garden of Tranquillity and Darkness of Hallowvale lines to players who had not done those quests.

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5 · fight recheck after review

- **Start:** the completed account, `::master`, `::infhp`, `::quest` to stage 110 and `::tele` to the library before each fight; King lowered with `set_npc_hitpoints`.
- **Result:** the ring at 5 hitpoints was too soon (stage 110, outside Zaff's); at 4 it cured him and reached stage 140. In an earlier fight the summon message showed once, and only the three unconditional shouts appeared.
- **Not rechecked:** the rest of the quest.

### 2026-11-30 · agent · claude-sonnet-5-5

- **Start:** fresh account; Rune Mysteries completed by command; Runecraft 35, Mining 42, Attack and Strength 50, Defence 40, Hitpoints 60; scimitar, chaos tiara, 20 chaos runes, bowl and lobsters given by command; `::tele` to Rat once, before the baseline (stage 0, 1 quest point).
- **Route:** `travel_to` for every leg; the statue, tunnel portal, maze ladder and altar clicked directly. Five outlaws dropped five pages. In the main run, after about 40 ticks of combat the test tool (`set_npc_hitpoints`) lowered the King to 3 hitpoints. Later replays of the fight set the stage with `::quest`. Code fixes found during the run were applied with server restarts.
- **Result:** stages 10, 30, 40, 50, 55, 60, 80, 110, 120, 140, 150; completion gave +1 quest point, 8,000 Runecraft XP and 2,000 Defence XP, and the scroll matched live's four lines. Varp 992 read 164246 after completion, live's value. Repeat Rat and Zaff talks, post-quest Surok, the spent ring, battlestaves in stock and a relog were checked. A logout mid-fight returned to the library at stage 110.
- **Seen in the client:** the arrest, fade, fight intro, Zaff's cure up to his first line, the diary spread and the instructions scroll (headless captures).
- **Not checked:** the second half of the cure cutscene on screen, a death in the fight, a full bag at the hand-outs, old saves in a live server (covered by tests).

## 2026-12-08: issue #7492 corrections

- An Outlaw kill gives one Rat's paper: the quest remains the sole page producer, and its owner
  suppresses the duplicate generated-table row. The existing five-page limit and ordinary loot remain.
- Reading **Letter to surok** opens the cache's `surok_letter1` interface (249), including its own
  lettering and Close button. It does not consume the letter or mark Surok's different letter read.
- The finale rejects routing clicks and keyboard control during its cinematic phases. The client's
  `interaction_stop` packet restores the scene-owned walk instead of cancelling it. The King Roald
  combat phase still accepts normal input, including operating the beacon ring.
- Anna's existing post-quest offer gives the promised bronze pickaxe when the statue was bypassed.
- The three Tunnel of Chaos mages now answer their actual cache **Talk-To** option using their
  existing canonical transcripts and indexes; generated dialogue is unchanged.

Sources: the [quest guide](https://oldschool.runescape.wiki/w/What_Lies_Below),
[Anna's transcript](https://oldschool.runescape.wiki/w/Transcript:Anna_Jones), the existing finale
recording described above, and the active cache's item, NPC and interface definitions.
Targeted native regressions in `server/tests/npc-dialogue-event-entrypoints.test.cjs` exercise the
registered inventory/NPC/death paths and real world ticks through the cure. They also retain the
scripted scene path under click/stop/keyboard packets. The fight fixture starts at the registered
arrest dialogue boundary; this is not another full quest playthrough or new retail recording.
The older dialogue-dump and uncaptured failure-path findings above remain open.
