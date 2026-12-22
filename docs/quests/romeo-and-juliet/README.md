---
quest: Romeo & Juliet
key: romeo_and_juliet
status: in-progress
tested: 2026-12-06
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242
start: fresh
travel: walk_to
---

# Romeo & Juliet

Reworked against the user's revision 243 recording of a whole run (rjquest 0 → 100, 49 conversations).
Every recorded conversation was replayed on the server and compared line by line (text, chathead and
chathead animation). The only differences left are random replies and talks the recording broke off.
The scenes, hand-overs and bush follow the recorded ticks. A hand play-test is still to come.

## How the quest plays (recording ticks)

**Stages.** `rjquest` (varp 144) goes 0 → 10 → 20 → 30 → 40 → 50 → 60 → 100.

| Stage | When | Tick |
| --- | --- | --- |
| 10 | Romeo's last request is continued. "You've started a new quest" comes with it. | 296 |
| 20 | Juliet hands over the message. | 543 |
| 30 | The message goes as Romeo's "Father Lawrence?" line shows. It stays in the pack through his reading and the fold box (663). | 670 |
| 40 | Father Lawrence names the crypt plan. | 775 |
| 50 | The Apothecary asks for berries. The tailored bush is filled again (varbit 6530 → 0). | 1074 |
| 60 | Phillipa's last line in Juliet's scene. Varbit 1838 → 1 and the potion goes. | 1688 |
| 100 | Two ticks after the crypt scene hands the controls back. Varbit 1838 → 2, jingle 154, the scroll and the antique lamp. | 1999 |

**Chatheads.** Juliet (`juliet_multi_visible`, 6268) is headed as 6268 outside her scene and as the actor
(5035) inside it. Each line's chathead animation is the recorded one
(`server/plugins/quests/data/romeo-and-juliet-chatheads.json`, keyed by NPC, head and line).

**Romeo.** Talk-to never shows the "Romeo approaches you..." message (253, 259, 277). Live sends it only
when Romeo walks up on his own (190), which is one sample and isn't implemented.

**Father Lawrence's sermon** (744-781):
- The pews shot (camera 3254,3486,325) is taken at 751.
- The Congregation's line comes with head 5042 and animation 13977.
- The player's three overhead fragments come at +5, +7 and +9; the camera resets at +14.
- The sleepers' zeds (graphic 277) repeat every 11-19 ticks.
- Talking to him again gets the player's reply (781).

**The Apothecary** (1103-1116, 1454):
- One berry becomes the potion in the berry's own slot. With two, one stays.
- A blank box holds the chat. A tick later he mixes (animation 3283, graphic 188, area sound 1930), then speaks.
- His own talk plays around the quest's (2042), and "Can you make potions for me?" still opens his
  potions during it (1126).
- During A Tail of Two Cats' hat errand (its stages 30 and 40) that quest has him first, as Bone Voyage
  already lets it.
