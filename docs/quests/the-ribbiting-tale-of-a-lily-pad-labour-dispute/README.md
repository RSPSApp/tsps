---
quest: The Ribbiting Tale of a Lily Pad Labour Dispute
key: the_ribbiting_tale_of_a_lily_pad_labour_dispute
status: passed-with-issues
tested: 2026-12-02
tester: agent
model: claude-sonnet-5-5
commit: 4de376dcd47f
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Ribbiting Tale of a Lily Pad Labour Dispute

The quest was compared with four whole live runs and played from a fresh account to completion,
with a relog and repeat talks afterwards. The stage varbit 9844 (varp 4152) went 0, 2, 4, 6, 8,
10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32 exactly as in the recordings, and the rewards
(1 quest point, 2,000 Woodcutting XP, the hardwood patch) landed once. Nothing was checked on screen.

Evidence: RSProx database recordings 1102 (Leagues, rev 237), 1695, 105696 and 106075 (whole runs;
105696 and 106075 are not on rsprox.net). None of them searches Marcellus's bed, reads the love
letter, talks to Dave, Jane or Cuthbert out of order, or talks to anyone after completion, so those
stay on the Wiki transcript.

## Findings

- **fixed** While Marcellus checked the dung the chatbox was empty, "Marcellus goes to check on the dung..." came as a
  chat line two ticks after the light, and the talk went on by itself. Live opens the box with those words on the tick
  the screen fades out, takes the minimap away the tick after, and four ticks in brings both back and gives the box its
  "Click here to continue"; the clear overlay closes with the talk (rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 ticks
  1294-1307, 5c233a3a07df4e2fa5e7d38ec2bddf4c 1215-1231, ebad4536d9a847b387ba6cc5a537950c 5430-5445,
  1cd8a386473d4f2b84efdddabdd26aea from 8573). Clicks on Marcellus meanwhile do nothing in two of them; ours ignores
  every world click then.
- **fixed** Every line showed the default chat head. Each of the 191 different lines in the four public recordings now
  has the head they give it (the spoken lines at rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 ticks 369-400, 433-541,
  568-626, 658-742, 760-802, 812, 839-973, 1000-1039, 1072-1099, 1212-1219, 1285-1292, 1301-1304 and 1333-1365;
  5c233a3a07df4e2fa5e7d38ec2bddf4c, ebad4536d9a847b387ba6cc5a537950c and 1cd8a386473d4f2b84efdddabdd26aea agree). Only
  the heads: the scenes between and around those lines are separate findings. The last digit of a talk head is
  the number of rows the words take, so Gary's thanks, which end in the player's name, go by the name's length. Lines
  none of them shows keep the default head.
- **fixed** The recorded wording differed from the Wiki transcript in a few dozen lines. The dumper correction
  (RSPSApp/osrsreboxed-db#181) is imported: all 191 recorded lines are now word for word what the quest says.
- **fixed** The completion scroll played jingle 238, showed no item and worded its rewards its own way. Live
  plays 154 and shows the orange (zoom 400, at 78,128) over "1 Quest Point", "Access to a new Hardwood", "Farming
  Patch" and "2,000 Woodcutting XP" (rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 tick 1368,
  5c233a3a07df4e2fa5e7d38ec2bddf4c tick 1306, ebad4536d9a847b387ba6cc5a537950c tick 5516,
  1cd8a386473d4f2b84efdddabdd26aea tick 8705).
- **fixed** The lily pad's box closed by itself after four ticks and its words came again as a chat line; the stone was
  thrown on the walk's last step; and the minimap went dark for both the stone and the orange tree. Live keeps the box
  up without its continue, gives it one four ticks in and waits for the player, throws on the tick after the last step,
  and leaves the minimap alone (rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 ticks 807-825,
  5c233a3a07df4e2fa5e7d38ec2bddf4c 747-775, ebad4536d9a847b387ba6cc5a537950c 4955-4983,
  1cd8a386473d4f2b84efdddabdd26aea 7754-7780). A player who walks up to the tree swings two ticks after the last step
  (1cd8a386 tick 7756); one already there swings on the click (the other three). `busy` (12393, named only in 00f9e47a)
  stays on until the box or line closes: ticks 809-816 at the tree, 817-825 at the pad.
- **fixed** The chest's lock and the dung each came a tick early after a walk, the chest unlocked with one unlock sound
  where live sends two, planting the plushy took the minimap away for a tick, and Cuthbert's shout was printed a second
  time as a plain chat line. Live acts two ticks after the last step at both (rsprox.com
  00f9e47ab3884a55b2c1fd82c66653b4 ticks 1132-1134, 1178, 1239-1245; 5c233a3a07df4e2fa5e7d38ec2bddf4c 1130-1132, 1155,
  1180-1187; ebad4536d9a847b387ba6cc5a537950c 5331-5333, 5376, 5399-5405; 1cd8a386473d4f2b84efdddabdd26aea 8252-8254,
  8322, 8390-8393). None of them clicks either from beside it; ours acts at once then (inferred). `busy` (12393, named
  only in 00f9e47a) is on from the lock to the end of the found box (1134-1184) and for the dung's box (1241-1245).
- **fixed** Cuthbert, Lord of Dread fought without his health bar or his sounds, and "Attack 6" played on after him.
  Live shows the bar on the tick he appears, empties it at the hit, fades it four ticks after his end and clears it four
  later, its container too (script 2249); his attacks (842), hit (844) and death (843) are heard; the area's song
  returns on the tick he goes (rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 ticks 1245-1280,
  5c233a3a07df4e2fa5e7d38ec2bddf4c 1187-1203, ebad4536d9a847b387ba6cc5a537950c 5405-5421,
  1cd8a386473d4f2b84efdddabdd26aea 8535-8555). Ours: the bar also goes while the player is out of his sight, and after a
  relog, where no battle song starts, none is ended. The loot tracker hears of him on the tick he goes (script 7191). A
  kill nobody is credited with (a ring of recoil, Vengeance, poison) ends the fight too, a tick after he is gone and
  without the death sound (ours; no public recording shows one).
