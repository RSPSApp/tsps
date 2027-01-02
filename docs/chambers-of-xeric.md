# Chambers of Xeric

The Chambers of Xeric raid, Normal and Challenge Mode, on Small, Large and Full layouts. The rules are the OSRS Wiki's; what the game shows is checked against six rsprox recordings. They ran on Grid Master worlds, so they decide ids, animations, messages and timing, and the Wiki decides numbers. Each unit's header says which values come from where, and what's left unverified is listed at the end.

The plugin is `server/plugins/minigames/ChambersOfXeric.plugin.js`, which loads one unit per area from `server/plugins/minigames/cox/`.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Mount Quidamortem, parties, scaling, map layouts, entry, points overlay, party tab, floors, deaths, leaving | Checked against captures, driven through |
| 2 | Resource rooms, storage units, skilling, raid Herblore, food and potion points | Wiki and cache only: no recording uses them |
| 3 | Monster scaling, exit crystals; puzzle rooms: Ice Demon, Thieving, Tightrope, Crabs | Checked against captures; puzzles not played through |
| 4 | Tekton, Muttadiles, Vanguards, Vasa Nistirio | Checked against captures, fights shortened |
| 5 | Vespula, Guardians, Shamans, Mystics, scavengers and shortcuts | Checked against captures, fights shortened |
| 6 | The Great Olm | Checked against captures, fight shortened |
| 7 | Completion, counts and personal bests, Challenge Mode target time, the ancient chest, Captain Rimor's capes, Combat Achievements | Checked against captures, driven through |

The rooms' set-up is covered by `server/tests/chambers-of-xeric.test.cjs`. A whole raid has been driven through the agent MCP (see [Checking it](#checking-it)), with monsters' hitpoints lowered by the test helper and the puzzles finished by `::coxclear`, so no fight has been played at full length.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.ChambersOfXeric.js` | Ids, tiles, vars, the chat-channel bridge and helpers. |
| `Layout.ChambersOfXeric.js` | The 26 layout patterns, the combat rotations, room generation, laying floors out, Challenge Mode's floors. |
| `Map.ChambersOfXeric.js` | The raid's instance: rooms copied and turned, wall chunks between them, the Olm's chamber, tiles inside rooms. |
| `Parties.ChambersOfXeric.js` | Parties: one per chat-channel, the advertised list, leaders. |
| `RaidState.ChambersOfXeric.js` | A raid: entering, starting, stages, points, deaths, leaving; the `Room` base class rooms extend. |
| `Lobby.*` | The recruiting board, the party page, the entrance. |
| `Raid.*` | The party tab, steps, passages, holes and ropes, deaths, damage points, the raid's rules. |
| `Storage.*` | Private and shared storage, building and upgrading the units, the mountain's unit. |
| `Resources.*` | Resource rooms: fishing and the cave snake, bats, herb patches, weeds, gourds and geysers, saplings, tools, the energy well. |
| `Herblore.*` | Cleaning the raid's herbs, mixing its potions. |
| `Supplies.*` | Points for food and potions to their makers; answers `potions:area`. |
| `Monsters.ChambersOfXeric.js` | The monsters' base stats and the Wiki DPS calculator's scaling. |
| `IceDemon.*`, `Thieving.*`, `Tightrope.*`, `Crabs.*` | The puzzle rooms. |
| `Tekton.*`, `Muttadiles.*`, `Vanguards.*`, `Vasa.*`, `Vespula.*`, `Guardians.*`, `Shamans.*`, `Mystics.*` | The combat rooms. |
| `Books.*` | The books the bosses leave behind. |
| `Scavengers.*` | Scavenger rooms and the large room's shortcut. |
| `Olm.*` | The Great Olm's chamber. |
| `Rewards.*` | Completion, the ancient chest, Captain Rimor's capes. |
| `Timeboard.*` | The Challenge Timeboard: the world's five fastest Challenge Mode times, the best by team size, the board's Read. |
| `CombatAchievements.*` | The tasks the raid's end decides; rooms finish their own through its `complete`. |
| `Commands.*` | Developer commands. |

## Mount Quidamortem

| What | Where (cache) | Notes |
| --- | --- | --- |
| Recruiting boards (29776, Read) | (1240, 3549), (1246, 3562) | Open the board. |
| Chambers of Xeric (29777, Enter) | (1232, 3573) | The way in. |
| Captain Rimor (7595) | (1234, 3568) | Already spawned. Talk-to is his transcript; Claim-cape comes in phase 7. |
| Bank chest, private storage unit (30107) | (1254, 3572), (1256, 3572) | The unit holds what was left in private storage; it must be emptied before entering again. |

**Parties belong to chat-channels** (OSRS):
- You need to be in a chat-channel and be at least a Recruit in it to make a party; the channel's owner's party is the channel's.
- Without a channel, Make party closes the board for the warning. Continue opens the board again (rsprox.net 2528 t338-344). We cancel that return if the player joins a channel, moves, starts another action that takes over the box or leaves the game.
- The party page lists the channel's members standing on the mountain.
- Leaving the channel leaves the party (and the raid). A leader who leaves hands the party to the best-ranked raider who can kick from the channel, or else the party is disbanded.
- A leader who only logs out hands it on the same way. With no one to take it, the party keeps its leader for as long as anyone is inside its raid; with nobody inside, it is disbanded.
- The friends chat plugin answers `friends-chat:channel` ({ player } or { key }), `friends-chat:join` and `friends-chat:leave`, and announces `friends-chat:left` when anyone leaves a channel.

**The recruiting board (499)** lists 40 advertised parties. Each row (script 1566) is leader, members, preferred size, combat level and skill total, Challenge Mode, and age in ticks. Its buttons are Refresh, Make party, and each row's View.

**The party page (507):**
- One script 1517 per member: name, combat, total, kill count (Challenge Mode's when it is on), then 23 skills in the script's order.
- Then the header (script 1524): the title, your state (0 outsider, 1 member, 2 leader), advertised, and adverts left. The settings, the advert and Disband are the leader's; anyone else in the channel reads the page.
- Varbits:

  | Varbit | What |
  | --- | --- |
  | 5428 | You lead the party |
  | 6385 | Challenge Mode |
  | 5433 | Preferred size |
  | 5426 | Preferred combat level |
  | 5427 | Preferred skill total |
  | 9539 | Scale (varp 3062) |
  | 5408 | Map layout: 0 Small, 1 Large, 2 Full (varp 1432); Challenge Mode shows Full |
  | 9541, 3288 | The maker's last scale and party type (varp 4064), kept over a login; 3 is Challenge Mode |

- Buttons (component 3, slots 0-10, enum 1539): Join/Leave, Advertise/Delist, Disband, Refresh, Back, the three preferences, Scaling ("Set the number of players to scale the raid by (or 0 to clear it):"), Challenge Mode, and Map Layout ("How large of a layout to generate?" Small, Large, Full). Captures 820, 843 and 3389.
- The header's adverts number is 15 in every capture, and the cache has `raids_daily_adverts`, so it's a daily allowance here (the reset is an estimate).
- Settings can't change once the party has entered.

**The entrance:**
1. The first time, a warning: "Items left in a dungeon cannot be retrieved. Participants may be ejected at any time. Don't risk dropping items that you want to keep." with "Accept warning and proceed." or "Cancel.".
2. Then it checks, in order:
   - you need a chat-channel and a party;
   - you can't enter a started raid;
   - before the leader is in, only Generals and up may enter.
3. The raid is built for the first who enters (rsprox.net 2528, rev 229, a solo leader, t421-431). Counted from the tick they are at the entrance:
   - 1 tick later the screen goes black: overlay 174 and `948 [0, 255, 0, 0, 15]`, with the combat target's HUD hidden (303, script 2249);
   - 2 ticks later they are inside, with "Inviting party..." and sound 1952;
   - 3 ticks later the points overlay and the party tab open;
   - the party tab's raiders and highest combat level (varbits 5424 and 12285) follow 8 ticks after they are inside, and are 0 from the tab's opening until then (ours: a raid begun sooner has them at once). Until then the scale (9540) is the party's scaling: 50 for a party scaled to 50 (820 t1333-1340), 0 when it is cleared (2528).

   The recording has no line about the raid being constructed in its 17 builds, so there is none.

   Entering a raid that already stands is the same way in (820 t2336-2339: at the entrance, black, inside with sound 1952, the overlay; the maintainers' review of #11077 found the same in 236/911325 t8213-8216, which isn't public), with two differences: there is no "Inviting party...", and the counts are full with the overlay. Ours: so for a second raider right behind the first too, while the first still waits for theirs. Login's return to a raid keeps its own fade.

   As the first raider lands, the rest of the party on Mount Quidamortem read "Your party has entered the dungeons! Come and join them now." with sound 1952 (820 t2324; the maintainers' review of #11077 found the same in 227/910528 t4650 and 227/910565 t3763, which aren't public). A click that never lands tells nobody. A later raider's entry tells nobody either: 820 has the line once, though the party grew before the recording player went in (t2324-2339; read from the counts). On a Reload the same line goes out as the leader lands in the new raid (ours: no recording found shows what others see then).
4. A player who dies between the click and being let in stays where they fell, and one who teleports goes where the teleport takes them, as on the other ways in. Neither is in the raid. Their party is still theirs. While anyone else is inside or on their way, a leader's place is kept for them (ours). Clicking Enter again changes nothing. If whoever the raid is being built for logs out or leaves the channel and nobody else is in, it closes.

## The raid

**Layouts.** Rooms were rebuilt from where NPCs stand in each recording:
- A raid takes one of the party's map layout's patterns: room kinds and the direction each is entered from, two floors. Small has 24 patterns, Large 3.
- "Map Layout: Small." / "Large." / "Full." / "Challenge Mode (Full)." follows "The raid has begun!".
- Large raids have five combat rooms and three puzzles (Wiki). Recordings 843 and 3282 are `#SCFCPC*#CPPCSF*`, 3285 is `#SCCFPC*#CPCSPF*`. The third pattern and all but one small one (`#SCFPC*#PCCSF*`, 820) aren't confirmed by a recording.
- Combat rooms are a run from one of two rotations, either way round (843 and 820 forward, 3282 and 3285 backward):
  - Tekton, Vasa, Guardians, Mystics, Shamans, Muttadiles, Vanguards, Vespula;
  - or Tekton, Muttadiles, Guardians, Vespula, Shamans, Vasa, Vanguards, Mystics.