- Not recorded: with berries and a potion both in the pack, the berry makes a spare potion (the
  dialogue record's branch order).

**The tailored bush** `fai_varrock_cadavabush_tailored` (33183, 3264,3366) is a per-player multiloc on
varbit 6530: 0 is two berries, 1 is one and 2 is none.
- Each pick gives one berry, with the pick animation and sound.
- An empty bush answers with its own message (927-1350).
- It doesn't grow back. 826 rsprox.net recordings log in with the varbit at 2 and it never changes again
  (203 of them run 400 ticks or more: 00310, 02376, 03075). Its only refills are the Apothecary asking for
  berries, with stage 50 (1074, and local 1001334 tick 2710). The count is saved.
- **Recorded difference from the Wiki**, whose two pages also disagree with each other:
  - [Cadava bush (wild)](https://oldschool.runescape.wiki/w/Cadava_bush_(wild)): the south-western bush (this
    one) is always empty. Both recorded runs pick from it (local 1002628 and 1001334).
  - [Cadava berries](https://oldschool.runescape.wiki/w/Cadava_berries): two berries from each of the four
    bushes, back after 2 minutes. The two berries match; the regrowth is never recorded on this bush.
  - Ours follows the recordings. A maintainer's decision on this is open (PR #7441).

**The drink** (1414-1451):
- Answering No sends a game message (1418).
- Answering Yes leaves a vial in the potion's slot. Animation 829 plays, the camera shakes, then
  "Urk!" with the fall (836), its box gone three ticks later (1434), and the near-death message.
- The screen fades and the time-lapse box shows. The Apothecary's wake-up line closes the fade.
- Hitpoints and the stage don't change.
- Outside the shop, Drink and Look-at show their boxes (1359, 1364).

**Juliet's scene** (1598-1696):
- 1622, as her last line is continued:
  - cutscene_status, minimap 2, fov_clamp 1, the area sound and draw distance overrides, and
    `settings_set_draw_distance`;
  - NPC and ground-item menus hidden, the side tabs closed, the fade out.
- 1625: a copy of the room (rebuild from chunks 393,427, plane 1) with Juliet and Phillipa, the fade in
  and jingle 120.
- 1628: the camera, then the dialogue.
- 1638 and 1643: she drinks (3284, graphic and sound at +1) and falls (836).
- 1675: Draul comes in behind the door, which goes for the player (`loc_del`). He steps through it at 1679.
- 1688: the stage and the fade out.
- 1691: back on 3157,3425,1 with everything restored; the screen returns at 1696.

**The crypt** (1907-1999):
- 1915: the fade out and the walk-away sound.
- 1918: a copy of the crypt (chunks 290,579) with Romeo and jingle 168.
- The camera tour comes at +0, +5, +8 and +15, timed from the line that starts it.
- 1954: Romeo is put on 2330,4645 and walks along the coffins from 1955.
- 1963: Phillipa comes in and walks from 1964.
- 1991: back on the tile the talk started on.
- 1997: the controls and screen come back.
- Live sends hidelocops with the other menus. tsps has no packet for it yet.

**Doors.** Varrock's `fai_varrock_castle_door` opens with sound 44 and closes with 43
(docs/door-sounds.md).

**Interruptions.** A logout inside either scene comes back on the scene's exit tile.
- Juliet's scene: the stage and the potion are kept.
- The crypt: the stage stays 60, and talking to Romeo again replays it to one completion.
- A death (poison) in the sermon, the mix, the drink or a cutscene ends it there, with the stage and the
  quest items as they were. In a cutscene it happens on the real exit tile, not in the copy.
- Escape keeps a scene's chat up.

A full inventory at Juliet's hand-over refuses with the usual full-inventory message (Ours) and
keeps stage 10.

## Findings

- **fixed** Romeo gives another antique lamp when an unused one was destroyed or lost, with his Wiki transcript
  line, and the lamp can't be banked (Wiki: Antique lamp (Romeo & Juliet)). A save that finished the quest before
  the lamps were counted (22 December 2026) is only owed a lamp it still has at its next login: nothing shows
  whether a missing one was used.
- **open** Not recorded, so these are Ours or missing:
  - the journal before the start and after completion;
  - stage 50 without the potion;
  - Romeo giving another antique lamp (it follows the Wiki; see below);
  - the last-started and last-completed quest varbits and the quest rating (no quest sends them;
    quest points and the completed count are sent);
  - hidelocops.
- **open** Using an item on any NPC gets no reply; no fallback exists in the engine.
- **fixed** Juliet's lines showed the name "null" (her multi-NPC head's cache name) before and after the quest.
- **fixed** The completion scroll listed a "Cadava potion" line live doesn't send (tick 1999).
- **fixed** Scenes and optional dialogue were missing (#1257).

## Runs

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** fresh account; every conversation of the user's revision 243 recording replayed through
  the packet path, plus tests (`server/tests/romeo-and-juliet-capture.test.cjs`).
- **Result:** varp 144 0→100 on the recorded lines; 5 quest points and one antique lamp; the scenes end
  with the camera, minimap, tabs and movement restored; a relog inside each scene recovers.
- **Playthrough:** a separate agent played three fresh accounts over the agent MCP: every stair and
  door clicked, no teleport after the start. It took clips of the sermon, the drink, Juliet's scene and
  the crypt, relogged inside each scene, and tried a full inventory, a lost message and potion, and an
  empty bush. Rewards came once; stage 100 was in the offline save.
- **Not checked:** the camera angle after each scene against live (ours sends live's `cam_reset`), and
  Quest Helper's overlay (disabled on this world).

### 2026-11-02 — agent — Claude Opus 5.5

- **Skipped:** No rsprox database capture covers the quest route. The only varp 144 change
  (recording 3276) is the full varp resend after a reconnect, already at 100; Juliet, the
  cadava potion and the quest dialogue appear in no recording. Not replayed.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.
