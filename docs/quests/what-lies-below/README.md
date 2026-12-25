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

The ring works with King Roald below 5 hitpoints, the Wiki transcript's condition. The Wiki quick guide says 2 or
less; every recording operates it with him on 1, which fits both. The summon message comes earlier than either: with
the attack that leaves him on 1 hitpoint, before its hit lands (five recordings).

## Findings

- **fixed** Rat's hand-in said "Varrock Place Library", "A letter for me? Let me see." was missing, and Surok's delivery repeated "I have the things you wanted!"; the imported transcript now has live's words. Surok's "Now I am ready to use the spell..." is still missing from the page after "Go on, then!", and the plugin adds it.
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

## 2026-12-23: compared with public recordings

| Recording | Revision, world | Used for |
| --- | --- | --- |
| [3250b988](https://rsprox.com/recordings/3250b9889ded4cc6aeac858add7d569b/?from=15200&to=17375#t15200) | 242, normal | the whole quest |
| [38f9b57f](https://rsprox.com/recordings/38f9b57f0467402589c594a3266f8584/?from=220&to=2284#t220) | 243, normal | the whole quest; it completes at tick 2419 |
| [e091c3bf](https://rsprox.com/recordings/e091c3bf9367492eb886d2d1355a297e/?from=1690&to=1840#t1709) | 243, normal | the fight's ticks and the light after it |
| [4a6117eb](https://rsprox.com/recordings/4a6117ebb0944aeb8ee1dba0a96257e7/?from=2236&to=2430#t2303) | 243, normal | the fight's ticks |
| [fe9462fb](https://rsprox.com/recordings/fe9462fb57a747cdbbe5fff686fa6cdc/?from=5900&to=6070#t5995) | 242, normal | the fight's ticks |
| [28f8b7c0](https://rsprox.com/recordings/28f8b7c0bb8848fdbacb6ba8bd36f79b/?from=1380&to=2240#t1384) | 243, normal | the talk as the tunnel opens, a shout during the cure |
| [5d4fad13](https://rsprox.com/recordings/5d4fad13f5f447e281cab63cdba12507/?from=12655&to=12690#t12670) | 243, normal | a shout during the cure |
| [71635062](https://rsprox.com/recordings/7163506215184c7791fe1260e0b33295/?from=1425&to=2330#t1429) | 243, normal | the talk as the tunnel opens, the summon message, the light |
| rsprox.net 3172 | 232 | Rat after the quest, Surok hidden at login |
| rsprox.net 3221 | 232 | Anna after the dig |
| rsprox.net 3216 | 232 | Zaff about battlestaves after the quest |
| rsprox.net 1636 | 226 | Defender of Varrock: Surok's escape, tick 3534 |
| rsprox.net 482 | 233 | Surok hidden at login after While Guthix Sleeps |

- Rat's, Anna's and Zaff's battlestaves talks after the quest, and the talk as the tunnel opens, have live's chat heads.
- Surok says "Now I am ready to use the spell to create all the gold..." after "Go on, then!" too.
- Surok leaves the library with Defender of Varrock's invasion (varbit 9654 = 2).
- King Roald attacks once "Uh oh! King Roald looks evil!" is continued, or closed by a click such as Attack on him. His
  shouts come every 25 ticks from that line, also during Zaff's cure. The minimap stays off through the fight.
- Surok's attempt to teleport away and all that follows it come a tick later than before.
- The library lights up behind "The room grows dark again...", which waits for its continue. Live fades in when the
  client has rebuilt the map (1 tick in 71635062, 6 in 38f9b57f, 2 in the other six); here it is always two ticks after
  the player is back. The tabs, minimap, camera and movement come back with the light.
- The reward scroll shows the ring at zoom 400.
- No hit takes the King below 1 hitpoint, a thrall's included, and hits on him there are 0 without Hitpoints XP.
- "Now would be a good time to summon Zaff!" comes with the attack that leaves the King on 1 hitpoint, before it lands
  (e091c3bf tick 1750, fe9462fb tick 5995, 4a6117eb tick 2290, 71635062 tick 2247). The ring works from that tick on.
- The dig, the climb into the tunnel and the fade before the fight let go of a player who has died or been moved
  (our choice; no public recording shows it).
- A player who is taken out of the library during the fight's scenes, by a move, a teleport or a death, stays where that
  puts them: the open line closes with the scene, so continuing it no longer plays the scene on (our choice).
- A move or a teleport to another tile of the fight's copy while the room grows dark after Zaff's farewell ends the scene
  on the matching tile of the library, with the screen, the tabs and the controls back and no message (our choice).

Rare wording: in 38f9b57f Surok says "Never you mind! It's a secret!" (tick 717) and "...let you in on a secret, if you
like?" (tick 724). The other recordings have the transcript's words, which are kept.
