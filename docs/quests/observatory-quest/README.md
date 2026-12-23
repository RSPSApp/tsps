---
quest: Observatory Quest
key: observatory_quest
status: passed-with-issues
tested: 2026-11-10
tester: agent
model: claude-opus-5-5
commit: 70fc7bd23
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Observatory Quest

Fresh run through the hand-ins, the dungeon warning, the key chest, the sleeping guard and kitchen gate, the stove,
the lens, the closing cutscene and the telescope's constellation to the Leo reward, against the user's start-to-finish
capture (#4118). Unchecked: the full-inventory reward branch, the assistant's wine, the star charts.

## Findings

- **open** The star charts' Look-at and the Orrery's View do nothing; no capture or Wiki source shows them.
- **open** The cutscene leaves the XP counter (122) up; live closes it with the side tabs and brings it back with them.
- **fixed** The side tabs, the menus and the minimap came back three ticks after the cutscene, not as it ends; Escape on
  one of its lines left the player in it for good.
- **fixed** The sleeping guard wandered; a second, attackable goblin guard stood on his tile. #4118
- **fixed** The kitchen gate vanished when opened instead of opening and shutting behind the player. #4118
- **fixed** No closing cutscene; no telescope view (only a chat line naming the constellation). #4118
- **fixed** A duplicate guard remained visible after the encounter.
- **fixed** The Spirit of Scorpius gave no unholy mould and blessed nothing after the quest, so an unholy symbol
  could not be finished. See [Spirit of Scorpius](#spirit-of-scorpius-after-the-quest).

## Live behaviour (rsprox captures)

From the user's capture 20261110T110141-5ab63b4 (revision 242, start to finish). Ticks are the capture's.

- **Start (131):** as "Okay, I'll be right back." shows, not on "Yes.": observatory_starsign (3828), then varp 112 =
  1, then observatory_chestchoice (3827), and "You've started a new quest: Observatory Quest" ([a9b64555
  t4578](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=4570&to=4590#t4578), [76224f49
  t12408](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12400&to=12420#t12408), [3feb9315
  t17717](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=17709&to=17729#t17717), [077a870d
  t9239](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9231&to=9251#t9239), [6fda120d
  t488](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=480&to=500#t488), [2a59f747
  t578](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=570&to=590#t578); the choice is not sent
  when it is 0). The sign's 0-11 order is the professor's menu order: Aquarius, Capricorn, Sagittarius, Scorpio /
  Libra, Virgo, Leo / Cancer, Gemini, Taurus / Aries, Pisces (menus at 1626-1631; Quest Helper keys the same values).
  The capture's 9 is Taurus.
- **Hand-ins (140, 156, 171, 1022, 1040):** on the hand-over line's continue the chat closes and the player and the
  professor both play 6291, he turned to the player; a tick later the item goes, the stage moves and the next line
  shows. Planks, bronze, glass, mould and lens in one recording: [6fda120d
  t517-518](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=509&to=530#t517), [6fda120d
  t567-568](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=559&to=580#t567), [6fda120d
  t615-616](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=607&to=628#t615), [6fda120d
  t1344-1345](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1336&to=1357#t1344), [6fda120d
  t1382-1383](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1374&to=1395#t1382); the other five
  agree. The mould hand-in (1013) starts at "Did you bring me the mould?"; the glass comes back in an item box (1023).
  The lens hand-in asks "Is the lens finished?" first (1038). The lens and mould go after "Okay. See you there.": the
  screen fades out as it is continued, and two ticks later the closing box, the stage and the fade in come together
  ([a9b64555 t5573-5575](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=5565&to=5587#t5573),
  [76224f49 t13042-13044](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13034&to=13056#t13042),
  [3feb9315 t18558-18560](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18550&to=18572#t18558),
  [077a870d t9972-9974](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9964&to=9986#t9972),
  [6fda120d t1403-1405](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1395&to=1417#t1403),
  [2a59f747 t1564-1566](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1556&to=1578#t1564)); the
  clear overlay goes as the box is continued. **Ours:** whatever ends the talk in the dark, the light
  comes back after those two ticks, and the lens is kept.
- **Dungeon stairs (227-239):** the surface stairs open cws_warning_9 (interface 560), counting each showing in varbit
  3859; Proceed closes it and the player is below on the next tick, in all 13 recorded descents ([a9b64555
  t4862-4863](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=4854&to=4875#t4862), [76224f49
  t12671-12672](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12663&to=12684#t12671), [3feb9315
  t17963-17964](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=17955&to=17976#t17963), [36c98a27
  t9185-9186](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9177&to=9198#t9185), [077a870d
  t9538-9539](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9530&to=9551#t9538), [6fda120d
  t1445-1446](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1437&to=1458#t1445), [2a59f747
  t759-760](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=751&to=772#t759) and six more). The
  stairs and the stove answer a tick later for a player who has just walked up ([76224f49
  t12823-12825](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12815&to=12837#t12823), [6fda120d
  t1546-1548](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1538&to=1560#t1546), [76224f49
  t13391-13393](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13383&to=13405#t13391)) and at
  once for one who stands there ([6fda120d
  t675](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=667&to=687#t675), [6fda120d
  t1724](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1716&to=1736#t1724)). The north
  stairs out take one tick more, in all six recordings ([6fda120d t1270-1273](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1262&to=1285#t1270),
  [2a59f747 t1427-1428](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1419&to=1440#t1427)).
  The Observatory's
  stairs land on 2442,3159 upstairs in all six recordings that climb them.
- **Chests (466-717):** Open: "You open the chest.", 536, loc anim 6851, sound 52, the open loc a tick later; a tick
  after the arrival for a player who has just walked up ([6fda120d
  t705-708](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=697&to=720#t705), [6fda120d
  t735-736](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=727&to=748#t735)). Search: 6840, then
  two ticks later "The chest is empty." or the key's item box ("You find a kitchen key.", key given on its continue),
  or "You already have a kitchen key." / "Another one will be of no use." ([6fda120d
  t741-743](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=733&to=755#t741), [6fda120d
  t1079-1092](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1071&to=1104#t1079)). `busy`
  (12393) is on between the message and the open loc, and for the search's second tick. **Ours:** a second search does
  nothing while one runs. Close: "You close the chest.",
  535, loc anim 6850, sound 51. Left open, a chest shuts by itself 299 ticks after its open loc came ([6fda120d
  t736](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=728&to=748#t736), [6fda120d
  t1035](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1027&to=1047#t1035), [2a59f747
  t817](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=809&to=829#t817), [2a59f747
  t1116](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1108&to=1128#t1116), [2a59f747
  t961](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=953&to=973#t961), [2a59f747
  t1260](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1252&to=1272#t1260)), as household
  chests do. observatory_chestchoice (3827) picks the chest: 0 is 2364,9355 ([a9b64555
  t5123](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=5115&to=5135#t5123), [3feb9315
  t18210](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18202&to=18222#t18210)), 1 is 2360,9366
  ([76224f49 t12712](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12704&to=12724#t12712),
  [6fda120d t1081](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1073&to=1093#t1081), [2a59f747
  t1255](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1247&to=1267#t1255)), 2 is 2351,9361
  ([077a870d t9612](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9604&to=9624#t9612)).
- **Guard (806-808):** the sleeping guard (5368) stands on 2327,9394. Prod plays 6839 on the player and 6827 on
  him; two ticks later he is replaced by a goblin guard (5369), who says "Oi, how dare you wake me up!" and attacks.
- **Kitchen gate (816-920):** while that guard is up and free: "You need to get rid of that goblin guard first."
  With him on 2327,9399 (856) or falling (914) it opens; the first time, "The gate unlocks." / "The key is useless
  now. You discard it." and observatory_gatelock (3826). Open puts inviswall 38848 on both doorway tiles and the
  open leaves 1574/1573 on the tiles north, sound 71; the player steps across that tick (both ways, 888 out) and
  says "You had better be quick, there may be more guards about." going in. The gate is back two ticks later.
- **Stove (871-883):** two message boxes ("The goblins appear to have been using the lens mould to cook their
  stew!", then 536 and "You shake out its contents and take it with you."); on the second's continue the player says
  "Euuuw, that smells awful!" and two ticks later has the mould (observatory_mould_pres 3837). Afterwards: "Just a
  plain stove. Nothing there."
- **Lens (1029-1031):** an item box with the mould, no continue; two ticks later the glass becomes the lens and a
  second box adds "It has produced a small, convex glass disc." No XP, no level check.
- **Cutscene (1402-1588):** see `server/plugins/quests/observatory/Cutscene.ObservatoryQuest.js` for the timeline:
  the fade a tick after reaching the south dungeon stairs, the copy of x 2432-2463, y 3136-3183 three ticks later,
  track 368, the camera tour, the professor's animations (6844, 6847, 6848, 6845, 862) and overheads, the trip
  upstairs, observatory_cutscene_seen (3838) on the last fade, and the real map at 2438,3163.
  The nine side tabs close on the tick the copy opens; on the tick it ends they are back, with the menus, the minimap
  and the camera, while the screen is still dark. Six rsprox.com recordings agree: [6fda120d
  t1551](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1543&to=1563#t1551), [6fda120d
  t1711](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1703&to=1723#t1711), [76224f49
  t13214](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13206&to=13226#t13214), [76224f49
  t13382](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13374&to=13394#t13382), [3feb9315
  t18723](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18715&to=18735#t18723), [3feb9315
  t18877](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18869&to=18889#t18877), [36c98a27
  t9308](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9300&to=9320#t9308), [36c98a27
  t9471](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9463&to=9483#t9471), [077a870d
  t10147](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=10139&to=10159#t10147), [077a870d
  t10319](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=10311&to=10331#t10319), [2a59f747
  t1699](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1691&to=1711#t1699), [2a59f747
  t1857](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1849&to=1869#t1857). **Ours:** Escape and
  other clicks do not close its lines (`holdSceneClicks`).
  The light comes back once the client has built its map (`map_build_complete`), and the release is three ticks after that
  in all six. From the return: 6fda120d three ticks (t1711, t1714), 2a59f747 five (t1857, t1862), 077a870d three (t10319,
  t10322), 36c98a27 two (t9471, t9473), 76224f49 two (t13382, t13384), 3feb9315 two (t18877, t18879). From the copy's
  opening to its box: five (t1551, t1556), six (t1699, t1705), five (t10147, t10152), five (t9308, t9313), four (t13214,
  t13218) and four (t18723, t18727), with the camera a tick before. This server is not told when the map is built, so ours
  is always the fewest of these six, two and four; a slower client sees the light early. The revision 242 capture was
  quicker, one and three (1584-1585, 1418-1421).
- **Telescope (1604-1618):** View walks the player, never running, to 2439,3160 and turns them to its middle
  (2441,3161); three ticks after the click takes effect come "You look through the telescope." and 6849, and two ticks
  after that observatory_scopelooked (3836) and interface 552. `busy` (12393) is on from the tick the action
  starts, three before the look, for a player who has just walked up (6fda120d t1731, 2a59f747 t1884, 077a870d t10405,
  3feb9315 t18915), a tick later for one already there (76224f49 t13423, 36c98a27 t9509), until the interface closes, and a second click on the way is ignored ([6fda120d
  t1731-1734](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1723&to=1746#t1731), [2a59f747
  t1884-1887](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1876&to=1899#t1884)). Six
  recordings agree: [6fda120d
  t1731-1736](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1723&to=1748#t1731), [76224f49
  t13422-13427](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13414&to=13439#t13422), [3feb9315
  t18915-18920](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18907&to=18932#t18915), [36c98a27
  t9508-9513](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9500&to=9525#t9508), [077a870d
  t10405-10410](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=10397&to=10422#t10405), [2a59f747
  t1884-1889](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1876&to=1901#t1884). The sign's
  model is on 552:7: Taurus 27059, Capricorn 27061, Cancer 27067, Scorpio 27055 and Pisces 27062 are recorded; the
  other signs' models were matched to the Wiki's star chart images: Aquarius 27064, Sagittarius 27056, Libra 27057,
  Virgo 27060, Leo 27058, Gemini 27068, Aries 27066.
- **Ending (1638-1644):** the stage (varp 112 = 7), the quest points, the XP and the items
  (the constellation's first) arrive as "By Saradomin's
  earlobes!" shows; the chat message, jingle 152 and the scroll once the last line is continued, and a level-up the
  tick after the scroll closes. The scroll has the telescope (`telescope_dummy`, 4557) at zoom 400 and 78,128, "You
  have completed the Observatory Quest!" and five reward lines that do not name the sapphire. Six rsprox.com
  recordings agree, reward and scroll: [6fda120d
  t1767](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1759&to=1779#t1767), [6fda120d
  t1773](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=1765&to=1785#t1773), [76224f49
  t13485](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13477&to=13497#t13485), [76224f49
  t13494](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=13486&to=13506#t13494), [3feb9315
  t18970](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18962&to=18982#t18970), [3feb9315
  t18980](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=18972&to=18992#t18980), [36c98a27
  t9582](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9574&to=9594#t9582), [36c98a27
  t9594](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9586&to=9606#t9594), [077a870d
  t10467](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=10459&to=10479#t10467), [077a870d
  t10476](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=10468&to=10488#t10476), [2a59f747
  t1917](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1909&to=1929#t1917), [2a59f747
  t1923](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1915&to=1935#t1923); the level-up:
  [2a59f747 t1925-1926](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=1917&to=1938#t1925).
  **Ours:** a talk left between the two shows the scroll once nothing else is open; a death or a logout drops it.
  Rewards that fill the inventory end the talk with the scroll too: he does not ask for free spaces over it.

### Chat heads

The animation live sends with each line of the professor, his assistant and the player is in
`server/plugins/quests/data/observatory-quest-chatheads.json`, by speaker and words, from seven rsprox.com recordings
(revisions 241-243, normal worlds): [a9b64555
t4411](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=4403&to=4423#t4411), [76224f49
t12244](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12236&to=12256#t12244), [3feb9315
t17596](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=17588&to=17608#t17596), [36c98a27
t9360](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9352&to=9372#t9360), [077a870d
t9093](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9085&to=9105#t9093), [6fda120d
t368](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=360&to=380#t368), [2a59f747
t462](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=454&to=474#t462). They agree on every line
but one: "Okay, okay, ask me if you need any help, ..." is 588 on one line and 589 where the player's name wraps it to
two ([6fda120d t526](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=518&to=538#t526), [077a870d
t9318](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9310&to=9330#t9318)), so a line with the
name takes its mood's animation for the lines it wraps to.

- **Not recorded** (default head): turning the quest down, the talks without the items, the assistant except about the
  mould, seven of the twelve signs, a wrong sign, a full inventory, the telescope talk after the quest.
- **Treasure Trails:** the professor's first talk about them has the heads of [rsprox.net
  2597](https://rsprox.net/download/2597) (revision 229, 2025-03-15, normal world) t2442-2460, words and colours as ours.
  "How do these work again?" repeats some of those lines, with the same heads (inferred). **Not sent:** varp 292, which
  goes from 0 to 8 with the chart (t2459).

## Spirit of Scorpius (after the quest)

`server/plugins/quests/observatory/Scorpius.ObservatoryQuest.js`. No packet recording shows a conversation with him:
the rsprox archive has him (5371) only in view in four recordings, and nothing with the transcript's words or the
unpowered or unholy symbol (1722, 1724).

**Sources:**
- **The OSRS Wiki:** [Spirit of Scorpius (revision 15409376)](https://oldschool.runescape.wiki/w/Spirit_of_Scorpius?oldid=15409376)
  ("An unholy mould must be claimed from him before he will bless any unholy symbols", "He will not give the player
  an unholy mould if there is one already in their inventory", and the trivia's ghostspeak message),
  [Ghostspeak amulet (revision 15289500)](https://oldschool.runescape.wiki/w/Ghostspeak_amulet?oldid=15289500)
  (Morytania legs 2 stand in for it), the generated
  `Transcript:Spirit of Scorpius` (both variants), and
  [Unholy symbol (revision 15295046)](https://oldschool.runescape.wiki/w/Unholy_symbol?oldid=15295046).
- **The end of a [YouTube video of the quest](https://www.youtube.com/watch?v=v3q37wl-hCM)**, both conversations with him: the first meeting's menu ("I seek your wisdom." and "I have come to
  kill you."), "The ghost gives you a casting mould.", "The ghost mutters in a strange voice." and "The unholy symbol
  throbs with power" as game messages in the chat (the blessed symbol appears with the last), the standard menu, and
  his next line about three seconds after the blessing.
- **Before the quest:** the OSRS Wiki has none. RuneScape Classic's transcript
  ([revision 141531](https://classic.runescape.wiki/w/Transcript:Spirit_of_Scorpius?oldid=141531)) has "How dare you
  disturb me!", and Lost City's 2004 script plays "Who treads upon my grave?" first. Both lines are used.

**What he does:**
- **Talk-to:** without an amulet of ghostspeak (or Morytania legs 2 or above, which stand in for it), the game message
  "This powerful spirit seems capable of speaking to you even though you are not wearing an Amulet of Ghostspeak."
  comes first, as the Wiki's trivia says. The video shows no such message; whether its player wore an amulet is not
  visible.
- **Before the quest is complete:** the two lines above, and nothing else.
- **The first conversation after it:** the transcript's "speaking to him for the first time". "I seek your wisdom."
  ends on the game message "The ghost gives you a casting mould." and hands over an unholy mould (1594); the meeting is
  remembered (`observatory-quest:scorpius-mould-given`). With a mould already carried (from a chaos druid or Tarn's
  Lair zombie drop), he gives none and sends no message, as the Wiki says ("He will not give the player an unholy
  mould if there is one already in their inventory"), and the meeting is still remembered, so blessings unlock.
  "I have come to kill you." changes nothing, so the next conversation is the first one again.
- **Later conversations:** the standard dialogue. "I have come to seek a blessing." with an unpowered symbol (1722):
  past "I see you have the unholy symbol of our Lord. I will bless it for you." come the game messages "The ghost
  mutters in a strange voice." and "The unholy symbol throbs with power.", one unpowered symbol becomes an unholy
  symbol (1724), and the chatbox closes until his next line. With only an unholy symbol he says it is already blessed;
  with neither, he refuses. "I need another unholy symbol mould." gives one, with the game message "The ghost hands
  you another mould.", unless the inventory already has one.
- **The Grave of Scorpius (2211):** Read shows its inscription in a message box (below).

The Wiki's transcript marks the four game messages as boxes; the video shows three of them in the chat, and Lost City
sends all four as messages.

**Not from OSRS:** no OSRS source covers these, so they come from Lost City's 2004 scripts
([quest_itgronigen at 65b754f](https://github.com/LostCityRS/Content/tree/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/quests/quest_itgronigen/scripts)), which may differ from today's game:
- The two lines before the quest (the second is also RuneScape Classic's).
- An unpowered symbol is blessed even when an unholy one is also carried. The Wiki lists the conditions without
  saying which wins; Lost City checks the unpowered symbol first.
- The pause after the blessing is five ticks (its `p_delay(5)`); the video shows about three seconds.
- Each line's chat-head mood (angry, neutral or happy, as Lost City's lines mark them), played as `chatang`,
  `chatneu` or `chathap` 1-4 by the number of chatbox lines.
- The grave's inscription: "Here lies Scorpius: Only those who have seen beyond the stars may seek his counsel."

## The other chests

Chests.ObservatoryQuest.js (`server/plugins/quests/observatory/`), opened and shut by `Chests.plugin.js`. No public
recording opens one.

- **No spider stands about.** Eleven level 64 poison spiders (3023) were placed in the dungeon from the Wiki's count
  of eleven. Ten of those places come within eight tiles of the player in at least six of seven rsprox.com recordings
  (revisions 241-243, normal worlds), and no poison spider of any kind is there, nor when a key chest is opened:
  [a9b64555 t4871](https://rsprox.com/recordings/a9b6455537984b13a826b1e85179f995/?from=4863&to=4883#t4871), [76224f49
  t12678](https://rsprox.com/recordings/76224f498a3f477ba7cd59ff7be580f8/?from=12670&to=12690#t12678), [3feb9315
  t17970](https://rsprox.com/recordings/3feb9315596347b8b5c75fbf3080178d/?from=17962&to=17982#t17970), [36c98a27
  t9220](https://rsprox.com/recordings/36c98a27a4b94de0876a59342c1129e2/?from=9212&to=9232#t9220), [077a870d
  t9549](https://rsprox.com/recordings/077a870d54774c10ab03f6426de8bc2b/?from=9541&to=9561#t9549), [6fda120d
  t687](https://rsprox.com/recordings/6fda120df59944eb819955286a075c63/?from=679&to=699#t687), [2a59f747
  t768](https://rsprox.com/recordings/2a59f747c2a14bbb8db78e853b8a30cb/?from=760&to=780#t768) on.
- **Seven chests with a spider** (25391/25392 at 2335,9374, 2326,9360, 2312,9400, 2310,9374, 2348,9383, 2333,9405 and
  2356,9380): Search says "This chest contains a poisonous spider." and a level 31 poison spider (5373) comes out,
  attacks and poisons at once, starting at 3. The Wiki: the quest's transcript, [Poison spider (revision
  15199591)](https://oldschool.runescape.wiki/w/Poison_spider?oldid=15199591) and the Observatory Dungeon page
  ("Spawns when opening chests"). [The chest's own page (revision
  14376384)](https://oldschool.runescape.wiki/w/Chest_(Observatory_Dungeon,_spider)?oldid=14376384) has other words,
  "Nothing in that chest except spiders!"; the transcript's are used.
- **One with antipoison** (2191/2194 at 2359,9376): Search says "This chest contains some antipoison." and gives an
  antipoison(1), every time ([revision
  14770666](https://oldschool.runescape.wiki/w/Chest_(Observatory_Dungeon,_antipoison)?oldid=14770666)).
- **Inferred:** the opening and the search (the arrive delay, the look, `busy`, one result two ticks later and none for a
  click while it runs) are the key chests', which have the same models. What the chests hold is the Wiki's.
- **Not from OSRS** (Lost City's 2004 script, [quest_itgronigen at
  65b754f](https://github.com/LostCityRS/Content/tree/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/quests/quest_itgronigen/scripts)):
  the spider appears beside the player and is gone after 500 ticks; the words for a full inventory. **Ours:** one
  spider at a time for each chest.

## Runs

### 2026-11-10 · agent · claude-opus-5-5

- **Start:** fresh account at the reception with `::tele`; planks, bronze bar and two molten glass spawned.
- **Route:** every conversation through the professor; the surface stairs' warning (Stay out and Proceed); the key
  chest; Prod, kill and the gate both ways; the stove; the lens; the lens hand-in; the south stairs into the cutscene
  (played under the vision client); the telescope; a wrong answer (Aquarius), then Leo. Goblins kept the player in
  combat on the dungeon walk, so after the key the player was placed beside the guard with `::tele`, and a second
  account was set to stage 6 with `::quest` for the cutscene recording.
- **Result:** varp 112 = 7, observatory_gatelock/mould_pres/scopelooked/cutscene_seen 1, the uncut sapphire and
  Leo's Hitpoints XP. Quest Helper followed each step. A logout in the cutscene comes back on 2438,3163 with the
  cutscene unseen.
- **Not checked:** the full-inventory reward branch, the wine, the unmarked chests, trapping the guard by walking.