- **fixed** The frog hop-off closed the side tabs and took the minimap away on the fade's first tick, and kept the menus
  on npcs and ground items and the client's normal state. Live changes all of it two ticks into the fade out and undoes
  it two ticks into the closing one (rsprox.com 00f9e47ab3884a55b2c1fd82c66653b4 ticks 861 and 908,
  5c233a3a07df4e2fa5e7d38ec2bddf4c 821 and 872, ebad4536d9a847b387ba6cc5a537950c 5029 and 5079,
  1cd8a386473d4f2b84efdddabdd26aea 7830 and 7914): also the experience drops, the field of view, draw distance, roof and
  area sound overrides. The area's song is sent again with the first change and with the closing light (910, 877, 5084,
  7916). A player who is moved, dies or logs out on any tick of it is let go there and then (ours).
- **open** The hop-off plays in an area of its own on the real map; live copies the map into an instance with flies in it
  and also hides scenery menus (same ticks).
- **open** The love letter's "Read" shows three chat lines; no recording shows how live displays it.
  The bed search and its message were also not recorded (plain message here, a plushy-style item box
  is likely).
- **fixed** In the hop-off the player kept facing the way they stood when talking to Sue, and on RuneLite each
  hopping frog showed on the lily pad for a moment before its hop (issue 8250). Live turns the player west as they
  land on (1696, 2983), and to Gary at "I'm sorry, what?!"; Gary turns back to answer, and Sue looks at where
  Cuthbert sank. The frogs' moves go out as a teleport without the jump flag (1695, rev 226, ticks 9104-9127; the
  Leagues recording 1102, ticks 5861-5884, agrees).
- **fixed** Talking to Sue and Gary as the unnamed "Frog" (12938, 12946; transform parents 13402,
  13404) answered with Kiss the Frog's "Hurrah for the frog prince!", because the dialogue index has
  no entry for that form. The quest could not get past its first frog conversation. Recorded:
  106075 tick 433.
- **fixed** The lily pad could not be reached ("I can't reach that!"): water lies beside it, and
  live sabotages it from (1694, 2983), two tiles away (1102, 105696, 106075).
- **fixed** At stage 18 Marcellus played the "Do you have the proof?" repeat instead of hearing
  Sue's terms, so the stage never reached 20 (106075 tick 998).
- **fixed** Cuthbert, Lord of Dread appeared on 1688, 2977 on the planting tick, with no hint
  arrow, chat line or music. Live shows the plushy box first (stage 26 lands with it), and when it
  is continued he appears on 1689, 2979 with the shout in the chatbox, an arrow on him, the
  "Attack 6" track unlocked and played, and walks to the player (all four recordings). If the box
  is closed any other way (a walk click, Escape), he still comes the next tick, rather than only
  after a relog.
- **fixed** The chest and the dung opened plain messages; live shows a plushy item box for both.
- **fixed** The orange tree swing had no "You swing your axe at the tree." line, played one fixed
  animation whatever axe was held, chopped with an axe above the player's level, and gave "You need
  an axe to chop this tree." in place of live's two-line refusal.
- **fixed** Marcellus's one-off post-quest greeting ("Hello again. You helped forge my alliance...")
  never played, because the farming plugin answers his Talk-to with the farmer's menu first.

## Runs

### 2026-12-02 · agent · claude-sonnet-5-5

- **Start:** checkpoint, not fresh: an account set to stage 24 with `::quest`, given the plushy, and
  placed by the dung with `::tele`, to check the review fixes on #7170.
- **Route:** planted the plushy, then walked away from the item box instead of continuing.
- **Result:** stage 26 with the box; Cuthbert appeared on the next tick with his shout and the
  "Attack 6" unlock and walked to the player. The unusable-axe refusal is covered by a test only.
- **Not checked:** the rest of the quest, which the 2026-12-01 run below covers.

### 2026-12-01 · agent · claude-sonnet-5-5

- **Start:** fresh account with Children of the Sun completed by `::quest`, level 99 skills by
  `::master` and `::infhp` (declared setup), placed at 1684, 2976 with `::tele` (the only teleport).
  Baseline: varbit 9844 = 0, 9845 = 0, quest points 1, Woodcutting XP 13,034,431, empty inventory.
- **Route:** `travel_to` between the frogs (1695, 2992) and Marcellus (1684, 2975) for every leg;
  Marcellus, Sue (the introduction, then the election plan), Dave, the bronze axe from the logs, the orange
  tree, the lily pad, the hop-off scene, Marcellus's terms, Sue, the bed, the love letter, the chest
  with the NALIA code (334490), Sue with the plushy, the dung, Cuthbert (one hit), Marcellus's
  proof, then Sue for the finish.
- **Result:** every stage and message above; at completion 9844 = 32, 9845 = 1, quest points 2,
  Woodcutting XP +2,000, bronze axe and love letter kept. A relog kept all of it; Marcellus then
  greeted once and opened the farmer's menu, Sue and Dave gave their post-quest lines, and a second
  talk went straight to the menu. A second account set to stage 24 with `::quest` checked the plushy
  box, Cuthbert's arrival and the relog respawn (a labelled shortcut, not a natural run).
- **Not checked:** anything on screen (the hop-off camera, chat heads, the scroll, the hint arrow);
  a full bag at each hand-out beyond the unit tests; dying to Cuthbert; the Quest Helper route
  (the bridge is not built here); Dave, Jane and Cuthbert talked to out of order.