- Two of the four puzzles are drawn (a layout with a third puzzle slot repeats any of the four); scavenger and resource rooms are drawn from their two kinds.
- Full, and so Challenge Mode, is always the same three floors with every combat and puzzle room. Recording 3389 confirms the rooms and the path through them.
- A floor's end room is always the same version by floor, in all five recordings: the last floor has the second version (hole 29735), the floors above it the first (29734). On Full, the middle floor's is the copy at chunk y 640 (hole 32542).
- Every layout is 4x2 rooms (16x8 chunks).

**Scale** (820: a party scaled to 50 reports "24+ players"): the raid scales to the higher of its raiders and the party's scale. Monsters, the Olm's phases, caps, varbit 9540, and the team size in messages and personal bests use it. Team-size Combat Achievements (Solo, Trio, 5-Scale) count the raiders who started it: no source says a scaled raid counts as its scale.

**Reload** (the first room's steps, 2528): before the raid begins, the leader can generate a new layout ("Reload the raid to generate a new layout?"). Anyone else inside is put out (Wiki), a tick after the answer. The leader goes from one raid straight into the next and is never outside, the same 16 times (t471-686): the screen goes black with the answer (`948 [0, 255, 0, 0, 50]`), 2 ticks later they are on the new raid's start tile with "Inviting party..." and no entry sound, a tick later the overlay and tab open again, and the tab's counts, cleared with it (the scale to the party's scaling), come back 8 ticks after they are inside. A next reload that lands at or before that tick leaves them out (t611-619); one that lands later still gets them, even in the black (t527, t565).
- In those 2 ticks only the transferring leader is barred from teleporting and dropping items by the transfer. A cancelled transfer uses the same item and movement checks as ejection. The existing inside marker covers both waits, so shutdown recovery removes late pickups too (our safety choices, no public recording).
- A leader who dies in them gets up on Mount Quidamortem with their own items, one who logs out is saved there, and one who leaves the channel is put out there (ours: no public recording).

The fade starts when the answer is handled. In 2528 the answer packet precedes the fade by zero or one tick. The timing here does not reproduce varp 1427 (490971522 at first landing, then -1 on each reload landing and a new value four ticks later), varp 2926, entry varbits 13069, 13071 and 4605 or the repeated side tabs.

**Open differences on the way in** (820 t1331-1340 and t2337-2339, 2528 t421-431):
- Live clears the fade's caption (`174:4`) before each fade. Our client unloads that overlay when it closes, so nothing is seen of it.
- Once counted, live's varbit 9540 is the party's scaling plus its raiders: 53 for 3 raiders scaled to 50 and 54 for 4 (820 t1340, t2430). Ours is the higher of the two, 50, as in **Scale** above.
- In the tick after the overlay, live marks party members who aren't inside in grey (7f7f7f) on the tab (820 t1334); ours are white like the rest until the raid begins, and the list comes with the overlay.
- Varp 1427 changes for the party on the mountain with the line that tells them to come (820 t2324), and is not sent.

The answer to the Reload question, and to the party tab's "Begin the raid.", counts only from whoever leads the party at that moment, still in that raid.

**The instance** (`CoxMap`):
- Rooms are 4x4 chunks of the cache's raid map: chunk x 408, 412 or 416 for the path turning west, going straight or turning east; chunk y and plane per room.
- Each room is turned to face the way the path enters it.
- Floors go on planes 3, 2 and (Challenge Mode) 1. The gaps are a wall chunk (416, 647) turned at random.
- The Olm's chamber, 5x7 chunks from (402, 713), is copied beside the raid on plane 0, so the whole raid is one 16x16 instance.
- Tiles inside rooms are given as they are on the cache's map and turned with the room.
- Landings on ropes and holes move to the nearest open tile (the player is then walked off them).

