---
quest: Shadow of the Storm
key: shadow_of_the_storm
status: in-progress
tested: 2026-11-24
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Shadow of the Storm

Aligned with a whole run of the quest on live: the user's RSProx capture `ShadowOfTheStorm.bin`
(revision 242, SHA-256 `0caec8d2...dc2d00e`; Reen's start at tick 51, Badden at 335-468, the dyeing at
500-543, Evil Dave and the escort at 630-773, Denath at 773-830, the throne room's talks at 853-1052,
the golem at 1079-1090, Jennifer's mould at 1218-1280, the sigil at 1304-1315, the kilns and the book
at 1449-1511, Matthew and the ritual call at 1603-1660, the first ritual at 1680-1788, Tanya's death at
1833-1851, the recruiting at 1870-2041, the second ritual and the summoning at 2124-2226, the fight to
2760 and completion at 2782, then the post-quest talks to 2927). Ticks below are the capture's. Rsprox
recordings 3333 (revision 235, a Grid Master world) and 572 (revision 227, Leagues V), which the earlier plugin was
built from, agree where they recorded the same step, except where noted. Neither is a normal world, so neither counts
as evidence for one.

Compared again on 2026-12-26 with four rsprox.com recordings, all revision 243 on normal worlds and cited by their first
eight characters: 6fda120df59944eb819955286a075c63 (Reen's start at 2394 to the second chant), db1de8c79abf40dcbc4a6e81251646b3 (the whole quest from Badden on), e188f12e1a404689a9a9a723708f8d32 (the fight and completion) and
7540d1398ade4e04aee69237b00be6fd (Reen's start and Badden's first talk).

The plugin is `server/plugins/quests/quests/ShadowOfTheStorm.Quest.js`; the tome's text is
`server/plugins/quests/data/shadow-of-the-storm-tome.json`. The words are the Wiki's "Shadow of the
Storm" transcript, with osrsreboxed-db's correction adding what the capture has and the transcript
lacks (see "Dialogue"). The sigil is cast in Crafting's silver interface
(`server/plugins/skills/data/crafting.json`, component 30); the black mushroom's pick and the strange
implement's spawn are The Golem's; black dye itself is Land of the Goblins'.

Checked by `server/tests/shadow-of-the-storm-capture.test.cjs` (real Player, packets, plugins, cache and
map), `shadow-of-the-storm-items.test.cjs`, `-after-the-fight`, `-demon`, `-stairs`, `-talk-exits`,
`-scenes`, `-timing`, `-words`, `-fight-end`, `-owned`, the Shadow cases in
`golem-storm-quest-parity.test.cjs` and `npc-dialogue-event-entrypoints-feast-pandemonium.test.cjs`, and in game over the
agent MCP.

## Stages (varbit 1372 agrith_quest, varp 602)

| Value | Set by (capture tick) |
| --- | --- |
| 10 | Reen's "You should go to Uzer and find Badden at once." showing, with the start message (73) |
| 20 | Badden's "I don't know. You'll have to find some way to convince them you're one of them." showing (468) |
| 30 | Evil Dave's escort message box, as the screen fades (716) |
| 40 | Denath's "You must memorize the incantation carefully" (815), or his "Ignoramus!" if the player left first |
| 50 | Matthew's "Josef must have hidden the book somewhere in the ruins" (940) |
| 60 | the golem's "He was carrying a large book" (1086); the kiln is drawn then |
| 70 | the player's "Don't worry. I'm here to kill the demon!" to Matthew, with the book (1620) |
| 80 | with Denath's call, 11 ticks after Matthew's "Thank goodness! I think Denath is nearly ready" is continued (db1de8c7 13747 -> 13758), or as an open line closes after that (6fda120d 3286 -> 3298), nothing more asked of the player. For one who left the room first, 11 ticks after his "Are you prepared for the ritual?" (1625 -> 1636) |
| 90 | the first chant in Denath's order, as the chorus finishes (1739) |
| 100 | the ghosts kill Tanya (1845) |
| 110 | continuing Matthew's "*gulp* Okay, here we go..." (2134 -> 2135), once all four helpers have arrived |
| 120 | the second chant in the book's order (2201) |
| 124 | the last hit with Silverlight worn, in melee, as he starts to fall (2760; e188f12e 295, gone at 300) |
| 125 | the reward skill picked (2782); the plugin's own stage is 130 |

The completion threshold is the cache's quest DB row. Quest Helper keys its steps on the same values.

## Varbits (varp 602)

| Varbit | Values (capture tick) | Cache transform |
| --- | --- | --- |
| 1373-1377 agrith_incantation_1..5 | the book's order, drawn per player as Denath tells it (815: 1,4,0,3,2; 3333: 3,2,4,0,1) | |
| 1378 agrith_kiln | the kiln holding the tome, 0-3 (ours left it at 0, 572 set 2) | |
| 1381 agrith_badden_uzer | 1 at the start (73), 2 as he takes a sigil (1918), 3 once he has arrived (1950) | 1986 shows at 1, the walker 915 at 2 |
| 1382 agrith_reen_uzer | 1 with the escort (716), 2 (1999), 3 (2021) | 1985 at 1, 916 at 2 |
| 1380 agrith_convinced_dave | 1 with the first ritual's end (1739), 2 as he gives Eric's sigil (1889), 3 arrived (1904) | 913 at 1, 914 at 2 |
| 1379 agrith_convinced_golem | 1 refusing (1932), 2 reprogrammed (2008), 3 taking a sigil (2021) | |
| 348 golem_clay (The Golem's) | 5 as the golem walks off (2021), 6 arrived (2041), 4 again with the kill (2760) | 6277 shows at 0-4, the walker 6183 at 5 |

A helper arrives some ticks after their recruiting line, and not while a talk is open: Dave after 15 (1889 -> 1904), the
golem after 20 (2021 -> 2041, 6fda120d 4465 -> 4485, db1de8c7 14193 -> 14213), Badden after 32 (1918 -> 1950) and Reen after
22 (1999 -> 2021). The revision 243 recordings do not settle Badden's and Reen's: in both, Badden arrives as Reen's talk ends
(6fda120d 4338 -> 4376, db1de8c7 14064 -> 14098) and Reen as the golem's does (4376 -> 4418, 14098 -> 14151), so their own time
is hidden behind the open talk; 32, 22 and a common 20 all fit. The walking
copies are gone 3 ticks after they reach the stairs. A relog on the way counts as arrived. The kilns' multiloc on 1372 shows "Look-in" (10246-10248) at 60 only; the rubble 10249 shows
Eric (10250) and the sand storms (1988) show at 90-110.

## The throne room

Each visit during the quest is a fresh copy of the room (live: `rebuild_region`, 717, 1213, 1594, 2049),
here a private area at the source coordinates: the torches, fire remains, beds and standards as captured,
and the cast for the stage. Before the summoning they walk about it; Evil Dave is at the portal outside
until the ritual. After the quest the room is the plain map with "You step into the portal." (2963).

- **Escort (716-773):** the message box with no continue over a 15-cycle fade-out, up until Dave's
  "Master! This person wants to join us!" takes its place (it used to be closed on the tick it opened;
  rsprox.com 6fda120df59944eb819955286a075c63 at 2726-2764 and db1de8c79abf40dcbc4a6e81251646b3 at
  13132-13169, both revision 243 on normal worlds); the player and Dave
  walk the corridor between invisible walls (3550) up to Denath under a moving camera, with the "denath
  cutscene" jingle; the walls go after Denath's "Indeed?"; the cutscene state ends as Denath asks "So
  you wish to join us?", and Dave walks off south then, gone 10 ticks later whichever line is up (6fda120d
  2776-2786, db1de8c7 13181-13191).
- **Tanya's laugh (872-884):** each laugh overhead too, the camera climbing away from her, back for
  Patrick's line.
- **The ritual call (1636-1646):** Denath's call overhead and in the chatbox, "Incantation" unlocked,
  Dave comes in and everyone walks to their place.
- **Chanting:** from 2718,4902 (first) and 2720,4903 (second); five menus, each word overhead with
  2879 on everyone, the wizards in their sigil forms from the first word, a camera step a word (and a
  shake in the second). Anywhere else the sigil's Chant is the same menus and "Nothing interesting
  happens." (1356-1370).
- **Wrong chants:** 2880 on everyone, Denath's "You fool!" (1706) or Matthew's "No, we need to perform
  the ritual forwards" (2169) with the sigil-form head, the camera back; the sigils stay out.
- **The first ritual's end (1739-1788):** the cutscene state, the magic circle, Denath's 482 and 2888,
  his sigil where he stood (1751), BOOM, the closing portal; each line
  carries its own camera. Matthew, Jennifer and Patrick step in towards the player as they speak; Dave runs
  on his "I'm getting out of here!", Eric and Tanya on "No, don't leave!", each gone 10 ticks after setting
  off, after the cutscene too (6fda120d 4186-4222, db1de8c7 13845-13881).
- **The summoning (2201-2226):** the circle and the open portal back, Agrith-Naar's arrival (482, 4623,
  "Grip of the Talon"), his Fire Blast at Matthew (156 and his 398, db1de8c7 14312; bones left), the player's lines, then the fight.

- **Every cutscene** (escort, first ritual's end, summoning) closes the side tabs as it starts and
  reopens them as it ends (716-774, 1741-1790, 2200-2227). The rest is ours. The player's own clicks do not reach the
  game while it runs. It plays on only while the player is there and its own chat is on the screen, looked at every tick
  and again before each timed step: a death, a teleport, a move, a shove, or another chat, menu or window ends it, with
  nothing opened over or under what came, and gives back the camera, the tabs and the player's clicks. Denath gone and
  Matthew dead follow from the stage. Tanya's death (1845) waits for an open chat or window to close.

## The fight

Fire Blast is launched at 51 and lands at 46 + 10 a tile, as the capture's projectiles do (2235, 2513), counted from the
nearest of his tiles (e188f12e 18: 176 from 13; db1de8c7 14326: 66 from 2, 14338: 56 from 1). The grab flies the same way (e188f12e 14: 196 from 15).
A landed blast shows 128 with fireblast_hit (156) as it lands (2513); a miss splashes, 85 with
spellfail (227) and no hitsplat (2235 and 42 more). The cast sound 155 is an area sound. The Wiki's
rules decide the rest: Telekinetic Grab against Protect from Magic out of melee, and hitpoints given back
for a last blow out of melee or without Silverlight, whatever lands it (recoil and poison too; another player's
blow is judged by the summoner's sword and place, which is ours). How many is recorded: 9, where the Wiki says 12.

- He stands where he was summoned until he has pulled the player (e188f12e 13-22, the player 5 to 15 tiles off; the
  Wiki's north-western torch safespot). A pull puts the player on the tile east of his south-west one, under him
  (e188f12e 23: 2720,4899 with him at 2719,4899), and he steps on that tick towards the tile they were taken from (23:
  south-west, from 2718,4894). From then on he goes after them: 24 east while over them, 27 south-east, 28 south, 30
  south-west, with a cast at 4 tiles (26) and a walk up without one within 2 (27-30). At 31-32 the player steps beside him
  and he strikes; from 33 they stand on a corner he can get no nearer to, and step in again from 152 on. He does not move
  again before he dies, and neither walks nor casts while they are on the corner.
- What he casts takes effect a tick for every 20 cycles of its projectile, rounded down: the grab from 15 tiles ends at
  cycle 196 and pulls 9 ticks after its cast (e188f12e 14-23, its hit sound sent with a delay of 9), Fire Blast from 13 tiles
  at 176 hits after 8 (18-26), and nine beside him at 56 hit after 2 (db1de8c7 14346-14468). Distances between are ours, by
  the same rule. 572, a seasonal world, has a pull from two tiles after 3 ticks (1385-1388), which the rule gives as well.

| Value | Here | Samples |
| --- | --- | --- |
| Time between his attacks | 4 ticks | e188f12e 14, 18, 22, 26; db1de8c7 throughout |
| Most damage, Fire Blast and blow | 10 | the Wiki; the highest recorded, twice by Fire Blast and once by a blow |
| Chance to hit | main's roll from his and the player's levels and equipment (ours) | Fire Blast 10 of 25 landed (db1de8c7 9 of 22, e188f12e 1 of 3), for 1 to 10; blows 6 of 15 hurt (db1de8c7 6 of 14, e188f12e 0 of 1), for 1 to 10 |
| Grab | at every attack out of melee against Protect from Magic (the Wiki) | one, e188f12e 14; the prayers of that player are not in the recording |
| Reach of his casts | 32 tiles, the whole room (ours) | 15 tiles, e188f12e 14 |
| Walks up without casting | within 2 tiles, after a pull (ours) | cast at 4 (e188f12e 26), none at 2 (27-30), nothing at 3 |
| Hitpoints given back | 9 (the Wiki says 12) | one, e188f12e 267-294: the boss bar has him at 0 at 267 and at 10 at 280, before any new hit, and a blow of 11 ends him at 294. He regains one every 20 ticks (274 and 294 here), so he was given 9 |

- Ours: after a pull his fight stops for that tick and he turns on the player again a tick later, for one moved in a tick cannot be
  fought in it. If the step towards their old tile is blocked he takes none. While the player is under him he tries one of
  the four straight sides at random each tick, as any monster on this server, and only that one; a player who fights back
  there holds him (red X). One who has walked beside him before the grab lands is not moved. db1de8c7 has no pull and the
  player beside him throughout.
- Not settled: what starts him walking (the pull, or the player within some distance), a cast at 3 tiles, and later pulls. The user's
  capture has him shift a tile or two after the player (2229-2758).

- Without Silverlight, in melee: "You can't kill Agrith-Naar except with Silverlight." the tick after the
  blow (e188f12e 267-268). Out of melee: "Silverlight's power can't affect Agrith-Naar from this far away."
  (2709).
- The kill: Darklight, stage 124, "Throne of the Demon" and the first box come as he starts to fall; the
  second box takes its place a tick later with no continue; he is gone, and his ashes there, 5 ticks after
  the first (e188f12e 295-300, db1de8c7 14467-14472). Ours: with another chat or window up as he falls (a level-up box,
  a bank) the boxes wait until it is gone, for one who has not left; the journal has him slain from stage 124 on and says to
  take Darklight off for the talk that ends the quest (the Wiki). Live's health bar
  stands at 0 at the unarmed blow (e188f12e 267); ours may show 9 at once and was not checked in a client.

## Uzer during the storm (stages 90-110)

- The first climb out of the temple is stopped by falling rocks: the message, spotanim 271, a shake and
  a hit of 1 (1901; 3333 t2232, 572 t1233). The next climb arrives in the storm: "You must fight your
  way against a sandstorm!", overlay 296, sound 1314 (1906); going down closes it (2027).
- After going down, rocks fall again some ticks later with no message (2036; 572 3 ticks, 3333 18).

## Dialogue

The transcript's text, through osrsreboxed-db (`data/dialogues/corrections.json`, "Shadow of the
Storm"), with the capture's additions: Reen's "Do you know where Silverlight is?" in each of his talks
(80, 1122, 2100; 137 banked), his lines when Silverlight was lost in Uzer (1560) and the throne room
(2108), his menus there and in the fight (2090, 2243), Evil Dave's "And I love that evil black sword!"
(714) and his greeting without "sister" (1028), the player's "I'll get ready." (1626, 1660), Denath's
stage-80 talk (1644), Tanya's own stage-80 line (1673) and the player's name where the Wiki has its
editor's (1788). Chatheads are the clicked NPC's (1984, 1985, 1986, 1987, 913, 6277), the sigil form's
in a ritual (898, 904). The chat animation of each of the 139 lines 6fda120d and db1de8c7 hold (Reen's first at 6fda120d
2394 and 7540d139 27455) is in `server/plugins/quests/data/shadow-of-the-storm-chatheads.json`, by the NPC talked to, the speaker and the whole line,
with the golem's regret and the player's answer after the quest (rsprox.net 3168, revision 232.1, normal world 367, 1344 and 1346);
any other line keeps the default. Open: the lines as said to a female character ("her", "She's") and with an incantation in
another order than the recordings', which have the default for want of a recording.

Open: the rug merchant's storm lines at stages 90, 100 and 110 (the Wiki's transcript and Trivia: the carpets fly in any
weather). Searches of rsprox.com for those words found none, so the merchant talks as usual.

Three wordings of theirs are ours in the quest's plugin, the transcript having others: Badden's "Alright!"
(6fda120d 4331), the one line "Don't worry. I'm here to kill the demon! This is the demon-slaying sword
Silverlight, ..." with the dyed sword (6fda120d 3277) and the empty row after Matthew's "*gulp*" (db1de8c7
14256).

## Recorded differences (the Wiki's kept)

- "You must hurry!" after the player's "Not yet." to Reen (the capture ends there, 84).
- Patrick, not Matthew, says "Look, we've told you not to do that." after Tanya's laugh (capture 887:
  Matthew).