**Starting and stages:**
- Everyone lands in the first room. Its passage stays shut until the leader starts the raid from the party tab ("No-one may join the party after the raid begins."). Trying the shut passage brings the leader to the party tab with a silent message (2528 t698, Grid Master 3389 t3059 and t3062). The first room's bank chest shuts as the raid begins (47420 to 47419).
- Reaching plane 2, plane 1 (three-floor layouts) and the Olm's chamber completes the Upper, Middle and Lower levels: "<Level> level complete! Duration: m:ss", and the respawn moves to that floor's start.
- Durations are ticks since "The raid has begun!" (the CM runs: 7:52.80 is 788 ticks), shown as `m:ss`, or `m:ss.cc` with `option_precise_timing` (11866) on.
- The raid's announcements (begun, map layout, level complete, completion, special loot, "slain by" drops) are friendschatnotification messages (type 11).
- These raider action lines are spam (type 105) in every public recording that has them (rsprox 820, 843, 3282, 3285, 3389; rev 234-235, all Grid Master worlds): "You swing your axe..." at the Ice Demon's saplings (26, all five) and at the Muttadiles' tree (25, in 3282 and 3285), "You hack away some of the meat." (17), "Some cavern grubs have hatched; you take them." (26), "You douse the flame." (8), "As you pass through the barrier, a sense of dread washes over you." (5), "You swing your pick at the rocks..." (1). Others are game messages, such as "You hack away the final pieces of meat." (1) and "You leap away from the flame, getting slightly scorched in the process." (2).
- Music: Upper Depths (492) on the top floor, Lower Depths (487) below it, Fire in the Deep (493) at the Olm, silence (147) on completing, through the map's `getMusicTrack`; jingle 152 on completing.
- The party tab (500) replaces the chat-channel tab:
  - Varbits: 5423 you lead, 5424 raiders, 9540 the scale, 12285 the highest combat level, 5425 the stage (5 once complete, which stops the client's timer), 6386 the timer (sent at least every 7 ticks).
  - Scripts: 1547 the list's size, 1548 a member, 1553 who you can kick.
- The points overlay (513) is on the HUD: varbit 5431 the total and varp 4609 (`raids_playerscore`) your points. For a raider who logs back in, Play on the welcome screen sends the game window again, without the overlay: the raid opens it once more (`showPoints`).

**Points:**
- Checked award by award against five live solo recordings (`raids_playerscore` is sent for each): 2,493 of 2,508 the same, the others 1-3 points off.
- Damage to the raid's NPCs gives 5 points each (the abyssal portal: 8), on the tick it is rolled, even if the target dies before it lands. Each NPC has a limit of its scaled hitpoints x that rate, which the whole party shares (820, four raiders: the portal's and Tekton's): in full up to half of it, then less in a straight line to nothing at the limit. Fractions count in the sum; an award is rounded, and at least 1 until the limit. Each of Vasa's crystals has a limit 3% under the last one's (solo 595, 575, 555, 535).
- Scavengers give 3 a kill instead: in full for 10 kills, then less to nothing after 20 (times the raid's scale: ours).
- The Guardians' knock-back gives 40 points from each (one rev 243 capture; 38 in rev 234 ones, all Grid Master worlds), within a cap of its own (Wiki: it grows with the raiders, "but the exact formula is not currently known"). Ours: 800 points for each raider there at the start.
- A chop at the Muttadiles' meat tree gives a tenth of its damage a tick later; the bats' chest in the Thieving room 250 (one capture).
- Only raiders there at the start earn points.
- Personal points aren't capped during the raid (Wiki); the team total's varbit shows up to 131,071.

**Leaving by the steps** (rsprox.net 2528 t943-948): choosing Leave starts the fade on the points overlay (1512) and plays 1956 together. One tick later the player is back at (1246, 3558) and the tab counts and timer clear. On the next tick overlay 174 fades back in (948 over 50 client cycles). It closes two ticks later. A new overlay takes precedence. Other ways out keep their own timing.

**Deaths are safe** (Wiki):
- 40% of the player's points are lost; if they had under 5% of the team's total, the team loses 5% instead.
- Raid-only items drop where they fell, and they wake at the floor's respawn.
- A death under way finishes as the raid's, whatever happens meanwhile: a raider who leaves while dying (the steps, an escape crystal, leaving the channel) goes once they are up at the respawn, and a raid ending (its leader left, and no one else can lead it) waits for its raiders' deaths. A Reload is refused until the death ends. A death that never ends holds them for 10 ticks at most, as a logout's wait does.
- A raider let go by the raid is still the raid's until the fade moves them out: a death begun or under way in that tick is safe and gets up on Mount Quidamortem with everything, and a logout in it saves them there, not on the raid's map. One let go on the way in was never inside, and stays where they are. A death that stops on an error before its death hooks ran is handled the same way; one that stops after them has had the raid's death already and is not counted again (`player:death-failed`).

**Crossings** (the tightrope, tendrils, rubble, fires, the Olm's barrier): a crossing belongs to the raid's map. It ends where the raider is once they die or are out of the raid, without its experience, up to the tick that would give it. The raider is held during it, so a walk click does nothing until the far side (ours: the transcripts list no walk clicks). A climb through a floor's hole or up its rope ends the same way: a raider who leaves the raid during it goes to Mount Quidamortem, and one who dies during it gets up at the respawn, not on the next floor.

**The party dissolving** (820 t2306-2320 and a later solo capture, the same ticks): a leader who leaves the chat-channel with nobody to take the lead sees "The raiding party has dissolved." at once, in a box without a continue, as the tab's counts and timer clear and the points overlay goes black (1512). There is no sound. One tick later they are at (1246, 3558), their points at 0 and their prayers off. On the next tick the box comes again with its continue, over the fade back in (174, 948 over 50 client cycles). Both stay until the box is closed. Live starts the mountain's music only then; ours starts it on arriving. What the rest of a party sees, and a leader who hands the party on, are not recorded: both keep the plain fade.

**Leaving:**
- The first room's steps: "You will not be able to rejoin this raid again." (Leave the raid. / Stay.). Out is (1246, 3558) on the mountain.
- A pending forced move prevents entry, including into a standing raid. Moving off the raid map cancels a shove begun there immediately, even during ejection. An in-room Guardian push still lands. A destroyed raid leaves a relocated player at the new destination and allows a new push there. Our safety choices (no public recording).
- Supplies are checked again as a raider who leaves (the steps, an escape crystal, the channel or a kick), or whom a destroyed raid puts out, is moved out. The existing place-bound `cox:inside` marker stays while the player is still on that raid's map. A shutdown there returns the raider to the mountain without those supplies. If another move takes them off the map first, we recover supplies immediately and keep their destination across shutdown. Older unmarked instance saves still return to Lumbridge with their inventory. This is our safety choice (no public recording).
- All doses of raid antipoison (25754-25765) count as raid supplies for removal and login recovery. This follows the shared storage and potion lists (no public recording of the exit gap).
- Raid-only items are dropped on the way out, and by a logout. A logout in the Olm's chamber drops none (Wiki, 6 January 2017): the raider still has them on their return, and login takes them if the raid is over by then. What was in Guide prices beside a full inventory waits at the raid's respawn. A raider who is out again before the fade has put them back in leaves the supplies there too.
- The raid is destroyed when its leader leaves it for good (the steps, an escape crystal, leaving the channel) and no one left inside can lead it ("As there is no one else eligible to kick players from this channel, the raid has been destroyed."), and when the last raider inside is gone.
- A leader who logs out ends nobody else's raid (Wiki: a logout takes you out once "the raid party has all left"). The lead passes to a raider inside who can kick from the channel. If there is none, the raid goes on and waits for its leader, whoever else leaves, dies or logs out, for as long as someone is inside. The leader is still its leader on their return. No recording shows this, so what the others see meanwhile is ours: nothing changes for them.
- A raid takes 100 raiders. Until it begins, a leader who is logged out counts as one of them, and so does whoever it is being built for.
- "No-one may join the party after the raid begins.": it begins with everyone in. While somebody is still on their way in (2 ticks at most, the fade included), Begin says so and the leader asks again (ours). It then counts those who got in, and from then on neither the entrance nor a Reload asked for before lets anyone in.
- When a raid ends and its leader isn't in the party's channel, the party is disbanded, so that the channel can make another.
- Logging out inside puts you back in when you log in, if the raid is still going and you were in it from the start; otherwise you are put outside ("Your party could not be re-found."). Before the raid has begun, only its leader is put back in, to begin it; the others walk in again, or out by the steps.
- A raider who is logged out as the Olm falls is still one of the party (Wiki: a logout takes you out once the raid party has all left). They have the target time's points and their own rolls with the rest, kept in the chest while the raid lasts, and their count, messages, best time and Combat Achievements on their return. A unique drawn by someone who left for good is still lost.

**Rules:** no teleporting ("You cannot teleport from the Chambers of Xeric."); no dropping items before the raid starts ("You should keep your raiding dungeon tidy until your raid has begun."); the raid is multi-combat.

**Not in OSRS, so not built:** member-rank point boosts, and reduced points below combat level 115.

## Supplies

**Storage units** (Wiki):
- Every unit in the raid starts tiny (25 personal items, no shared space) and is built up together: small (Construction 30), medium (60), large (90), massive (99), two mallignum root planks and 150 XP a tier, 100 points a tier and 10 a plank (five captured builds). Building past a tier costs the tiers between. It takes a hammer, an Imcando hammer (main or off-hand), a dragon warhammer, an elder maul or Statius's warhammer (Deadman's; Wiki), worn or in the pack. The build shows the tool, with the cache's own animations: `human_poh_build` 3676, `human_poh_build_imcando_hammer` 8912, `human_poh_build_dwh` 7049, `_dwh_ornament` 9351 and `_dwh_bh_corrupted` 10046, `human_poh_build_elder_maul` 11127 and `_elder_maul_ornament` 11128. Ours: Statius's shows the plain hammer's 3676, as the cache has none for it; a wielded warhammer or maul shows first, then an Imcando hammer, a plain one, and last a warhammer or maul in the pack.
- Personal / shared space: 30 / 250, 60 / 500, 90 / 1,000, 120 / 1,500.
- The shared storage takes the items of cache enum 1666 only. Kindling can't be stored (since December 2023).
- Raid-only items left in private storage are gone once outside; anything else waits in the mountain's unit, which must be emptied before entering again. An Ultimate Ironman can store nothing; what an older save has there leaves by Withdraw, not by Bank-all.
- Interfaces (unverified): private 271 (inventory 583), shared 550 (inventory 582), side panel 551. Withdraw/deposit 1, 5, 10, All, X.
- The private storage's list (271:6) can be dragged to rearrange it, as the Tackle box's grid can: a drop swaps the two slots, and a drop on an empty slot moves the item to the end. No capture drags one.
- Ultimate Ironmen can build and upgrade the unit but cannot store anything in it (Wiki); a normal account is unaffected. The refusal's wording isn't in a capture.
- Building opens the creation menu (458), by the Wiki's key list. No recording opens it, so its rows and icons are a best reading of the cache (items 21037-21042, 24660-24663).

**Resource rooms** (Wiki for levels and XP, unverified timings):
- Fishing (room A): rod and cave worms, fish 1/15/30/45/60/75/90 for 20-38 XP. One of three spots hides a cave snake that rises, bites (3-6) and steals a food when fished; the spot moves every 50 ticks or after 10 rises.
- Bats (room B): a butterfly net wielded (99 Hunter barehanded); two or three bats of one type among the three best the raid's top Hunter level allows.
- Herb patches: golpar 27, buchu 39, noxifer 55 Farming; seeds from raking weeds (until cancelled, 1-3 seeds of a kind) or later from bosses. A stage every 12 ticks, grown at 4; three lives when picking.
- Gourds: Pick or Pick-lots at the gourd tree, filled at a geyser (click it, or use a gourd on it).
- Saplings give kindling (28 at most), Woodcutting XP by how many a chop gave (Mod Bruno's table). Kindling lights a fire for cooking (Firemaking 48 XP).
- Tools lying about: old tools (rake, spade, seed dibber), bronze axe, iron pickaxe, hammer, tinderbox. The energy well restores run energy.

**Herblore** (Wiki): herbs clean at 47/52/60 for 1/2/3 XP. A clean herb, a second ingredient and a water-filled gourd make a 4-dose potion of the best strength the level allows; overloads take noxifer and an elder, twisted and kodai potion of one strength and come out no stronger than the level allows. Antipoisons (noxifer and cicely) give 90 seconds, six and nine minutes.

**Cleaning** (rsprox capture, local recording 1000495, rev 227, ticks 1950-2058, buchu leaf): each Clean click cleans the clicked herb at once in its own slot, with one of the herb-cleaning sounds 3920-3923 at random and the spam line "You clean the Buchu leaf." (the clean herb's name). Several clicks in one tick clean one each; nothing repeats on its own. Golpar and noxifer are taken to work the same way. Ours: the refusal below the level.

**Food and potion points** (Wiki, and live captures where said): the cook gets 4 + 8 x tier per piece eaten, tiers 1-7 (captures: 60 for a psykk bat (6)); x1.5 when someone else eats it; soft cap 20 x raiders pieces, falling to nothing at the hard cap of 40 x raiders. Potion makers get points per sip (x1.5 for someone else's): 400 for an overload (+) and 112 for Xeric's aid, revitalisation and prayer enhance (+) (captures; the others are taken as 112), up to 5 sips per raider, then 5 more worth less and less. Food and sips are paid in two halves, each counted and rounded down: solo, ten in full and then 10/10, 9/10 ... 1/10. The maker is on the item itself (meta `cox:maker`), which follows it through inventories, storage, drops and doses. A potion from a boss credits whoever picks it up, and thieved Psykk bats their finder; anything from Vespula's room credits nobody. Prayer enhance and overload sips while the last is still working give nothing (captures 3282, 3285 and 820 put the limit between 376 and 458 ticks; 400 is used), unless a death came between (live capture).

## Monsters and rooms

**Scaling** (`Monsters.ChambersOfXeric.js`): base stats and bonuses from the Wiki's DPS calculator data, scaled as its Chambers of Xeric code does (checked against its tests): levels by the party's highest Hitpoints level, hitpoints by its highest combat level, both by party size, +50% in Challenge Mode (Tekton's defence +20%/+35%). Scavengers and vespine soldiers scale as solo monsters; the Olm's hitpoints follow its own formula. Core gives an NPC its own stats and max hit with `NPC.setCombatOverride` (core change). Max hits grow with the scaled offence (a derived rule; the Wiki gives them at base scale).

**Stat restore** (Wiki, Mod Ash): each monster's drained stats come back at its own rate.

**Immunity** (`Room.immune`, asked through `api.onNpcImmune`): a hit rolled at a boss that can't be hurt just then is a 0, with no damage XP and no points; a hit rolled before that still lands in full. The 0 stays one whatever writes the damage later (`HitDamage.block`: a scythe's later hits, a bounce, a life leech). Recorded for Vasa Nistirio at a crystal (234/00820, 239/930011), the vanguards' shells (234/00843, 234/03285, 235/03389, 239/930011, 239/930012), the Olm's left claw clenching or under its infinity sign (234/00820, 234/03282, 239/930011, 239/930012; the healing hits pay no XP) and Tekton reaching his anvil (234/00820). The same rule covers Vasa preparing his spell, his crystals, Tekton against Ranged, a landed Vespula or vespine soldier against Ranged and Magic, the large Muttadile in the water, a fallen claw, and Guardians against all but a pickaxe's own melee attacks (a spell cast with one worn does nothing; Wiki: "all other sources of damage will not count"); no recording shows those struck. Burns and other status damage are rolled by the same rule (Wiki, Burn: a burn is Ranged damage, and Tekton takes none). No thrall hurts a Guardian (Wiki); for the rest a thrall counts as its style's hit, as the Wiki has it for the crystals and the ranged thrall: a skeletal one does nothing to a crystal or Tekton, a skeletal or ghostly one nothing to a landed Vespula, and none anything to an idle crystal, a shell, the Muttadile in the water, Tekton at his anvil or Vasa as he casts (no recording has a thrall attack one of those). The dragon warhammer's special still lowers a Guardian's Defence (Wiki, Mod Ash). At a crystal Vasa takes no rebounds either (Wiki: recoil works in his combat form), and the clenched claw takes no direct damage.

**Rebounds** (`Room.blocksRebounds`: ring of recoil, Vengeance and other reflections; each still goes off and lands as a 0): none hurt a Guardian, a vanguard in its shell, the large Muttadile in the water or Tekton at his anvil. No recording has one there; they follow the immunity above. The Olm's head takes none until the final stand, although attacks hurt it: six Vengeances land as 0s (234/00820 t7751, t7759, t7815, t7966; 239/930011 t3305; 239/930012 t2597). In the final stand, and on Tekton fighting, they land (ours: no recording has one there, but for a 0 on Tekton as he dies, 239/930011 t1020). They also land on a vanguard out of its shell (239/930012 t1072) and Vasa, his blast's included (236/911325 t8577, 239/930012 t1903: 75% of the blast's hit, the tick after).

**Drops** from the raid's monsters are everyone's at once (captures: timeUntilPublic 0). Bosses announce them: "As Tekton is slain by X, his supplies are dropped for all." A monster felled by a rebound with no raider's own hit from the last 60 seconds on record is nobody's kill: nothing comes from its drop table (Wiki, Ring of recoil: such a kill typically drops no loot) and it isn't announced, but its room is done all the same (`Room.hearUncreditedDeaths`, a tick later). What the room lays down itself, the Ice Demon's and Vespula's supplies, still comes (ours).

**Rooms** share the `Room` base: exit crystals (`blockExit`/`clearExit`), the room's raiders, template objects, and death, before-death and hit hooks dispatched from `Raid.ChambersOfXeric`. Each room's header comment lists what comes from the Wiki and what is unverified. In short:

| Room | Wiki rules used | Not on the Wiki |
| --- | --- | --- |
| Ice Demon | Lighting 8%-78%, icefiends steal a kindling 1 in 6 every 3-4 ticks, 32 + 36 points, damage a third (fire 250%, demonbane full), prayer-chosen attacks, drops for everyone. From rsprox captures: the storm bar, thaw rate, thaw and death sequences, both attacks' projectiles, impacts and sounds, the freeze (see below) | attack bases 30/25, prayer reduction, freeze length |
| Thieving | Open chance 39%-61% (+21 lockpick), grubs 0..level/25 (min 1, 2 at 95), 16 grubs/raider (30 solo), 115 points, cap max(4500, Thieving/6 x 150), bats chest 5-25, 5/5/4 clearing batch | one version's tiles |
| Tightrope | Agility 80-100% of the party average, keystone dispels and kills the guards | XP formula, wander radius |
| Crabs | Style colours, smash stun by party size | orb turns at walls, crab count by party size |
| Tekton | Ranged immune, magic a fifth, 10-14 attacks, sparks 10-20, ~1.33% heals | timings, tiles, who a swing hits |
| Muttadiles | Meat tree (health, chance, damage), 1/3 erratic hits, eating at half health up to 3 times, stomp 1.5x, attack bases | submerged base |
| Vanguards | 40% / 33.3% imbalance, shells, shuffle timing (from captures) | prayer multipliers |
| Vasa | Teleport and blast rules, 1% every 2 ticks siphon, 66-67 tick crystal timer, crystal resistances, Defence restored on healing | boulder base, one version's tiles |
| Vespula | Flying (magic, ranged, halberds), landing from 20%, enraged stings, grubs 125, blossom heals 30 | landing, soldiers feeding |
| Guardians | Pickaxes only with the Mining multiplier, hitpoints formula | knock-backs |
| Shamans | Blob 31-39, counts, bases, spawn blast | aggression range |
| Mystics | Prayer-reactive melee, counts, range | aggression range |
| Scavengers | Bones and two rolls from their table, shortcut points 5 x level | counts between solo and 50 |

## The Great Olm

`Olm.ChambersOfXeric.js`, a room registered for the chamber (`raid.olmRoom`):
- The mystical barrier ("Pass" asks, "Quick-pass" doesn't; no way back) wakes it; it rises on a random side with a power (acid, flame, crystal), never the same twice in a row. Its head and claws are spawned in their dormant forms as it starts to rise and transformed into their risen forms 6 ticks later, as live does (7551/7552/7550 to 7554/7555/7553).
- The head attacks every 4 ticks through the Wiki's rotation (standard / empty / Crystal Burst / ... / Swap, plus the infinity sign in the last phase), facing the view with most players and catching up a skipped standard attack.
- Where the head turns: three views (north and south from the middle row out, the middle ten rows), a player counting in each that sees them. It keeps its facing for a standard attack while anyone is in it; otherwise, and on the other steps, it takes the view with most. On a tie a side whose hand was hit since the last of those other steps wins, even over the middle; with both sides hit a team draws it to the hand hit harder and a solo raider makes it cross over (from the middle, to the mage hand). With no hand hit: the middle if tied.
- The left claw clenches when the melee damage on it, summed up to a step that is not a standard attack, reaches 1/20 of its hitpoints.
- The left claw casts on every other step that is not a standard attack. A step its grip lands on doesn't count, so from then on the specials come on the other steps, the same one next (234/00820 t6536 and t7458, 234/03282 t7140, and the solo raid replayed). The grip comes 3 or 4 ticks after the right claw falls, on the Olm's two-tick beat.
- A Lightning bolt whose start tile is blocked starts a tile further along its way.
- A Crystal Bomb does 15 more for each tile closer than 4: 15 at 3 tiles, 30 at 2, nothing at 4 (820's recorder takes 13 and 26, the league world's 15% off). 60 on the bomb itself is the Wiki's.
- The left claw grips open under its infinity sign (820), and a claw killed while it signs falls without returning to idle first.
- The head turn and clench rules, checked against the replay below: 324 of 327 solo head turns and both clenches on their tick.
- Standard attacks (1 in 5 to switch style, prayer lets 20% through), spheres, phase attacks (1 in 3, 1 in 2 in the last phase, preferring unused ones), claw specials, Life Siphon in the final stand.
- Phases: 3 + raiders/8 claw phases. Both claws down: falling crystals, then it rises on the other side. In the last one the claws must fall within 34 ticks of each other, then the final stand.
- A Lightning hit blocks protection prayers for 5 ticks; a prayer tried while it holds is told "You've been injured and can't use that prayer!" (only in the Olm's chamber; the engine keeps its own line elsewhere).
- Its death shatters the exit crystal and turns the crystal by the steps into the ancient chest.

## Rewards

`Rewards.ChambersOfXeric.js` on `Raid.onComplete`:
- Completion message, with " (new personal best)" or " Personal best: <time>" (the CM runs), Normal / Challenge Mode counts (attributes), personal bests by mode and team-size name ("cm:3 players"; older "cm:3" keys move over), and `boss:personal-best` for clan broadcasts as "Chambers of Xeric (Team Size: 3 players)".
- The chest's light (5456): 2 for a unique's finder, 1 for common loot (the CM runs); turquoise (3) for the metamorphic dust and green
  (4) for the twisted ancestral colour kit (Wiki, Ancient chest; the cache's beams on object 28848). Several alternate, two ticks
  each: the 1,200 ms of the Wiki's animation, none found on rsprox.net or rsprox.com.
- Challenge Mode within the Wiki's target time: +5,000 points each, the kit (1/75) and dust (1/400) rolls.
- Uniques by the Wiki: 1% per 8,676 points, 570,000 a roll, the 2026 weights, the receiver by personal points (left raiders' uniques discarded), olmlet 1/53. Otherwise two different commons scaled by points (a third of herbs as seeds), the ancient tablet, elite clue 1/12; the dark journal (offered by the client) if not owned.
- The ancient chest opens interface 539 (Take, Take-all, Bank-all, Discard-all); unclaimed loot goes to the private storage on leaving. What that has no room for, and all of an Ultimate Ironman's, is placed at the raider's feet three ticks on, after a logout once they log in again; an Ultimate Ironman's uniques are deleted by a logout with the loot in the chest (Wiki: Ultimate Ironman Mode, oldid 15266339). Until then it is saved on them as `cox:unclaimed-loot`. Bank-all puts noted loot in the bank as the item itself, as an ordinary deposit does. `raids_client_needsrewardbook` (varbit 5457) is set as the chest opens and cleared as the rewards close, not when the loot is claimed (rsprox 3389: it stays set after a claim).
- Opening the chest logs its loot once (`loggedAmount`; the Olmlet is left to the pet path). The collection log's one Chambers of Xeric category (struct 507) shows Normal and Challenge Mode completions separately (cache script 2735: varps 2941 and 2048).
- Captain Rimor's Claim-cape gives the cape for the Challenge Mode count.

## The Challenge Timeboard

`Timeboard.ChambersOfXeric.js`:
- The board is the "Score board" (32544, Read, "See challenge mode scores here.") on Mount Quidamortem by the entrance, at (1224, 3565) and (1243, 3563) (Wiki; the cache places the same loc there).
- It keeps this world's five fastest Challenge Mode times with the team leader, and the best time for each of the Wiki's team sizes (Solo, 2-10, 11-15, 16-23, 24+). Records are saved in `data/saves/cox-timeboard.json`.
- A team whose time makes the five is told "Your team has made it onto this world's Challenge Timeboard!" (rsprox 3389, word for word), after the target-time message and before the completion one.
- The cache has no interface for the board and no recording reads it, so the Read text is a guessed layout: a message box listing the five times and the best of each team size.

## Developer commands

| Command | What it does |
| --- | --- |
| `::cox` | To Mount Quidamortem. |
| `::coxlayout` | The raid's layout and the room you're in. |
| `::coxpoints <amount>` | Points for you in your raid. |
| `::coxnext` | To the next floor's start (or the Olm's chamber). |
| `::coxclear` | Completes the room you're in: a puzzle's own ending (the Ice Demon just thaws), or its monsters go and its exit opens; in the Olm's chamber it kills the Olm, so a scripted run can reach the chest. The raid earns no Combat Achievements after it (nor after `::coxnext`). |

The raid is also in `::teleports` under Minigames.

## Ice Demon, from rsprox captures

Five recordings (820, 843, 3282, 3285, 3389; revisions 234-235, all on event worlds) cover seven Ice Demon rooms, six of them solo and one a duo.

- **Lighting** is retried every tick (anim 3687, area sound 2066). The tick after a success the brazier is lit and all the kindling held goes in, with no message. Without a tinderbox or kindling: "You need a tinderbox and some suitable kindling to light the brazier." in a message box. Points come as 12 a kindling plus 32 + 24 a kindling (the Wiki's 32 + 36); Challenge Mode pays 48 a kindling and 48 a lighting, up to 6,480.
- **The storm** is headbar 7 over the frozen demon (100 to 0, every tick). Party size and Firemaking level (54, 75, 99) don't change it: four raids that fed two braziers 28 kindling each follow the same curve to within a point. Fitted from them: each lit brazier thaws 0.15% + 0.02% per kindling in it a tick and burns a kindling every 8 ticks; an icefiend's successful steal takes a kindling; with nothing lit the storm regrows 0.17% a tick. The fit is within about a point of the captured bar throughout.
- **Thawed**: the braziers go out with smoke puffs (gfx 188) and sound 1930; a tick later the icefiends die (anim 1580, sound 532) and the demon walks out; it turns hostile 8 ticks after the thaw.
- **Fighting**: it stands still and every 3 ticks attacks a random raider in the room (anim 69), with the style that raider prays against, or either. Boulder: projectile 1324, 2 ticks to land within 3 tiles and 3 beyond, gfx 1325 and sound 1021 on landing. Ice Burst: projectile 366, 2 ticks, gfx 363 rippling over the 3x3, sound 170; "You have been frozen!" 2 ticks after a hit, renewable by the next burst, lasting 9 ticks. A hit freezes only if the target is still on the 3x3 when it lands.
- **Dying**: anim 67; it goes 5 ticks later and takes the storm with it.

## Tekton, from rsprox captures

Recordings 820 (four raiders in his room, six anvil visits) and 3389 (solo) show the whole fight.

- Woken, he rises (7474) and walks 2 ticks later as the fire shuts the way in. In reach, the fighting form, his stance and the walk-blocker come on one tick, and he swings 3 ticks later (2 enraged), then every 3. Stab and crush land the tick after the swing, slash two ticks after.
- A swing hits the side he was already facing, not the way he turns as he starts it, so a raider who keeps moving round him is never hit. A slash also sweeps the side to its right; stab and crush do not, and no corner is ever hit. Stab and crush show their splat the tick after the swing and read where the raider stood as the swing's tick ended; slash shows it two ticks after and reads the tick between. Measured from where he stood as the swing began. All 128 swings of the solo recording and of 820's group fight agree. A raider on a corner does not stop him swinging, nor turn him: he keeps the way he faced (6 of 6 in three solo recordings). Against the Wiki ("attacking both the area in front of him and to his right simultaneously", Tekton, oldid 15395603), which would have every style reach the right: in 820 (revision 234, a Grid Master world) with the raider on his right, the crush at t2801 and the stabs at t2813 and t2816 did nothing, and the slashes at t2804 and t2819 hit for 9 and 18. The solo captures, on normal worlds (revision 243), show the same with the raider on his right: nothing from the second capture's crush at t107 and stab at t110 or the third's crushes at t238, t244 and t247, and 30 from the second's slash at t104, 25, 13 and 7 from the third's at t250, t256 and t374.
- Walking, he steps one tile a tick from his south-west tile straight at the raider's, diagonal first, reading both as the last tick left them, and plants on the tick the step brings him beside them. With someone under him ours takes a route instead (not recorded). Ours too: he goes only for raiders on his side of the fire, and with none left there returns to his anvil.
- One solo recording (its first visit to the room) replayed against the server, the raider's tiles as recorded and the chance outcomes forced (swing styles, repair lengths, the room's pulse phase): his tile, form, animation, facing, every spark volley and all nine hitsplats matched on each of 187 ticks. Damage rolls were not compared. 820's group fight can only be checked for the recorder, the one raider whose tile is known throughout: all 96 swings hit or miss them as on the server.
- Each swing rolls against the raider's defence bonus for its own style (Wiki, [Tekton](https://oldschool.runescape.wiki/w/Tekton): stab, slash and crush), not the best of the three. Which animation is which style is inferred from the animations' names (`tekton_attack_stab` 7482/7493, `tekton_slash` 7483/7494, `tekton_hammer_crush` 7484/7492); no recording measures it.
- He leaves on his 9th swing the first time and his 16th after each repair; back from the anvil he is enraged until his 6th swing. Leaving while still enraged, he walks enraged and steps the next tick. Once he left after only 2 swings with the raider in reach: unexplained, not done.
- At the anvil (12-21 ticks) sparks come on the room's 4-tick pulse, each spot in turn, aimed at the raider's own tile and burning the tiles round it 3 ticks later: two at a raider alone (30 of 30), one each in a group of four (820: 29 of 29 volleys of four, one on the recorder's tile). Two or three raiders are assumed to get one each. He heals every 3 ticks (85 at 8,400 hitpoints), not on the last tick.
- He wakes on a 4-tick pulse, with a raider within 4 tiles. The first step away comes 2 ticks after his last swing (1 while enraged), then a tile a tick to the anvil: hits do not stop him or turn him round, and he walks over raiders in his way.
- The block under him (30023) comes on the tick he plants himself, with a raider at his edge too (820 t2790). Ours: while a raider stands further in, it waits until they are out, or it would shut them in.
- Every room's exit crystal shatters with loc anim 7506 and area sounds 1021 and 3821, and is gone 4 ticks later.
- Defence specials on him follow the Wiki's rules: the first dragon warhammer or elder maul special always lands, and failed ones still drain ([defence-drain-specials.md](defence-drain-specials.md)).

## Muttadiles, from rsprox captures

All five recordings have the room (four solo, one duo).

- The tendrils, meat tree and both muttadiles are there from the start; passing the tendrils is a two-tile walk with sound 3728.
- Submerged, the large one fires projectile 393 every 6 ticks. The small one spits (7421, projectile 1291, sound 385) about every 4 ticks and bites up close.
- The room wakes as a raider passes the tendrils (the first spit 2 ticks later, rsprox 843 and 3389); standing beside them does not.
- What they fire lands floor(flight / 30) ticks on (36 of 37 in a later solo capture), a bite on the tick of its animation and a slam a tick on.
- Until a raider passes the tendrils the small one wanders like any idle NPC (79 steps in 170 ticks before its first attack), up to 9 tiles from its start. Ours picks within 10, an estimate.
- Both walk, in turns of 4 ticks from their last attack (eight solo fights). On the third tick they let go of the raider for a tick and may step towards a spot picked at random: a new one on 22 of 227 such ticks that began standing, as often beside the raider as away (ours 1 in 8, as an idle NPC, less blocked spots). They keep to it a tile a turn: 58 of 66 steps are within an eighth turn of the one before. It may take them over the raider.
- A hit landing on the tick they let go takes them at once: still on the raider in 27 of 31 such solo turns, against 50 of 257 with no hit (why on those is not known). They then struck 5 ticks after the last attack in 9 turns and 4 in 6 (ours even odds). At other times hits do not turn them (820: once in 51 in the first two ticks).
- On the fourth tick they pick a raider and what to do. With four raiders (820, one fight) 16 of 52 attacks were at the same raider as the one before, near the 13 of a random pick, which is what ours does, among those within 10 tiles (ours). Out of reach they walked in to bite on 38 of 131 turns (ours 1 in 4) and shot on the rest, from 10 tiles and more. Beside the raider they shot on 22 of 132 (ours 1 in 6).
- A walk in has the next two ticks. Not beside the raider by then, they take one more step that way as they let go, and choose again on the eighth tick.
- The small one dies and goes 3 ticks later; on the raid's next 4-tick pulse, 0 to 3 ticks on (8 of 8 recordings), the large one crawls out a tile a tick for 5 ticks, turns (it can be attacked from then on), and attacks 2 ticks later with spits, magic (7422, projectile 393), bites and slams (7424, sound 163).
- The large one's stomp landed 13 of 14 times through Protect from Melee, for up to 35, while the same prayer stopped all 8 bites (the first solo capture of live play, revision 243, t4475-4712). Against the Wiki ("the large muttadile's stomp has 100% prayer penetration", Muttadile, oldid 15445608): the recording supports prayer taking something off it. Here the stomp never misses and the prayer halves it (the half is an estimate).
- Below half health they eat from the tree: 3 bites on consecutive ticks, 15% of their hitpoints each (35 at 236, 37 at 250), at most three meals. Heals show as hitsplat 6.
- Chopping the tree rolls every 5 ticks: "You swing your axe...", then "You hack away some of the meat." with a hitsplat on the tree.

## Vanguards, from rsprox captures

Recordings 843, 3285, 3389, 930011 and 930012, and one later solo recording, the last also replayed against the server tick by tick.

- Woken, they stir (7428) and take their roles 5 ticks later. Each attacks every 4 ticks: melee 7441, its three hits landing with the swing, ranged 7446 with three different projectiles (1332-1334) landing as gfx 305, magic 7436 with three projectiles 1331 landing as gfx 659. A shot lands on the tick its flight ends in (end / 30, rounded down), and the target's impact graphic and sound go out with the cast, delayed by the flight.
- Balance is checked every 2 ticks and a shuffle follows at once. Swirls (57 on the healthiest, 56 on the lowest) show from about half the limit. They fall into their shells on one tick and stand up in their new roles; their first attack comes 5 ticks after that. On a timer they wait 3 ticks, step a tile and then run, up 9-10 ticks after falling; out of balance they walk at once, heal to full 4 ticks in (7431) and are up 11-13 ticks after. A melee one lured far off makes them all wait. A fight before a timed shuffle lasted 15 to 35 ticks, 3 over a multiple of 4. Clicking a shell attacks nothing; a hit already on its way lands in full (up to 6 ticks later) and does not stop the shell's walk.
- The ranged and magic ones fight from their spots, the melee one walks to its target, which it swings at from beside it. It fights nobody more than 10 tiles from the tile it first stood on (three solo recordings: no attack in 204 such ticks, all 34 attacks within it); hit from out there, it lets go and steps a tile away, which is an estimate, as it stood still at some hits and once walked on. How near a raider has to come is an estimate from the solo recording: 6 tiles for the ranged and magic ones, 4 for the melee one; in the solo recordings a ranged or magic one nobody had attacked opened from 6 tiles or less, measured to where the raider stood the tick before (once from 7), and stood idle with them 7 to 10 tiles off. Once after a raider, the magic and ranged ones keep to them and attack from up to 10 tiles (magic at 10 with the raider standing; 11 and 12 with them running). They heal 1 of 180 hitpoints every 33 ticks, an estimate: that fits 551 of the 583 health bars of two solo captures, and has each of the five that died within a hitpoint of 0 as it did. Larger parties take the same share (also an estimate). The Wiki's max hits are 18 (melee) and 22, 27 and 33 in Challenge Mode, before scaling.
- The solo replay, with roles, swap directions, shuffle and stand-up ticks and splash tiles forced to the recorded ones (so none of those is tested by it), still differs: which tick some of them first attack or walk (in one fight the melee one stood beside the raider for 20 ticks without swinging), the swirls' 2-tick beat (its phase changes from fight to fight), and what follows from these.

## Vasa Nistirio, from rsprox captures

Recording 820 has a whole fight (five specials), 3282 the end of one, and a solo recording (one special, two crystals broken, the death) was replayed tick by tick against the server.

- Woken: 7408, the fire 4 ticks later, then 7409 and his first special. A special runs from 7409: the teleport 3 ticks later (those beside him stunned, gfx 245), prayers blocked for 13 ticks ("Vasa Nistirio has blocked your use of prayers." and sound 2673 only on trying one), the explosion (7410, eight falling projectiles) at 8 and the blast landing at 12; he lights the next crystal on the first pulse from 12: 15 ticks after 7409 for the first special, as he wakes on the pulse too (7 of 7).
- Outside a special and a crystal, walking or standing at the centre, he throws a boulder at each raider every 3 ticks (landing 2 ticks later), on one clock from a tick after the blast, and sound 3834 plays twice a tick. Neither hits nor raiders in his way hold him up.
- The special leaves alone a raider still outside the fire (one sighting: the first solo capture, revision 243, t3757). The raider stood on the tile touching the fire's far side at the teleport, having stepped there from two tiles further out the tick before, and was neither moved nor stunned. Against the Wiki ("including those outside if they are standing next to the magical fire", Vasa Nistirio, oldid 15420277); one sample, so a second could overturn it.
- He walks to a tile beside the crystal, on the side of the next corner clockwise: 7 of 9 recorded walks end on that tile, 2 a tile short of it, where the walls are in ours too.
- He starts to siphon 2 ticks after his last step. A broken crystal is gone the tick after its last hit, and 7414 comes the tick after that. That restarts his pulse: he lights the next one 19 ticks after 7414 (9 of 9), and what follows his death keeps the new beat.
- The special moves raiders only to tiles one can walk to from the middle: the room's second version (1) has an open tile shut in by walls. The blast has no cap (3285 t15770: 113 before a Defence cut, at 118 hitpoints), and Vengeance and a ring of recoil answer it (Wiki).
- The boulders' base isn't known. Ours, 21, is the lowest that gives the 40 seen at 820 t2241.
- At a crystal: 7412 and the healing form on one tick, sound 2885 every 2 ticks, 66-67 ticks, then 7414 (when the timer ends), the crystal going on his next pulse, 0 to 3 ticks later (5 of 5). His hitsplat of 1% every 2 ticks shows the siphon; the healing is one lump at the end, and nothing if the crystal falls.
- Dying: 7415; he goes 3 ticks later. On his next pulse, 0 to 3 ticks on, his crystal goes, the exit crystals shatter and the fire goes (seven recordings).
- Still different in the solo replay (which crystal he picks was forced): his way to a crystal runs a tile to one side of ours for part of the walk; he takes "is the raider under me" after his step, ours before it; and 19 damage on the raider as they came back through the fire on the blast's tick is not explained.

## Vespula, from rsprox captures

Recordings 820 (a whole fight at the portal), 843, 3389 and a solo run replayed tick by tick: its raider's tiles, swings and portal hits played against the server, with the order of the stings forced. Her tiles, forms, the grubs' changes and bars, and the ticks the raider was hit on all match over 195 ticks.

**Unverified on live:** the recordings show the tendril objects but no crossing interaction. The server crosses perpendicular to the barrier in the current rotation and checks the landing tiles against instance collision. It prefers the clicked lane and falls back to the other lane. If neither is clear, it leaves the player in place without dealing crossing damage. This guard prevents forced movement into blocked terrain. We have not observed both lanes blocked in a generated room.

- She stings the grubs from a post 3 tiles to the grub's side of her own tile: 7454, the next grub 2 ticks after a sting, stung the tick after she arrives, and home 5 ticks after the last. Sound 570 and the infected grub come the tick after the swing. All of this is from the solo run, where she stung all four before the raider came in.
- A grub has 125 hitpoints (Wiki) and 69 left when stung. Alone it loses 1 every 5 ticks (the solo run); with a group, 1 a tick (820). It does not regenerate. Its bar is 1 + floor(29 x hitpoints / 125) in both (145 of 145 solo, 70 of 70 in 820). At 0 a soldier hatches (7460, gfx 1365), and the grub is healthy again 37 ticks later; soldiers heal every 5 ticks (gfx 1367, sound 808).
- Swinging at the portal enrages her; the tendrils close on the raid's next 4-tick pulse after the first swing (6 of 6 recordings). Enraged she turns to a random tile about her every tick, stings a raider in reach every 3 ticks (sound 819) and stomps those under her from the tick after she turns. Every 21 ticks she flies for a tick, and only then stops if the portal is no longer under attack. Swings count for that, landed or not: ones up to 5 ticks old enraged her again (17 of 17, three solo recordings), ones of 9 and 13 did not. The limit here, 8 ticks, is an estimate between them.
- Under attack, the portal fires projectile 1366 every 2 ticks (820, 843, 3389), draining 3 prayer (or 3 hitpoints) from raiders within 8 tiles of its edge as the crow flies. It starts on the pulse the tendrils close on, and shoots only a raider it has seen in reach two ticks running: none of 57 single-tick visits drew a shot in three solo recordings. Replayed, the server shoots twice more than live there, both at a raider in reach for two ticks.
- Her ranged's poison starts at severity 96 (the `poison` varp): hits of 20, 19, 19, 19, 19 and 18, 30 ticks apart. One sample.
- Left out: in the air she also shoots (7455, projectile 1364) a raider who has not attacked her: once in one solo recording, four times in another. What sets it off is not known.
- The portal falling: everything dies on that tick (7459) and is gone 2 ticks later; the pillars close at 4. On the raid's next pulse, 0 to 3 ticks after the portal goes (6 of 6), come "As the link to the Abyss disintegrates, the abyssal creatures perish.", the boils bursting, the tendrils going and her book.

## Guardians, from rsprox captures

Recordings 820, 3282, 3389, 930011 and 930012.

- The gap is two tiles deep. Invisible blockers (26209) stand past its far row, on the way on, until both guardians are down.
- Each looks round every 4 or 5 ticks, on a clock of its own that runs whether or not anyone is there, and strikes a raider it finds beside it, unprovoked or not. Counted by their sounds, a guardian struck again 4 ticks after its last attack 115 times and 5 ticks after 121 times; with a raider always beside it, never later. Nothing recorded tells a 4 from a 5, and two guardians drift apart as independent even chances would. In the four fights whose raiders can all be seen (3282, 3389 and two later solo captures) no visit contradicts it: 52 attacks where the clock expects 45, within chance. A third solo capture tested it: a raider stepped beside a guardian for a single tick 83 times, about every 7 ticks, and was struck 18 times, where the clock expects 18. None of the 17 steps taken 7 ticks after a strike drew another, as 4s and 5s can't add up to 7. The Wiki says every 4.
- Counting by animation misses attacks: the block (430) replaces a stomp's 4278 when both fall on a tick (62 times), never a swing's 1203. The server settles it by the same cache priorities.
- Someone on the far row is dealt with at the next look, not on arriving: after 4 ticks (3282 t6453-6457), 2 (820 t4233-4235) and 5 (820 t1685-1690). Every living guardian strikes the row on that tick (both did, 2 of 2), and each starts its 4 or 5 ticks again. Each sweeps or stomps: a sweep (440, sound 2524 on the far row beside it) throws the raider a tile back to the near row (anim 1258), with a hit and 40 points from each that swept; a stomp drops its rock on the far row beside it, sounds there (3188, range 4) and throws nobody (820 t4235: one of each, one hit). Ours: the far row comes before anyone beside them.
- Melee 1203 (sound 2533) strikes everyone beside the guardian, each by their own prayer (820: 39 of the 41 swings one guardian made with two or more raiders beside it; Strategies: "a cleaving melee attack"); stomp 4278 (sound 3188) with a falling rock (projectile 645, gfx 305) landing the next tick (sound 360), about 1 attack in 2 (132 of 288 by sound). They never leave their place. They attack only a raider on a tile along their sides (no diagonal), as they stood the tick before, stomps included, so stepping back after a hit gets at most one attack, on the tile just left; the rock goes through Protect from Melee.
- They face a fixed direction, toward the way in (820, 3282), and offer no options from the crumble until their remains appear.
- Crumbling: 836 and sound 977, then the same NPC turns to its remains 2 ticks later, with "The Stone Guardian slain by X dropped seeds for all." and the seeds on the far row beside it; with both down the gap opens 3 ticks after.

## Skeletal Mystics, from rsprox captures

Recordings 3282, 3285 and 3389.

- They cast with 5528: fire (gfx 1322, projectile 130, sounds 155 / 156, impact gfx 131 or splash 85) or Vulnerability (gfx 1321, projectile 109, sounds 127 / 3012, impact gfx 110). Dying 5491, gone 5 ticks later.
- The portals appear when the last one dies (49996 start, 49997 middle with "Choose location", 49998 end). Travelling shows the portal overlay (634) and moves the player 2 ticks later. Live then leaves the points overlay closed until the next floor; we put it back.

## Lizardman Shamans, from rsprox captures

Recordings 3282 and 3389.

- The tendrils and the exit's blocking spawns are there from the start.
- Ranged 7193 with projectile 1291 (61 to 61 + 5 a tile, sound 385); the acid is projectile 1293, to 30 x floor((tiles + 3) / 2) (9 of 10 throws of a later solo capture), landing as gfx 1294 with sound 1070. Both land floor(end / 30) ticks on.
- A jump lands 6 ticks after it starts, on where the raider stood; the shaman attacks again 3 ticks after landing (7 of 8, the later solo capture).
- A jump that lands on a raider shakes their camera a tick later (3276 t6310, the Molch shamans), and a camera reset ends it 2 ticks after that: 227/910535 t1239-1241, 227/910565 t925-927 and 227/910613 t891-893 (the Chambers, Leagues V worlds) and 231/911269 t14944-14946 (Molch), read in the maintainers' review of #11349. The shamans' other, weaker shake, as some of their spawns appear, lasts 3 (3276 t6753-6756, t6779-6782).
- A shaman in the air cannot be attacked, and they only attack raiders past the tendrils (ours: not measured).
- Spawns (one later solo recording, 5 summons; the Molch shamans of 3276 keep the same ticks): the shaman plays 7157 in place of an attack; three spawns (6768) rise (7160, sound 3033) 2 ticks later by the raider, raise their hands (7159, sound 665) 5, 7 and 9 ticks after that and burst 3 ticks after their hands. They stand while they rise, about 3 ticks, then follow the raider. Ours: one attack in 4 (9 summons on 32 such turns in a later capture), a shaman's summons at least 16 ticks apart.
- Dying 7196, gone 3 ticks later. After the last: the blockers raise their hands (7159, sound 665) at 5 ticks, the tendrils go at 6, the blockers burst (gfx 1295, sound 1021) at 8.

## Tightrope, from rsprox captures

All five recordings.

- Crossing: the walk starts 2 ticks after arriving, a tile a tick, with sound 2495 (2 loops) each tick and the XP the tick after landing; there are no messages. Attacks loosed during it land the tick after arriving. Dispelling the barrier gives 2,000 points.
- Mages cast 1162 (gfx 129, sound 155, projectile 130, impact gfx 131 / 85 and sound 156); rangers shoot 426 (gfx 24, sound 2693, projectile 15) landing the next tick. They shout one a tick once fighting.
- Through protection prayers a third of the ranger's damage passes and half of the mage's. The mage's half is an estimate from one recording (820 hit up to 18 of a scaled 42 through Protect from Magic).

## Crab puzzle, from rsprox captures

Recording 3389 (solo).

- The orb fizzles at the end of its path (gfx 119, sound 219) and the next comes as it goes a tick later; meeting a coloured crab it takes its colour (sound 3274), and a white crab turns it, coloured or not (one later solo recording, three turns). At the wrong crystal it bursts as a bolt, on a player as a wave.
- Lighting a crystal turns it white (29762, sound 1476), gives 400 points, and the dark crystal brightens a step 1-3 ticks later; with all four each crab hides (1314, sound 719) 1-5 ticks after that step's sound and is gone 2 ticks later, and the dark crystal shatters 5 ticks after the last light (gfx 1326). The hides are from 3389 and a later solo recording (4 crabs each).
- Every hitsplat on a crab is a 0 and pays no damage XP (3389, 236/911325, 239/930011, 239/930012). They take no damage from anything (`NPC.setTakesNoDamage`), recoil, Vengeance and League reflects included; those rebounds on a crab are not recorded.
- A thrall's attack colours a crab like a player's: zombified red, skeletal green, ghostly blue (Wiki, 16 September 2026; no recording has it).
- Struck crabs keep their colour about 12 ticks; smashing: player 1755 `human_hammer_hit` (3389 tick 3258, revision 235, a Grid Master world: a hammer in the pack and a powered staff in hand), crab gfx 245, sounds 556 and 2727; crabs bite with 2368.
- What smashes a crab (Wiki): a hammer or Imcando hammer, worn or in the pack, or "any blunt weapon with crush bonuses" in hand. Here that is a weapon of the Wiki's Blunt category with a crush attack bonus above 0, and also whatever the page names (hammers, mauls, the abyssal bludgeon, frying pan, meat tenderiser), as the cursed goblin hammer has no such bonus. An Imcando hammer swings with the cache's `human_hammer_hit_imcando_hammer` 8915, unless another blunt weapon is in hand, which swings with 1755; neither is recorded.

## Thieving, from rsprox captures

Recording 3389.

- Opening a chest holds the raider, clicks dropped, until it gives: it is tried the tick after the animation starts and every 2 ticks after, a failed try playing sound 2402 (three solo runs, 58 openings, 18 first tries failed). In 3389, a Challenge Mode run on a special world, all 28 openings gave at once, 2 of them with no space for the grubs; not explained. On success it gives its grubs (sound 52, "Some cavern grubs have hatched; you take them."); it locks again about 12 ticks later. A full stack gets a message box. Depositing (sound 3637) has no message; the trough fills the tick after.
- The scavenger's hunger is headbar 7; it eats a trough/8 every 3 ticks, at least 1. Fed, it walks aside, yawns ("Yawwwwwn!") 7 ticks later, sleeps at 14 and snores (gfx 277, sound 869) every 8 ticks from 21. A later solo recording is sent the sound from anywhere in the raid. The creature keeper's body answers the next tick with anim 827 and the journal's item box, "You find another copy of his journal." or "You already have his journal." (an earlier solo recording; what a first-ever search says is not recorded).

## The bosses' books, from rsprox captures

- Tekton, Vasa, the large Muttadile, the Vanguards and Vespula each leave a book as an object with a Take option, not an item on the floor (34 of 34 placings in 820, 843, 3282, 3285, 3389 and three solo captures): Tekton's journal (30022), Nistirio's manifesto (30020), the Houndmaster's diary (30031), the Vanguard judgement (30026), the Transdimensional notes (30025).
- Tekton's, Vasa's and the Muttadile's appear on the tick he goes, on the middle of his last tile (1,1 in from Tekton's south-west tile, 2,2 from the others'), turned any way. The Vanguards' appears as their exit crystal goes, on its north-east tile; Vespula's with her potions. These two are never turned.
- Taken, a book comes the tick after the raider turns to it: anim 827 with sound 2582, the item and its box, "You take the notes." or "You take the diary." (two solo takes). The object stays.
- Against the Wiki, which lists each as an "Always" drop, "no longer dropped after reading the book": they still appear for a raider who has read them (two solo captures after the one that reads five).
- The books leave the raid with their reader: the diary stayed in the inventory on the way out, where a raid item was taken.
- Ours: what the other three say when taken, a raider carrying a copy being refused, and the message without room. Live also marks each book read (varbits 16184, 16187 to 16192); not sent here.

## Scavengers, from rsprox captures

- Scavenger beasts bite with 255 and die with 258; one is gone 2 ticks after dying and another comes within 3 tiles of it 2 ticks later (recording 3389), so the rooms never empty. One solo, two otherwise (3389, 820).
- A roll of any of stinkhorn, endarkened juice or cicely drops all three (Wiki; 3389, two kills).

## The Great Olm, from rsprox captures

All five public recordings (820 a long multi-player fight, 3389 a quick solo one) and a later solo raid.

- It rises 7 ticks after the barrier is passed, with "The Great Olm rises with the power of <col=00ff00>acid</col>." (flame ff0000, crystal ff00ff) at once, the rising locs and the parts' dormant NPCs (7551/7552/7550) with them, the rising animations a tick later, the risen ids (7554/7555/7553) at 6 and attacking at 7 (at 10 on later rises). All three powers are used before any repeats.
- Head projectiles leave 32 cycles in from height 340-360: magic 1339 (sound 3749), ranged 1340 (1784), what they do landing flight/30 ticks on, rounded down, spheres 1341/1343/1345 landing at 180 cycles (1784), acid 1354 (the drip flies flat), the burn 1349 (585, 46 + 10 cycles a tile), fire walls 1347 (3750), bombs 1357 (sound 3120 five times over as each lands; exploding 10 ticks after the throw, as in 3285, or 11 in 10 of 820's 18 and in 3282, gfx 40, sound 1021). Targeted falling crystals come every 2 ticks from the tick after the cry, the mark from the cry (projectile 1352, gfx 1353, sound 3821, "The falling crystal shatters into you.").
- A claw falls (7352 / 7370) the tick after the killing hit, its cave 2 ticks later and its NPC gone at 3; with the right claw down the left grips (7363). The last claw down: the head falls 4 ticks later, its cave at 6, and it rises across the chamber at 38.
- Fire walls: 1348s are thrown at once, the blocking loc 26209 comes a tick on and the NPCs at 3 (3285 and 3389; in 820 mostly, and in 3282, at 2 and 4), and those still between them at the end are told "You are scorched by the imbued flames." Douse is the fire NPC's real op1 (all 8 captured douses), reach 10: it plays the raider's castable water or ice spell without using runes, with that spell's cast sound for the raider and its impact sound at the flame beside 1876 (3282, 3285, 3389; Water Surge has Water Wave's 213 and 214 here, not its combat 4030 and 4029, 239/930012 tick 3131, a normal world; Humidify adds only its cast sound 3614 beside 1876, 820), and the loc goes a tick later. With nothing to douse with: game message "The magical fire doesn't seem likely to be affected by anything you're carrying." (11 times in 5 recordings, as 227/910501 tick 4552), once a tick however many clicks. More clicks on a doused flame, whose NPC stays 2 ticks, do nothing (227/910534 ticks 5777-5778). Using a watering can or water gourd on it, or casting on it, work too (Wiki).
- Deep burn: every 8 ticks from landing, draining all five combat stats. A claw's fall: at 3 ticks it becomes marker 7556 with headbar 8, back at 33 if not paired. The clench: 7360 at once, 7361 at 3, 44 ticks.
- Crystals in a transition: every 2 ticks, one on a raider and one per third of the chamber (two with four or more), the raider's first between phases and the thirds first in the final stand.
- A sphere turns off the protection prayer alone, never an offensive one (13 spheres in 820, 843, 3282, 3285 and 3389).
- A Lightning bolt takes its first two tiles at once (843: 3 of 3; later solo captures 27 of 28). Others vary: 3285 3 of 6, 3389 1 of 2, 820 29 of 80, 3282 none of 4.
- A special's step lets the next phase attack come, also when the head turns away instead of casting it.
- Replayed tick by tick (a solo raid of the latest capture, and 820's three phases on for a group): not explained are the head's turn at 3 of 327 solo steps and 79 of 940 group ones (the older capture sends only the recorder's movement), the head and claw returning to rest after 2 or 3 ticks, and in 820 the order of the transition volleys.
- The live messages (sphere colours ff3045 / 229628 / 3366ff, swaps, pairing, the clench, Life Siphon, deep burn) are used word for word.

## Getting around the raid, from rsprox captures

All five recordings.

- Passages: the player faces it and is through 2 ticks after arriving. Before the start the leader gets "Use the controls on the <col=7f0000>side-panel</col><br>when you are ready to begin the raid." and the rest "You cannot proceed until <leader> has started the raid." (message boxes).
- Holes down: 2 ticks after arriving, the climb and fade; "<col=ff289d>Upper level complete! Duration: </col><col=ff0000>m:ss</col>" (Middle, Lower).
- The exit steps ask "You won't be able to re-enter." - "Leave." / "Stay.".
- The ancient chest sets raids_client_needsrewardbook (5457) and opens the rewards with slots 0-5 clickable. While it is set the client draws the dark journal in slot 5; the journal is never in the reward list, and clicking slot 5 gives it and clears the varbit (3285). Ours: it is set only without a journal, and Take all takes the journal too.

## Values not on the Wiki, to check against a capture

| Value | Where |
| --- | --- |
| Outside tile (1246, 3558) | Leaving |
| Room landing tiles (start 3278,5187 / 3298,5188 / 3330,5188; floor-end 3278,5168 / 3308,5173; floor-start 3280,5711 / 3312,5711 / 3344,5711) | `CoxMap.BOUND` |
| Olm chamber centre (3232, 5734); the entrance (3232, 5719) is from 3389 | `CoxMap.OLM_TILES` |
| Wall chunk (416, 647) and its random turn | `CoxMap` |
| The layout codes no recording confirms | `CoxLayout` |
| Damage points (a limit for each monster) | `CoxRaid` |
| Build delay (3 ticks), climb animations 827/828 | `CoxRaid`, `Raid.ChambersOfXeric` |
| Creation menu rows and icons, build delay (2 ticks) | `Storage.ChambersOfXeric` |
| Points per potion sip (overload 400, the others 112, less from the raid's later sips) | `Supplies.ChambersOfXeric` |
| Resource room tiles (fishing, snake, bats), snake timings and damage, catch and fishing chances | `Resources.ChambersOfXeric` |
| Patch growth (12 ticks a stage), keep chance, raking cycles; a fallen sapling's 15 ticks | `Resources.ChambersOfXeric` |
| Every room's tiles, animations, graphics, projectiles and sounds | each room unit |
| Ice Demon boulder base 30, prayer letting 2/3 through (a fit on few samples) | `IceDemon.ChambersOfXeric` |
| Boss attack bases where the Wiki says "varies" | the room units |
| The Olm's rising/transition timings, special timings and damage ranges not on the Wiki | `Olm.ChambersOfXeric` |
| Reward interface's Bank-all, Take-all and Discard-all components | `Rewards.ChambersOfXeric` |
| The Timeboard's Read layout (no cache interface, no capture) | `Timeboard.ChambersOfXeric` |
| The Timeboard's five-entry cut and its team-size brackets beyond the Wiki's | `Timeboard.ChambersOfXeric` |

**Derived, not from a source** (to check): Vespula grounded 33 ticks; tightrope barrier tile turn; the team-size names between Solo and 24+.

**Known differences:** the melee Vanguard swings at a raider under it (3389 t4031, t4035); ours, like any monster here, steps off first. None remain from the ones listed before this change: the Guardian's Challenge Mode max hit is the Wiki's 33 (the Vanguards' 27 and 33), the chest clears its reward-book varbit as it closes, the Olm's parts rise from their dormant forms, and Lightning's block has its own line.

**Not built:** the Timeboard's own cache-style interface; its records, message and Read exist, and Read shows a guessed message-box layout.

## Checking it

With the agent MCP on: make a party through the board (`resume_pausebutton` as `dialogue_continue` on 499:3 and 507:3), enter, start from 500:14, then walk each room's passages. `set_npc_hitpoints` shortens a fight and `::coxclear` finishes a puzzle (and, in the Olm's chamber, the Olm). Traps found driving it:

- The board's and party page's buttons come back as `dialogue_continue` (the pause-button packet), but the in-raid party tab's as `widget_action` (500:14, `buttonNum` 1).
- `::coxnext` three times reaches the Olm's chamber entrance from the first room; the barrier's "Pass" asks, then `dialogue_continue` and "Yes". The Olm rises 7 ticks after passing and the chest appears 6 ticks after it dies; the chest is 21 tiles from the barrier, so walk up to it.
- `::coxclear` in the chamber kills the Olm, whether or not it has risen.
- Everything the raid prints on completion (the Timeboard notice included) is a friendschatnotification, so read a second raider's messages too.

To rebuild a recording's layout, group its `NpcInfo` spawns by `x >> 5, z >> 5` and plane. The text decode doesn't print a rebuild's zones.