- Badden's "Well I came here and opened a portal..." (capture "Well, I came here...", 390) and Reen's
  post-quest "un-summoned" (capture "un- summoned").
- Patrick's "Those gems on the demon's throne look valuable..." shows while The Golem's gems are still
  on the throne (the Wiki's condition; the recording account had taken them).
- Dyeing Silverlight takes every clean Silverlight carried (the Wiki's warning on the Silverlight page).

## Recorded and not sent

Varbit 12393 (busy) around talks and scenes; client script 5931 as the escort's control ends (6fda120d 2776, db1de8c7 13181);
at completion varp 456 to -50 and back, and scripts 5931 and 4871 (e188f12e 314); the Fire Blast on Matthew's sound 155 as the
player's own (db1de8c7 14311; ours is an area sound). Hits of 1 in Uzer during the storm are not explained: 6fda120d 4387, 4419
(it closes an open box), 4424, 4435.

Five more hits of 1 are falling rocks in the temple, each a tick after spotanim 271, the shake and the collapse sound:
6fda120d 4471 and db1de8c7 14229, the rocks 2 and 13 ticks after the climb down lands (4468, 14215); and db1de8c7 13997, 14002 and
14032, on a player who stayed below after the first climb was stopped (13976). Ours has rocks fall once after a climb down,
3 to 18 ticks after the click, and none on one who stays below.

Agrith-Naar regains a hitpoint every 20 ticks: e188f12e 194, 214, 234, 254, 274 and 294, worked out from his boss bar and the hits
on him, and db1de8c7 has the same interval. Ours has the server's default of 100, as on main: the shared list of
measured rates (`npc-regen-rates.json`) does not have him, and was left alone.

## Menus

Live leaves out the option just asked when a talk's menu comes back (every one of the capture's 35
talk menus; Denath 785-806, Badden 369-412); the ritual's word menus stay whole. Badden's golem and
portal answers end back at his topics without the topic that led there (405, 451), where the
transcript returns to his opening question.

## Ours

- The descent rockfall's spread (3-18 ticks) is from one sample each.
- Every talk, menu and box ends when its player is taken out of it or another chat or window comes over it
  (`server/plugins/quests/shadowofthestorm/Talk.ShadowOfTheStorm.js`).
- Dyeing takes the ink or mushroom, and the clothing, from the slots they were used from, looked at again when a question is
  answered.
- Denath's call, a helper's arrival and the falling rocks are for one who is there: the first two wait for any chat, window,
  shove or teleport to be over, the rocks pass over them.
- A sword on the ground counts as lost, a tome on the ground does not.
- One who falls with Agrith-Naar has not beaten him: he is given back the same 9 hitpoints with no message.
- The journal at stages 30, 50, 70, 80, 100, 124 and after the quest (the capture opens it at 10, 20, 40, 60,
  90 and 120).
- Another feature's fade over a cutscene, or in the place of the escort's own, ends it and is left as it is.
- The refusal for a player without The Golem and Demon Slayer (no source has Reen's).
- The room is a private area at the source coordinates rather than a client instance.
- The strange implement on the golem once it is reprogrammed: the default "Nothing interesting happens.".
- Black dye gives the vial back for every item it dyes. The capture shows it for the desert shirt and
  robe and the red cape (528, 537, 543), and the Wiki's Black cape page agrees; the Wiki says nothing
  for the other desert clothes, so they follow the capture.
- Darklight lost at stage 124, before the talk is through: nothing hands out another, so the quest cannot be finished. An
  open decision; no source shows it.
- Dying in the fight: no source covers it. The player respawns as from any death, the stage stays 120,
  and the portal brings back a room with Agrith-Naar at full health and the cast that had arrived.
- A Demonic tome lost after Matthew has read it (stages 70 to 110): he hands over another before his talk,
  when none is carried, banked, on the ground or in the grave. No source shows it. The second ritual needs the tome's word order, and
  the kilns can only be searched at stage 60.
- A logout in the summoning before Matthew's death line: he is dead at the next login (he always dies
  in that scene).

## Runs

### 2026-11-24 · agent · claude-opus-5-5

- **Start:** fresh account `sotsrun1`, The Golem and Demon Slayer completed by fixture, stage 0, one
  `::tele` to Reen. Every later leg walked or travelled by Quest Helper; the fight in melee to the kill.
- **Found and fixed:** Denath's lines inside Evil Dave's escort talk neither moved the stage nor used the
  player's words (the triggers keyed on the NPC clicked); menus repeated the option just asked; the
  player's "Did you see anything happen last night?" and "Yes." to Matthew were missing (osrsreboxed-db);
  the escort's Dave stayed in the room; the implement on a reprogrammed golem said nothing.
- **Checked as is:** rewards once, the repeat chant, relog (stage, varbits, items), the offline save, the
  post-quest room and talks, Reen's lost-sword recovery.
- **Vision (after the fixes, account `sotsvis1`, stages set for the setup):** frames of the escort, the
  first ritual's closing and the summoning at a reader's pace: none black, the view and minimap back after
  each, everyone on screen. Tanya's death and the storm were checked over MCP, without frames.
