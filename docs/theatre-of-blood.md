# Theatre of Blood

The raid beneath Ver Sinhaza, in Entry, Normal and Hard Mode, built from the OSRS Wiki, the cache and rsprox captures (https://rsprox.net/database). The captures set what the game shows (ids, animations, projectiles and their timing, sounds, messages, interfaces); the Wiki decides numbers, because every capture of a raid is on a Leagues or Grid Master world, which change damage, timers and loot. Each unit's header comment says where each of its values comes from. [What isn't verified](#what-isnt-verified) lists the rest.

It is one plugin, `server/plugins/minigames/TheatreOfBlood.plugin.js`, which delegates to one unit per area in `server/plugins/minigames/tob/`.

## Status

| Piece | State | How it was checked |
| --- | --- | --- |
| Parties, modes, the entrance, instancing, barriers and passages | Done | Played over the agent MCP |
| The six rooms in Normal Mode | Done | Solo route played from entry to leaving, fights shortened; see [Tested](#tested) |
| Entry and Hard Mode | Built | See [Tested](#tested) for how far each was played |
| Deaths, the jail, wipes, logouts, teleports, a second party | Done | Played as scenarios; absent members no longer hold a wipe open (unit test) |
| Unclaimed vault loot lost on a new raid or logout, the collection log, the Dawnbringer's drop and pickup, Verzik's hazards at her death | Done | Unit tests (see [Tested](#tested)) |
| Retrieval chest, stats, scoreboard, escape crystal, spectating | Built | Played as scenarios; the interfaces' looks not seen in a client |
| Combat Achievements | Built | The rooms report them; several seen firing in play, most only by unit test or not at all |
| Theatre's items | See [Items](#items) | Avernic defender and kits played; scythe and staff checked against the Wiki's text |

## Layout

| File | What it owns |
| --- | --- |
| `Shared.TheatreOfBlood.js` | Ids, tiles, the room table, the modes and helpers. |
| `Parties.TheatreOfBlood.js` | Parties: members, applicants, the declined, preferences, the mode. |
| `RaidState.TheatreOfBlood.js` | `Raid` and the `Room` base: instancing, rooms in order, barriers, the HUD, deaths and the jail, wipes, Entry's retries, leaving and logouts. |
| `Lobby.*` | The notice board's party list (364) and party information (50), the mode, the Mysterious Stranger's gate, the entrance. |
| `Raid.*` | Barrier, passage and orator objects; deaths and logging back in. |
| `Retrieval.*` | The retrieval chests (602). |
| `Supplies.*` | The supply chests (405), Entry's bandages. |
| `Maiden.*`, `Bloat.*`, `Nylocas.*`, `NylocasWaves.*`, `Sotetseg.*`, `Xarpus.*`, `Verzik.*` | One room each, in all three modes. |
| `Rewards.*` | Verzik's vault, the loot interface (23), the Rewards Chest. |
| `InfoBoard.*` | The strategy table (459). |
| `Stats.*` | Attempts, completions, deaths and best times per mode, the last wave's lines, the scoreboard (363). |
| `CombatAchievements.*` | The 50 tasks' modes, failure lines, and what the raid's end decides. |
| `EscapeCrystal.*` | The crystal in the raid. |
| `Spectate.*` | Abigaila and watching a raid. |
| `Books.*` | The bosses' books and the bookshelves. |
| `Entry.*` | The Blood Moon Rises' encounters. Its two nylocas rooms send the quest's own nylocas (15976-15981) by lane and tick as recorded once (rsprox 4288, from ticks 26654 and 27007). It used to be a solo Entry Mode; that path remains only for a save finished under it. |
| `Commands.*` | Developer commands. |

Other files: `plugins/items/AvernicDefender.plugin.js`; the kits' rows in `plugins/items/data/ornament-kits.json`; `combat-achievements:has-task` in `CombatAchievements.plugin.js`.

The rooms share hooks in `Raid.*`:
- `modifyHit` changes hits on the room's NPCs (caps, immunities, reflections).
- `holdsOn` keeps an NPC alive at 0 hitpoints, so the room can handle it (Verzik's phases, supports, the Maiden's death).
- Scripted NPCs (`__tobScripted`) attack only when their room makes them.
- The raid ticks once a turn, on the first mobile in its area, so a room's tick may come before or after a given NPC's combat. `onNpcProcessed(npc)` comes after both, for each NPC (the Nylocas bosses hold their attack timer there before a form change).

A room reports its tasks with `raid.failTask(task, reason)` and `raid.completeTask(task)`. A task outside the raid's mode is ignored.

## Modes

`Shared.MODES` holds what differs between rooms. A room picks a value with `Shared.byMode(raid, { entry, normal, hard })`.

| | Entry | Normal | Hard |
| --- | --- | --- | --- |
| Team hitpoints | a fifth per player (Wiki: "down to 20%"; fits 2 samples) | 75%, 87.5%, 100% for up to 3, 4, 5 (Wiki) | as Normal |
| A wipe | another attempt, three bandages each; the room starts again | the raid fails | the raid fails |
| Supply chests | ten bandages per chest (not carried over) | points | points, a band lower than Normal (Wiki: fewer; see [What isn't verified](#what-isnt-verified)) |
| Loot (Wiki) | no uniques or pet, 20% common, clue 1/25 | 1/9.1, hilt 8/19, clue 3/25, pet 1/650 | 1/7.7, hilt 7/18, +15% common (+30% inside the target), clue 3.5/25, pet 1/500; inside the target, dust 1/275, Sanguine kit 1/150, Holy kit 1/100 |
| Retrieval | free | 100,000 coins | 100,000 coins |

Hard Mode needs everyone to have a Normal completion (Wiki). The leader picks the mode from the party's screen: "Select a mode. Currently set to Normal Mode." (captured). Its target is 25, 27, 30, 35 and 70 minutes for five to one players (Wiki), on the overall time, stated as "Time to beat: <col=ff0000>35:00</col>" as the first fight starts (captured).

**Hard Mode's bosses and the captures disagree.** The Wiki's infoboxes give Maiden 3500, Bloat 2400, Vasilias 2500, Sotetseg 4000, Xarpus 6000, Verzik 2000/3500/3500, and those are used. Every Hard capture's damage totals fit about 1.5x that (Sotetseg 4502/5252/6002 at 3/4/5 players, Xarpus 6751/7877/9002, Verzik 3000/5250/5250 at five), while Normal raids on the same worlds match the Wiki exactly. They are all Leagues worlds, so the Wiki stands; to follow the captures, change `HITPOINTS` in `Nylocas.*`, `Sotetseg.*` and `Xarpus.*` and `PHASE_HITPOINTS` in `Verzik.*`.

## Instancing

Each raid has one `PrivateArea` over the theatre's map squares, x 3136–3391 and y 4224–4479 on planes 0–3, with rooms at their real coordinates. `world.json` marks the region multi-combat. `npc-spawn-sync.json` skips the region; each raid spawns its own bosses.

## Ver Sinhaza

| What | Where | Notes |
| --- | --- | --- |
| Notice board (32655, Read) | (3662, 3218) | Introduces the raid modes on first use, then opens the party list. |
| Theatre of Blood (32653, Enter) | (3678, 3216) | The entrance. |
| Chest (32656, Claim) | (3657, 3215), (3657, 3223) | Item retrieval. |
| Scoreboard (32987, Read) | (3676, 3223) | Statistics. |
| Rewards Chest (41437, Claim) | (3650, 3217) | Loot left behind. |

**First conversation:** someone who hasn't spoken to the Mysterious Stranger is called over at the notice board and the entrance: "Hey. Over here." (captured 234/03285 tick 23906). A completion also counts as having met him. Someone without A Taste of Hope hears the Wiki's initial lines; the quest's unit plays the rest.

**First Read after meeting the Stranger:** the board opens a message box (229) about forming or
joining a party and choosing a difficulty. Walking away before continuing leaves the introduction
available on the next Read. Continue asks "How experienced are you with raids?" in interface 219
with Entry Mode first and Normal Mode second. On either answer, varbit 6573
(`tobquest_used_notice_board`, bit 26 of `tobquest_main`) changes to 1 before the message box
confirming the default mode. Continue opens the list (364) and closes the box. The flag and mode
are saved, and later Reads go straight to the list.

The introductions are captured in [227/101](https://rsprox.net/download/101) ticks 25574–25608
(Entry, with the first box dismissed), [234/3285](https://rsprox.net/download/3285) ticks
23940–23950 (Normal), and [237/1162](https://rsprox.net/download/1162) ticks 12855–12866 (Normal).
227/101 ticks 25611–25674 show the first party staying in Entry through the entrance prompt.
227/553 ticks 11905–11906 and 237/1162 tick 15846 show later Reads opening the list directly.

**The party list (364).**
- Each opening sends all 45 rows through script 2340, in index order. Filled rows use
  `name|name|name|name|name|size|preferred size|preferred combat|mode|age` with no trailing bar.
  Age is ticks since creation. Names use U+00A0 in place of spaces, including in the leader
  highlight, the entrance refusal and the message sent to members when their leader enters.
- After the rows, the server enables `PAUSEBUTTON` on 364:3 children 0–2 and 364:17 children
  0–44. Refresh, My/Make party and Friends/Clan (varbit 12988) resume children of component 3
  (enum 1938). Script 5220 adds the row's View party option on the client. Script 1568 resumes
  component 17 with the row's original index. The server uses the last list sent to that viewer.
- Login without a party sends varp 1740 as -1 (231/409 tick 0). TSPS checks after resolving a saved raid return. A player outside after an ended raid or an Escape Crystal gets -1. Existing party members and players who rejoin a raid skip the reset. These return cases are unrecorded.
- TSPS sends varp 1740 (`tob_mycontroller`) as 0 for party members and -1 otherwise. Leaving
  the lobby or the party, and a disband, set it back to -1 right after the message. The
  normal-world disband recordings show it: 224/01429 tick 156, 224/01430 tick 22 and 224/01431
  tick 14. No normal-world recording shows leaving the lobby; 227/01779 tick 13028 (Leagues V)
  and 234/03299 tick 10627 (Grid Master) show the same order there, as corroboration only.
  The recordings contain positive values and -1. The meaning of the positive values is uncertain.

The newest party is sent first. A party in its raid has an empty row, so the rows after it
keep their indices until the raid ends and the list is opened again. The client hides empty
rows and sorts the visible ones through script 2341. The openings and clicks are visible in
[237/1163](https://rsprox.net/download/1163) ticks 31–172,
[227/1764](https://rsprox.net/download/1764) ticks 25754–25811 and 33583–33817,
[227/1852](https://rsprox.net/download/1852) ticks 399–437, and
[227/1779](https://rsprox.net/download/1779) ticks 6014–6029.

**A party's information (50).** The controls under component 0 each resume their own slot.

| Slot | Button |
| --- | --- |
| 0 | Back |
| 1 | Refresh |
| 2 | Unblock |
| 3 | Preferred size |
| 4 | Preferred combat level |
| 5 | Apply / Withdraw / Leave / Disband |
| 6 | Mode |
| 7–11 | Members (the leader removes them) |
| 12–21 | Accept applicants |
| 22–31 | Decline applicants |

Each opening runs script 5239 without arguments, then enables op 1 on the up and down arrows at components 63–72. The member script (2317) and footer (2323) both receive the viewer's rights. The footer also receives the mode (0 Normal, 1 Entry, 2 Hard). Member and applicant rows (2317 and 2321) are `name|combat|attack|strength|ranged|magic|defence|hitpoints|prayer|completions`. The rows and lobby HUD use U+00A0 in names with spaces. The HUD joins its five slots with `<br>`, with a dash for each empty slot.
[237/1162](https://rsprox.net/download/1162) ticks 12869–12875 and 15849–15861, [237/1163](https://rsprox.net/download/1163) ticks 61, 79 and 176

The leader can use the arrows to swap neighboring party members. A swap involving first place opens **Continue?** directly in this implementation. **Yes** swaps the members and makes the new first member leader. The one recorded hand-over, on a Leagues VI world, shows a message box before the confirmation. [Wiki change](https://oldschool.runescape.wiki/w/Theatre_of_Blood?oldid=15393349) · [237/1162](https://rsprox.net/download/1162) ticks 15849–15861

Leaving Ver Sinhaza (other than into the theatre) or logging out leaves the party or withdraws the application.

| Lobby event | Player feedback | Recordings |
| --- | --- | --- |
| An application is accepted | On a leader's Accept, the applicant gets "Your application to the party of \<leader's name\> has been accepted." as a game message. Party status 6440 changes from 0 to 1 on the following tick, as in recordings 553 and 582. Recordings 554 and 1162 show the same order within one tick. | [227/553](https://rsprox.net/download/553) ticks 11915–11916, [227/554](https://rsprox.net/download/554) tick 101, [227/582](https://rsprox.net/download/582) ticks 313–314, [237/1162](https://rsprox.net/download/1162) tick 12874 |
| The leader confirms a first-place swap | The former leader sees the reordered party details with member rights. Their lobby HUD follows on the next tick. The entrance requires the new leader to go first. | [237/1162](https://rsprox.net/download/1162) ticks 15859–15861; entrance refusal in [237/1163](https://rsprox.net/download/1163) ticks 93–105 |
| A member leaves the lobby | "You have left the lobby, so you have been removed from your party." appears as a game message with the departure. | [227/1779](https://rsprox.net/download/1779) tick 13028, [234/3299](https://rsprox.net/download/3299) tick 10627 |
| A player refreshes a party that has disbanded | "That party is no longer recruiting." opens as a message box (229) and the details (50) close. Continue opens the list. | [227/1833](https://rsprox.net/download/1833) ticks 3474–3482 |

The recordings are from Leagues or Grid Master. With TSPS Grouping, a player's own
auto-accepted application gets the message and the existing immediate party status update. Group members brought in
automatically when their leader creates a party keep the existing silent join.

**The entrance:**
1. Without a party: "You are not in a party..." with "Form or join a party", "Observe a specific party", "Observe recent party" and "Cancel" (captured).
2. Only the leader may go in first: "Your leader, X, must go first."
3. The first time, the death warning (captured), then "Accept the warning and proceed?".
4. Without a crystal: the captured prompt, in the crystal's current name.
5. The leader confirms "Is your party ready? Members: N. Mode: X." (captured).

A player who dies or is taken elsewhere between that and being let in stays outside, as on the way into the Chambers of Xeric, and the death is one like any other there. A logout then comes after they have been let in, and keeps their place. Only a raid they get into counts as an attempt, or ends their claim on the last one's loot. With nobody else inside, the raid ends.

**The residents** (`tob/Residents.TheatreOfBlood.js`) play their own transcript variants
(npc-dialogues.json, Wiki transcripts) instead of the page's first "standard" one:

| Who | Variant |
| --- | --- |
| Meiyerditch citizens (`tob_citizen_1`-`4`) | "Theatre of Blood"; after The Blood Moon Rises its after-quest Theatre lines; in a vyre disguise the apology for talking to a noble |
| Vyrelords and Vyreladies (`tob_noble_1`-`4`) | "not disguised", or "disguised, or completed The Blood Moon Rises" |
| Vampyre Juvenile at the gate | `tob_door_guard` outside, `tob_door_guard_inner` inside |

rsprox captures: the citizens' Theatre lines (local 1000270-1000318, rev 227), the inner guard's
"Can I go through here?" (409, 4266), both Vyrelord variants (409 and the local Leagues runs).
Before this the citizens said "That conversation isn't available right now." (Meiyerditch's
variant is an unavailable marker). Ours: "disguised" is a scented vyre noble piece in each of the
body, legs and feet slots (the Wiki names no pieces); the clothing line beats the after-quest one.

### Notice board estimates

- Later parties start in the last mode the player chose, including a successful change on the
  party screen. The captures show the first choice and party, with no second formation after
  a mode change.
- A pending applicant who leaves the lobby has their application quietly withdrawn. The
  departure messages in the captures are for members.
- Refreshing a party that has entered the Theatre uses the same message as a disbanded party.
  The recorded stale refresh was after the viewer lost party membership.

- A party occupies an empty row as soon as its raid starts. A party disbanded in the lobby
  leaves the list immediately. The transition into a raid is visible in 237/1163, and the
  captures leave the effect of a lobby disband on a non-trailing row uncertain.
- The raid releases its row when TSPS disposes it. In 237/1163 the blank is still present at
  tick 170 and gone at tick 172. The event that removed it in the recording is uncertain.
- A click on an empty row, or on a party that disbanded or entered a raid since the list was
  sent, reopens the list silently. The cache removes the option from an already empty row,
  and the captures provide no example of a click on a stale row.
- If there are more than 45 parties, the list sends the newest 45, with blank rows counting
  toward that limit. Parties created on the same tick are ordered by creation sequence, most
  recent first. The largest recorded opening uses seven rows, and the recorded filled rows
  within an opening have distinct ages.
- The application declined and applicant already joined messages use U+00A0 in names,
  matching the spacing of the recorded party messages. The captures provide no example of
  either message.

### Party screen estimates

- Arrows below first place swap the two adjacent members immediately and redraw the details and lobby HUD. The recording only shows a swap involving first place.
- The down arrow on row one asks for the same confirmation as the up arrow on row two. The recording shows the up arrow.
- Choosing **No** or dismissing the confirmation keeps the order and reopens the details. The recorded answer was **Yes**.
- 0 clears a preferred size or combat level, as the prompt says. The client answers 0 for a prompt that is closed as well (`meslayer_close`, script 299). The prompt ends unanswered when another screen opens, such as the quest list's settings or the chat channel's setup. An answer about the mode sets nothing after Back, Disband or another party's row, and the screen they went to is back (ours).
- A details screen its viewer has closed stays closed as the party changes, and so does one that has given way to a prompt or a question. The board's buttons, the arrows and a typed number count in Ver Sinhaza only. A click on a screen that a prompt or a question has closed meanwhile does nothing.
- Whoever would quit their party for one that has gone in or ended meanwhile, or that has no room for another applicant, stays in their own.
- Arrows from viewers other than the leader, arrows with no adjacent member, and arrows after raid entry leave the order as it was. The server redraws the details when the screen is available. The captured click was from the leader in the lobby.

## The raid

| Room | Arrival | Barrier into the fight | Way on |
| --- | --- | --- | --- |
| The Maiden of Sugadinti | (3220, 4460) | x 3185, from the east | Out by the same barrier, then the passage (3176/3177, 4422) |
| The Pestilent Bloat | (3322, 4448) | x 3304 from the east (x 3287 from the west) | Out by the west barrier, then the passage (3269, 4447/4448) |
| The Nylocas | (3295, 4283) | y 4255, from the north | Passage (3303, 4275/4276) |
| Sotetseg | (3279, 4293) | y 4307, from the south | Passage (3279/3280, 4293) |
| Xarpus | (3170, 4375, 1) | y 4379 from the south (y 4395 from the north) | Out by the north barrier, then the door (3169, 4400, 1); the Dawnbringer's skeleton is on the way (3171, 4397) |
| The Final Challenge | (3168, 4303) | talk to Verzik | Treasure room (3167, 4324) |
| Verzik Vitur's Vault | (3237, 4307) | — | Teleport crystal (3246, 4315) |

A barrier of a room the party has already left lets anyone through, and Verzik's treasure room door stays until the raid ends, so everyone still in the arena can follow the first through it.

**Completing a room:** "Wave 'Name' (Normal Mode) complete!<br>Duration: ... Total: ...", times as m:ss.cc, jingle 250, "You feel refreshed as your health is replenished." (all captured). The last wave's lines come from `Stats.*`: its line with "Theatre of Blood completion time" (the challenge time), "Theatre of Blood total completion time" (the overall time), each " (new personal best)" or ". Personal best: t", then "Your completed Theatre of Blood[: Entry Mode|: Hard Mode] count is: N." (captured). Inside Hard's target, "Your party beat the overall target time of m:ss!", worded as the Tombs' capture; no Theatre capture has one.

**Deaths:**
- Inside a fight that isn't won, the player waits in the room's jail. "You have died. Death count: N." and "<name> has died. Death count: N." (captured). N is the raid's deaths so far, whoever's: [1852](https://rsprox.net/download/1852), ticks 835 to 3355, has one raider's 1, another's 2, the first's 3, "You" 4 and so on to 14 between three raiders, and [1764](https://rsprox.net/download/1764), ticks 28598, 28753 and 28902, 1, 2 and 3 for three. Each member's own deaths are what the strategy table, the supply points and the rewards go by. A logout in a fight counts as one (ours). `tob:completed` carries the same number, for a league's task without deaths.
- It takes eight ticks from no hitpoints left to the jail, one more than a death elsewhere: the fall on the third as everywhere, then five (`respawnDelay` on `onPlayerBeforeDeath`). All seven deaths in [3299](https://rsprox.net/download/3299) (ticks 733, 2777, 5475 and 9447; revision 234, Grid Master), [1162](https://rsprox.net/download/1162) (14766 and 15123) and [1163](https://rsprox.net/download/1163) (1179; both revision 237, Leagues VI). In revision 227 (Leagues V) every death took a tick more ([items-kept-on-death.md](items-kept-on-death.md)), and 81 of 85 in the Theatre nine. No recording has a death in Entry Mode, which does the same here. The chat has no "Oh dear, you are dead!" (19 of 19). The raider's screen turns red a tick before the cell and is clear a tick after it (19 of 19, 1852 ticks 1107 to 1109), and their slot in the others' panels stays at 1 until the cell. One who is falling as the room is won has no hitpoints until the cell; the refreshment (a filtered line, 170 of 170) and the chest are told of a tick after it (1852 ticks 1108 and 1109).
- The jail's cells are alcoves in the walls. The dead take the first one free, always in the same order (`jails` in `Shared.*`): Verzik's third cell, its raider gone at tick 7866 of [1852](https://rsprox.net/download/1852), took the next to die at tick 8139.

| Room | Recorded cells, in order | Ours |
| --- | --- | --- |
| The Maiden | (3166, 4460), (3167, 4460), (3166, 4433), (3167, 4433): 1764, ticks 28598–29514 and 32088–32299 | |
| Bloat | (3295, 4459): 1852, tick 1082 | (3296, 4459), (3295, 4436), (3296, 4436) |
| The Nylocas | (3287, 4254), (3290, 4257), (3301, 4257): 1852, ticks 1560–1803 and 6692–6731 | (3304, 4254), by symmetry |
| Sotetseg | (3270, 4314), (3289, 4314), (3270, 4313), (3289, 4313): 1852, ticks 7005–7036; 1837, tick 3009 | |
| Xarpus, plane 1 | (3157, 4391), (3183, 4391): 1764, ticks 31058 and 31065; 1852, ticks 2752–2758 and 7375–7416 | (3157, 4383), (3183, 4383), (3183, 4387) |
| Verzik | (3161, 4325), (3177, 4325), (3159, 4325): 1837, ticks 4179–4473; 1852, ticks 3097–3355 and 7706–7861 | (3179, 4325), by symmetry, and (3157, 4325) |

With every cell taken, a fifth to die where there are four waits in the first (ours): the raid is lost three ticks later.
- The room is won: everyone in the jail gets up on the room's one tile, the same in every recorded win ([1758](https://rsprox.net/download/1758), [1764](https://rsprox.net/download/1764), [1779](https://rsprox.net/download/1779), [1833](https://rsprox.net/download/1833), [1837](https://rsprox.net/download/1837) and [1852](https://rsprox.net/download/1852), revision 227, Leagues V; [3299](https://rsprox.net/download/3299), revision 234, Grid Master; `getUp` in `Shared.*`). Their screen says "The wave ended, so you're released." (1852 ticks 1110 and 1935, [1837](https://rsprox.net/download/1837) tick 3044, 1758 tick 167). Each raider has a third tick of their own for it, all 56 recorded the one after they came into the Theatre or a multiple of three later: [1852](https://rsprox.net/download/1852)'s #1248 came in at 548 and got out at 879, 1104, 1935, 2343, 2820 and 4392, for wins 0 to 3 ticks before (`freeOnBeat`). The tick of the win counts (1837 tick 3044), the one on which they reach the cell doesn't. So one whose death is still under way at the win gets out the same way when it ends, by the first free cell: after 1, 1, 2, 2 and 3 ticks there in the five recorded (1852 ticks 1108 and 2342, 1833 ticks 6642 and 6643, 1163 tick 1187). If the party has gone on by then, they are put beside it; one who loses the connection or logs out in the cell comes back there, alive (both ours).
- Everyone jailed: in Entry, the room starts again; otherwise everything goes to the retrieval chest and everyone is put outside at (3677, 3217): "Your party has failed." and "A magical chest has retrieved some of your items. You can collect them from it outside the Theatre of Blood." (captured).
- Items are never dropped in the theatre.

**Logging out** (Wiki): during a fight it counts as a death, for the supply chest's grade and on the scoreboard too (there a kick, a server update or a logout that an escape crystal saves doesn't count, ours); logging back in returns the player to their party's room, in the jail if the fight is still on. With an escape crystal carried, a living member uses one up and returns outside (Wiki, 26 March 2025); a dead one returns to the jail, or once the raid has failed finds their items in the retrieval chest. If the raid has ended, a logout mid-fight, or after dying, is a full death: items to the retrieval chest. The logout of a living member in a fight, Entry Mode's too, also costs Hardcore status or a Hardcore group's life at that login, back with the party or not, wherever the player logs in (Wiki, Death mechanics); one who had died already has paid. A kick or a server update is not the player's doing and doesn't.

A login's game window is sent after the login's own code, and again as the player presses Play on the welcome screen. It closes the party panel and has every side tab, so both times the raid opens the panel again (`showAfterLogin`), and one in the jail still has no inventory or worn items tab. The fade says "You have rejoined your party.", or to one in the jail what the dead read: "If your party survives the wave, you will respawn." The others' panels have the returning member's name again. Ver Sinhaza has its panel after Play too, and the dimming drawn on it (rsprox 237/01163: a login there, the game window at t0, interface 28 and script 2306 with 200 at t1).

**The raid's end:** a raid lasts as long as somebody is inside it. Wiki, changes of 26 July 2018: a relog returns you to your party "so long as any of them remain in the instance". Recordings (temporary game modes): back to the party's jail (227/910362) or room (227/910432), or with no party left to rejoin, outside at (3677, 3217) (234/00846, "Unable to rejoin party.", a line we don't send yet). So:
- Inside means in a room or in the entrance's fade on the way in. Members who are logged out, or who never went in, don't keep it open; those who never went in leave the party where they are ("Your party has disbanded.").
- Members who logged out return outside: with their items after a logout outside a fight, without them (in the retrieval chest) after one in a fight or the jail.
- A member who never went in leaves the raid by logging out, by the notice board or by leaving Ver Sinhaza, and simply leaves the raid when it ends, keeping their place, hitpoints and fight (ours).
- A raid's rooms and rewards are for the members who went in before Verzik's defeat, also those who died or are logged out since: the restore and lines of a won room, supply points and their average, Combat Achievements, the completion, the strategy table and a chest. The completion of one who is logged out as she falls waits for their return, as their chest does, while the raid lasts (ours: the Wiki is silent; the leader's warning at the entrance says anyone not ready "will be abandoned").
- Each room is started by the party's leader; while the leader is logged out, by the next member inside in party order, and the leader leads again on returning (ours: recordings show "Your leader, …, must go first." but never a leader away).
- Once a room is won, a member still in it isn't fighting, whatever room the party has reached: a relog there is safe and leads to the party's room. A member who dies there gets up in the party's room and is in it from then on.
- The vault is no fight, and its chests are settled once per raid.
- The entrance's questions only count in Ver Sinhaza, for someone still in that party.
- Back in the jail with nobody left fighting, the wipe follows (ours).
- While the raid runs, the party details screen can only remove a member who hasn't gone in, and its buttons leave the raid's HUD in place.
- A wipe waits for a death still under way to finish (ours).
- A death ends Hardcore Ironman status whether or not the party goes on to win, in Entry Mode too (Wiki); see [ironman.md](ironman.md).

**Teleports** are blocked, except for spectators and by escape crystal.

## The bosses

Each boss's unit is the reference for its numbers and their sources. What's most worth knowing:

- **The Maiden.** Attacks every 10 ticks (Hard, faster with each Matomenos that reaches her, down to 6: a fit from 10 raids). Blood 30% of the time (a fit: 86 of 276). Matomenos: 1 per player in Entry, 2 in Normal, always 10 in Hard. Hard's blood spawns take no damage and their trails stay. Hard's repeated attacks: see [What isn't verified](#what-isnt-verified).
- **The Bloat.** Walks the 12x12 loop, starting either way round. Flies hit everyone it can see for 10–20 every tick (Wiki), so a player has to time going in. They spread between players who can see each other. Hands every 6 ticks, every 4 below 30% (a fit); Hard, from the fight's start. Turn odds are a fit (5 and 6 samples).
- **The Nylocas.** 31 waves, identical in all three modes down to tile and support across 16 captured rooms. The Wiki's chart has three errors, noted in `NylocasWaves.*`. A support's hit is 1 hitpoint and its pool scales with team size (exact against the captures). Hard: Prinkipas on waves 10, 20, 30; wrong-style hits reflect; Vasilias' splash, and his magic, which sends a ball to everyone off its target's tile as it lands, for 0.57, 1.16, 1.75 or 2.34 of what it takes at 1, 2, 3 or at least 4 tiles (a fit to the balls of rsprox 1837 and 1852, revision 227, Leagues V, none of which flew 3 or more than 4), and at most 75 a ball, the Wiki's cap of 9 June 2021: our decision, as two of the balls of 1852, 80 and 85, are over it.
- **Heals.** Each heal of the Maiden, Vasilias and Verzik is a hitsplat of its own (type 6), on its tick and beside any hits: some 2,100 in [101](https://rsprox.net/download/101), [553](https://rsprox.net/download/553), [554](https://rsprox.net/download/554), [1758](https://rsprox.net/download/1758), [1764](https://rsprox.net/download/1764), [1779](https://rsprox.net/download/1779), [1833](https://rsprox.net/download/1833), [1837](https://rsprox.net/download/1837) and [1852](https://rsprox.net/download/1852) (revision 227, Leagues V) and [788](https://rsprox.net/download/788) and [3299](https://rsprox.net/download/3299) (revision 234, Grid Master), and 13 in the quest's fights in [4288](https://rsprox.net/download/4288) (revision 239, normal world 367, ticks 26766-27289). A hit that heals the boss instead (the wrong style on Vasilias, any on Verzik as she calls the Matomenos) shows no hitsplat, a 0 neither, and heals once for each it would have had: 30, 13 and 5 from one swing of a scythe on Vasilias (3299 tick 1263), two heals and nothing else from another (3299 tick 8971, 1852 tick 6701). On Vasilias the raider takes each heal as a hit on that tick, and is told with the swing, one filtered line for each (25 of 25: three at 3299 tick 1262, two at 8970); in the quest the hit comes with the swing too (4288 ticks 27287 to 27289, one sample). None is recorded at full health: a heal there shows nothing here, and one of more than was lost shows what was lost (ours). A hit told of bounces, also if the nylocas has taken its style by the time it lands (ours: no recording shows one).
- **Vasilias' and Prinkipas' form changes.** A change drops the old attack timer, wherever it stood. The new form attacks 2 ticks after the change (218 of 384 changes followed by an attack), or 3 when the change also drops its target: its facing resets on the change, and it faces a player the next tick (147 resets, 143 of them at +3). The other 23 (13 at +3 without a reset, 10 at +4 or +5) are the melee form stepping into reach first (15), as its combat does here, or the boss turning between players first (8; not modelled: it keeps its target). It never attacks on the change's tick (0 of 384), and an attack due then is lost. The drop happens on 2 changes in 5 whatever the two forms (a fit: 147 of 384; no rule found). Within a form it attacks every 4 ticks (410 of 413). 15 recordings, 38 kills: [553](https://rsprox.net/download/553), [554](https://rsprox.net/download/554), [1764](https://rsprox.net/download/1764), [1833](https://rsprox.net/download/1833), [3299](https://rsprox.net/download/3299) and ten more. Prinkipas does the same in the Hard captures ([1837](https://rsprox.net/download/1837), [1852](https://rsprox.net/download/1852)): 17 changes followed by an attack, 9 at +2 and 8 at +3, none on the change's tick, 8 drops in 19 changes. Vasilias' first attack after it lands is left as it was: on live it comes 1 tick after the melee form appears (20 kills), 4 (16) or 2 (2), and neither the target's distance, the hits on it, its steps nor the waves' timing tell which.
- **Sotetseg.** The realm's path is a column every 2nd row within 5 tiles of the last, as captured. Hard: all but one go to the realm, the maze divided among them (varbit 12269); two death balls. No tile is wrong until everyone has been moved, 3 ticks after the maze begins (50 mazes in 12 recordings with somebody on their floor, [3299](https://rsprox.net/download/3299) for one, revision 234, Grid Master), and a ball thrown before a maze never lands. The maze is over, and he back in his fighting form on a light floor, once somebody is in the arena and everybody alive there is past the floor. That is seen every 4 ticks, on one beat for both mazes of a fight: so in all 33 mazes recorded from the arena, on the tick it ended and not 4 before, and on one beat in all 34 fights that show two ends. The one that began on tick 22741 of [1764](https://rsprox.net/download/1764) (revision 227, Leagues V) had its runner back after 46 ticks, the last raider across after 51 and its end after 55; [3299](https://rsprox.net/download/3299) tick 3417 (revision 234, Grid Master) after 17, 20 and 21. Who is still in the realm doesn't hold it: 12 runners came home 1 to 3 ticks after the end, and one was still walking there, on a floor that had turned light, drained as before, and home 9 ticks later ([582](https://rsprox.net/download/582) tick 1314, revision 227, Leagues V). Each comes home by the portal on their own, beside him. One who is alone in the fight lands at the near end instead and has to cross as well ([3285](https://rsprox.net/download/3285) ticks 25517 and 25610, revision 234, Grid Master; 3299 ticks 5492 and 5605), but not in Entry ([101](https://rsprox.net/download/101) ticks 26719 and 26770, revision 227, Leagues V). He attacks on the tick after the end (70 of 70). The realm's drain keeps one beat of 7 ticks through the whole fight. Ours: which ticks those beats fall on; that a runner who doesn't take the portal is brought home 20 ticks after the end (the longest recorded stay is 9); that a maze whose runners all died on their way ends at once; and that the win brings home whoever is still in the realm. No recording shows the last two. He attacks those in the arena, never a runner still in the realm (12 of 12 mazes that ended with one away). The room is won 3 ticks after he falls, and its time runs until then; balls still hurt in those ticks, up to 71 ([554](https://rsprox.net/download/554) tick 1139, revision 227, Leagues V), last on the win's own tick, before everybody is restored, and never after (38 wins in 15 recordings, all of temporary game modes). A ball can kill on that tick: at 75 hitpoints one took 75, and only the league's relic Last Stand kept its raider up ([1837](https://rsprox.net/download/1837) tick 8224, revision 227, Leagues V). Somebody who has left the raid by then stays where they are (Wiki, Escape crystal). In any room, a raider at no hitpoints as it is won has died in its fight, and gets up with the others.
- **Xarpus.** It begins at the Wiki's figure, which is 75% of its true maximum; the stare comes at a third of its risen hitpoints on the 4-tick beat (14 of 14 samples), not the Wiki's 25%. Absorbed exhumed raise its stats and poison by 1.4% each (an estimate; the Wiki gives no rate, and that's the lowest the captures allow). Hard: poison round the arena's edge, Defence 200, the stare turning to whoever hits it.
- **Verzik.** Any member may start her (captured). Phase 1: blasts behind pillars by a ray from her middle; the Dawnbringer's built-in spell, which always hits her (no splash in about 880 casts; a spellbook spell cast while it is wielded rolls as usual, and the solo raid's Verzik takes it the same way) and goes past her cap by the hit, even with another weapon worn by the time it lands (553 tick 18570, 554 tick 1408; a spellbook spell cast with the staff is capped), and its special Pulsate, 75–150, which needs `combat-special:can-use` allowed by the room (see [Items](#items)). Phase 2 and 3's order, timing and tiles as captured in the unit. A tornado whose player dies to another attack heals her as it goes (Wiki; the amount, 15, is ours: what the least touch heals). Hard: rubble, pools for 16 ticks, three-strike dots, a lethal green ball with two or more, a heal of 30% at 5% ("You think this is over?!" captured).
- **Verzik, immune in phase 3.** On her way to the middle for the webs, and while she charges the green blast, an attack on her is refused with "Verzik Vitur is currently immune!" and nothing is fired (553, 1764, 1779, 1833, 1837, 3299); thralls and other direct damage do nothing. A shot in flight lands in full (3299 ticks 2262 -> 2264, 6400 -> 6403, 10356 -> 10358).
- **Sotetseg's balls.** A ball hits on the 7th tick, and one blocked by the right prayer shows a 0: 259 of 259 in [553](https://rsprox.net/download/553), [554](https://rsprox.net/download/554), [582](https://rsprox.net/download/582), [1758](https://rsprox.net/download/1758), [1764](https://rsprox.net/download/1764), [1779](https://rsprox.net/download/1779), [1833](https://rsprox.net/download/1833), [1837](https://rsprox.net/download/1837) and [1852](https://rsprox.net/download/1852) (revision 227, Leagues V). One that isn't blocked turns the prayers off, on or not, with "You've been injured and can't use protection prayers!" (9 of 9 at the recording player, for example 1758 tick 1297), in red: plain in every recording up to revision 235, highlighted from 236 on, at Sotetseg in [1162](https://rsprox.net/download/1162) ticks 14106 and 14111 and [1163](https://rsprox.net/download/1163) ticks 1041 and 1045 (revision 237, Leagues VI). It splits a tick before it hits, on the 6th (266 of 285), to raiders within 9 tiles of the one it is about to hit (375 of 376), a fallen one who isn't in the cell yet too (2 of 2: 1852 ticks 2335 and 7035; nothing lands on them), and not on a tick a maze begins or the room is won on (0 of 12). Not built: a split ball's line and the prayers going off come a tick before its hit shows (30 of 30), ours on the same tick; 7 of 292 balls landed on the 8th or 9th tick; of the 26 that weren't blocked 16 showed a 0, where ours always does 1 or more; and at a raider alone in Entry Mode (101) two of two hit on the 8th tick, and he threw the ranged ball himself in 4 of 9. Alone in Normal it is as built: 28 magic balls, none split, and all 25 that hit did so on the 7th tick ([3285](https://rsprox.net/download/3285), revision 234, Grid Master).

## Supply chests

After Bloat and Sotetseg (Wiki): points by the player's share of the damage, a band lower per death. Open, then Search, shows the supplies (405). One stamina potion per chest. Someone who died in both rooms since the last chest gets only an onion. In Entry the chest gives ten bandages. A bandage (Wiki) heals 20 and 20% run, restores prayer (the Wiki's amount is unknown; ours is a super restore's), cures poison, gives a stamina effect and boosts Attack, Strength and Defence by 15% + 4, Ranged by 10% + 4, Magic by 4.

## The vault

From the Wiki's Monumental chest page, by mode as in [Modes](#modes):
- **The chests:** one per player at the Wiki's tiles in party order. A player who logs out and comes back keeps the same chest (its loot is lost, see below). One who is logged out when the party first reaches the vault has a place and a roll like everyone else's, waiting for their return while the raid lasts; the others' chances are what they are with everyone there (ours: the Wiki only says a relog after Verzik's death returns you to the party). One who left for good has none. Each is a multiloc on varbits 6450–6454 (`tob_treasureroom_chest_0`–`4`). Opening shows the loot interface (23; inventory 612).
- **A unique** replaces the common loot. The party in the Theatre hears "<name> found something special: <item>", both in red, when the finder opens their own chest, two ticks after the Open (captured). A Sanguine or Holy ornament kit and the Sanguine dust in the same chest are told the same way, after the unique's line, the kits before the dust (Leagues V recordings 227/910318, 227/910403 and, with no unique, 227/910344; the Wiki is silent; Lil' Zik is not told). The collection log's chat line comes with the loot interface (227/01779 t8334, 227/01837 t7061). Claimed at the Rewards Chest in Ver Sinhaza instead, only the finder sees it (our choice, as the Tombs of Amascut do).
- **Commons:** three rolls of the 1/30 table, noted; Bank-all banks them as the items themselves. A player who did no damage gets a cabbage and a message (22475).
- **Leaving:** the teleport crystal asks "Make sure you've collected all your stuff!" with "Leave the Theatre." / "Stay in the Theatre." (captured).
- **Unclaimed loot** stays in `tob:loot`, claimed from the Rewards Chest (varbit 11958 `tob_should_have_loot`). It's lost on logging out (Wiki) and on entering another raid (players' reports; the Wiki is silent), and a vault's roll replaces anything older. Lil' Zik is still delivered when the rest is lost. The loot interface's inventory (612) has six slots in the cache, but a target-time Hard roll can hold seven items (three commons, the clue, the dust and both kits); the Wiki gives no rule, so the first six show, Bank-all, Take-all and Discard-all act on those, and the rest move into view as slots empty, with a line saying more are waiting (our wording).
- **The collection log:** its one "Theatre of Blood" category (cache struct 506, 17 items) is fed when the loot interface is opened, and its kill count answers with the player's completions in Entry, Normal and Hard (the cache has no separate ToB log entries for the modes). Lil' Zik still goes through the pet delivery.
- **The strategy table (459):** each wave's time, the MVP, the challenge and overall times, each member's deaths.

## The retrieval chest

The [shared retrieval service](gravestones.md#item-retrieval-services), `if1` 11 unpaid and 12 paid (237/01162 t15153). Its button asks "Pay 100,000 x Coins?" (227/910463 t824-831), pays, then takes whatever fits; the rest waits. Live's Bank-All there (`if3` 1 in 237/01162; Wiki, 24 September 2025) isn't built. Outside Entry Mode, a second wipe before reclaiming replaces the first lot (Wiki), and an unsafe death anywhere else loses it (Wiki, Chest (Ver Sinhaza)). Dying in a fight here loses what every [retrieval service](gravestones.md#which-deaths-make-a-grave) holds, even if the party goes on (Wiki, Death mechanics); so does logging out in a fight, however it went on without the player, unless an escape crystal takes them out. Entry Mode's deaths and logouts don't: the warning on its Wiki page (Theatre of Blood/Entry Mode) counts a death there as safe for deathbanks, and a logout in a fight is a death (Wiki, Death mechanics). The items of an Entry logout that ends the raid join what the chest already holds, and a fee still owed for that covers both (ours). Everything goes in, including what a death would keep (Wiki). Entry's is free (Wiki).

## Stats

`Stats.*`, in the saved attribute `tob:stats`, per mode: attempts (each entering), completions, deaths, and the best challenge and overall time per team size. The counts stay in `tob:completions` and `tob:entry-completions` (older saves) and `tob:hard-completions`.

The scoreboard (363) has a View tab per mode (varbit 12270 `tob_scoreboard_tab`; script 4492) and a grid of text, components 41–66. "Global" is the running server's totals since it started, not saved.

The Normal tab, all 26 cells filled, is in [231/409](https://rsprox.net/download/409), a normal world, tick 10758:

- **41–46:** attempts, completions and deaths, each Personal then Global.
- **47–66:** four cells for each party size, one to five: Personal Overall, Personal Challenge, Global Overall, Global Challenge. A size without a time shows "-".
- Counts have thousands separators ("16,974,465").
- **Walked up to,** the board opens two ticks after the last step (10756, 10758), after a one-tick wait. Opening it at once from beside it is inferred.
- Script 2524 `[-1, -1]` and the board come first, in the same tick. No `busy` and no tab varbit is sent. Walking off closes it on the tick of the step (10790).

No public recording shows an interruption in that extra tick. TSPS cancels the read on death, logout, a teleport (even a move to the same tile), a forced move, a change of tile or private area, or if a window, chatbox, creation menu or input prompt is open when the wait ends. Only a successful delayed open ignores that tick's walk or second Read. A cancelled read leaves the next walk alone.

The cache names the cells the same way (`data_a_p`, `data_solo_g_r`) and has one grid for the three tabs, so Entry and Hard use the same order. No public recording shows those tabs or a click on one.

## Escape crystal

`EscapeCrystal.*`, from the Wiki:
- **Teleport** gets out, used up. A worn crystal can't.
- **Configure:** use on party members (both must have one; both used up), the inactivity timer (2–300 seconds), and the ring of life when worn.
- **Auto-afk** arms it: any hit, zero included, after that much inactivity or right after logging in; never while moving. Inactivity is `lastInputCycle`.
- Varbits 14838 (`teleport_crystal_afk_mode`), 14849 (`_afk_delay`), 14857 (`_rol`).

No capture shows any of this, so the menu's and the messages' words are ours. The crystal only works here in the Theatre; the Wiki's other activities are left to their own plugins.

## Spectating

From the entrance without a party, or Abigaila (Lumbridge general store, the Grand Exchange): by a member's or spectator's name, or the most recent party; carrying nothing but an oculus orb, not poisoned or diseased (Wiki). A spectator sees the raid's area from the room's `spectate` tile, follows the party's rooms, can't attack and is put out when the raid ends. They leave by teleporting (our rule) or by the HUD's Exit, and however they leave they are an ordinary player again from that tick.

In the vault a spectator reads the performance at the war table (33011, centre of the vault), as a participant reads it at the strategy table; each table answers only its own readers (Wiki: War table, Strategy table). Spectators are placed on the vault's `spectate` tile (3234, 4324), inside the blocked ring around the war table, so the table is reachable; the vault entrance is outside the ring. Not built: the rooms' "Arena: View" ledges (a loc with that option exists, id 8718) and the camera's chatbox buttons. The named-player Friends Only check uses the named participant or spectator's friends list. Recent Party retains its existing admission behavior; its privacy selection is not established here.

## Combat Achievements

All 50 tasks have a mode in `CombatAchievements.*` and a condition somewhere. Captured: the failure lines' wording, sent to whoever doesn't have the task; a Perfect room's failure failing Perfect Theatre; the speed tasks running on the challenge time (Trio Speed-Runner, 17:30, at challenge 15:25.80, overall 17:36.00; 227/01758). Hard's speed tasks say overall time (Wiki). See `docs/combat-achievements.md`.

## Items

| Item | State |
| --- | --- |
| Avernic defender | New: `AvernicDefender.plugin.js`. Hilt on a dragon defender warns, then asks "Proceed regardless?" (rsprox 3285, tick 26901, and the Wiki's transcript); Dismantle the same, and destroys the hilt; Inspect (Wiki). Played. Nothing made it before. |
| Holy and Sanguine ornament kits | New rows in `ornament-kits.json`, charged and uncharged, refunded on Dismantle (Wiki). Holy rapier played. |
| Scythe of Vitur | Existing plugin read against the Wiki: hits, max-hit halving, the well, charges. No change. |
| Sanguinesti staff | Existing plugin read against the Wiki: max hit, leech, charges. No change. |
| Books | `Books.*`: the boss's book lands in the completion tick at the tile below and stays owner-only for 200 ticks, for players who have not read that book and do not own it, carried or banked. Reading stops the drop since 26 March 2025 ([Poll 83 QoL Changes](https://oldschool.runescape.wiki/w/Update:Poll_83_QoL_Changes): "Lore books in Chambers and TOB will no longer drop once a player has read them"). The ownership check is from before it: local 1000287, 1000304 and 1000362 hold all six books in bank and complete 42, 5 and 12 waves with no drop (local 1000283, which reads The Wild Hunt, drops it and gets it again, predates the update). The bookshelves give the first one missing. |
| Sanguine dust | Drops from Hard Mode. Lil' Zik's forms are `Dust.Pets.js`'s. |
| Sinhaza shrouds | `Stats.*`: tiers 1-5 at 100, 500, 1000, 1500 and 2000 Normal or Hard completions, from the Mysterious Stranger's "What do you have for me?"; Change moves between earned tiers (Wiki; Transcript:Mysterious Stranger). The refusal of a tier not earned yet is our wording. Unit tested, not played: no account here has 100 completions. |
| Dawnbringer | Its special, and every other, now says "You don't have enough power left." when energy is short, as 24 captures do (`Combat.ts`, `CombatSpecial.ts`). It can also be dropped in Verzik's room during phase 1 and picked up by a teammate (the Wiki's way of passing it), drops on death and when its holder logs out or loses connection in the fight (that is a death too), or leaves it alive: by escape crystal (Wiki, 3 March 2021, when that was named Verzik's crystal shard), and by any other way out (ours). It is removed when phase 1 ends and from anyone who brings it in later, and never leaves the raid. After an Entry Mode wipe it lies where the party arrives in her room, unless a member still has it or it was left in the skeleton (ours: the Wiki is silent). Each party finds one in the skeleton in Xarpus' room (Wiki), also after its first member has gone on to Verzik; the searched skeleton shows in that party's area only. It casts its own spell, with no charges, as a powered staff (`Dawnbringer.plugin.js`; [powered-staves.md](powered-staves.md#dawnbringer)). Pulsate has the captured look and flight, and its line "The spell strikes to the heart of Verzik Vitur's shield!" comes with the cast, as live sends it on the tick the energy is spent (163 specials), not when the hit lands. |

All 233 room wins across 16 recordings placed one book for the recording player in the completion tick, after the wave message. Verzik's book followed the final recorded completion lines. The captures are from Leagues V, Grid Master and Leagues VI, and the sample includes Entry, Normal and Hard Mode. [Entry, ticks 25754–27274](https://rsprox.net/download/101) · [Normal, ticks 368–1810](https://rsprox.net/download/1163) · [Hard, ticks 879–4390](https://rsprox.net/download/1852)

| Boss | Book ID | Drop tile | Example |
| --- | --- | --- | --- |
| Maiden | 22504 | (3168, 4447, 0) | [227/101, tick 25754](https://rsprox.net/download/101) |
| Bloat | 22506 | South-west tile when the death animation begins, plus (2, 2) | [237/1162, ticks 13464–13467](https://rsprox.net/download/1162) |
| Nylocas Vasilias | 22508 | (3295, 4248, 0) | [227/554, tick 942](https://rsprox.net/download/554) |
| Sotetseg | 22510 | (3279, 4328, 0) | [227/554, ticks 1140–1158](https://rsprox.net/download/554) |
| Xarpus | 22512 | (3170, 4387, 1) | [227/1837, ticks 3417–3616](https://rsprox.net/download/1837) |
| Verzik | 22514 | Death form's south-west tile plus (1, 1) after it moves | [237/1163, ticks 1804–1810](https://rsprox.net/download/1163) |

Bloat's three-tick delay starts at the death animation. In one win it last moved at tick 2330, began the animation at 2331 and dropped its book at 2334. In another it last moved at 4130, began the animation at 4151 and dropped its book at 4154. [227/554, ticks 2330–2334 and 4130–4154](https://rsprox.net/download/554)

The drops carry `despawn=200`, `ownership=self` and `neverturnpublic=true`. Xarpus' book is added at tick 3417 and removed at 3616 with the player still in the room. When an area reload sends a book again, it reports the original stack's remaining time. Sotetseg's book appears at tick 1140 with 200 ticks and is sent again at 1158 with 181. [227/1837, ticks 3417–3616](https://rsprox.net/download/1837) · [227/554, ticks 1140–1158](https://rsprox.net/download/554)

Xarpus' splat also poisons, starting at 2 (Wiki, Strategies; "You have been poisoned!" captured).

## Tested

Logouts, wipes and returns run through real logins, saves, ticks and deaths in all three modes: `server/tests/tob-raid-closes.test.cjs`.

Over the agent MCP (2026-11-02). No fight was played at full length: every boss was cut to 1 hitpoint with `set_npc_hitpoints` once its fight began.
- **Solo, Normal:** party through the notice board, the Stranger's gate, the entrance and its prompts, then every room through its real barriers and passages. That includes both of Sotetseg's mazes run to the portal, the Xarpus north barrier, the skeleton and the door, all three of Verzik's phases to her death, the vault's chest, strategy table, bookshelf and crystal, and leaving. The Nylocas room was skipped with `::tobcomplete`. Verzik was finished for real once and skipped once to test the vault.
- **Two players, Normal, Hard and Entry:** the Maiden fought; the Bloat finished with `::tobcomplete`, because a script can't time going in as a player does and its flies kill in about 8 ticks; the Nylocas skipped; Sotetseg's mazes run, then `::tobcomplete`; Xarpus fought; Verzik not reached in these.
- **Scenarios:** a death, the jail and release when the room is won; a team wipe, the retrieval chest refusing without coins, taking the fee, giving back, then empty; logging out mid-fight and rejoining into the jail; a crystal carried at logout; teleports refused; a crystal used on a teammate; auto-afk firing on a hit; two parties at once, each with its own Maiden, unseen and unattackable by the other; spectating the most recent party and teleporting out; the scoreboard; the Avernic defender and a Holy kit.
- **Boss books (2026-11-25):** agent MCP in Normal Mode. The solo run checked all six drops and took the Maiden's diary. Bloat's death animation began at tick 1228 on (3288, 4444, 0), and its book appeared at (3290, 4446, 0) at 1231. Verzik's death form appeared at (3168, 4315, 0) at 1139, and her book appeared at (3169, 4316, 0) at 1145. The two-player run took one diary per player. A was unable to take B's diary after the normal public-reveal threshold. A stationary check saw the Xarpus book on plane 1 at completion tick 992 and at 1190, then saw it gone at 1191. The runs used the developer room commands, reduced boss hitpoints, and a headless client.
- On 2026-11-25, two headless agent MCP accounts formed a party through the notice board. The packet sender emitted script 5239, the ten op 1 flags and the viewer's rights. The spaced name used U+00A0 in the details and lobby HUD. After **Yes**, the former leader's details redrew with member rights, followed by their reordered HUD on the next tick. The former leader's arrow left the order intact. **No** and Escape reopened the details for the new leader. The entrance named the new leader to the former leader, then the new leader entered with the two-member party.
- **Unit tests (2026-11-03):** a wipe with one member who never entered; unclaimed vault loot lost on entering another raid and on logging out (Lil' Zik still delivered); a seven-item roll showing six, with Discard-all and Take-all leaving the seventh and showing it; the loot interface feeding the collection log and the category's kill count; Verzik's auto-attacks, green ball, yellow strikes and webs doing nothing after `die()`; the Dawnbringer dropped, visible to a teammate, and dropped on death; Hard's supply chest a band lower.

## What isn't verified

- **The real client:** interfaces, looks and timing weren't seen in a client; everything was driven headless.
- **Hard Mode's bosses' hitpoints:** see [Modes](#modes).
- **Hard's supply points:** the Wiki says they're fewer ("usually an average of 15, the highest 18" by Sotetseg), with no rule; here each chest takes a band lower than Normal, which is our fit to that line.
- **Fits from few samples:** Entry's team scaling, Entry's waves' gaps, Entry's forms, Hard's Maiden speed-up, Hard's repeated attacks (×1.15, third in a row, limited to three players or fewer, no sample of it with others alive), Bloat's turn odds, Xarpus' absorption and Entry's numbers, Verzik's Entry team multipliers for 3 and 4 players.
- **Estimates with no source:** the jail's stance (RuneLite's name), the retrieval lot's second-wipe timing, Sotetseg's tornado damage, the Hard realm's sections for three runners, Hard's dots' 80 per strike, Hard Matomenos' blast, each death costing a fifth of a player's standing (unique chance, weighting, commons, tertiaries), the MVP's formula, supply grading.
- **Checked against the Wiki or the cache and left as they are:** the pillars have the cache's 185 hitpoints (NPC 8379) and collapse on phase 2 damaging and stunning adjacent players (Wiki, Supporting Pillar); urnbombs check Protect from Missiles when they land while the blood spell checks Protect from Magic during her animation (Wiki, Verzik Vitur); Sotetseg has no maze immunity in the Wiki (the players who stay in the arena can still attack him); the between-room heal is in captures outside Entry; and a second team wipe before reclaiming replaces the retrieval lot (Wiki, Death mechanics).
- **Our wording, not captured:** the Vyre Orator's lines, "Are you ready to proceed?", the crystal's, Hard's refusal, Entry's retry line, the supply chest's Open line.
- **Book-drop estimates:** the drop stops once the player has read the book (update above) or while they own it; keeping the ownership check since the update is inferred. Ours marks a book on the Read click; whether live waits for the last page is unknown. Jailed party members get one too, as captured ([1758](https://rsprox.net/download/1758) tick 166, revision 227, Leagues V: the recorder is in the jail as Verzik falls). Taking a book uses the ordinary Take action with no extra message, as in local 1000283 (ticks 2043-2044).
- **Not built, for want of a source:**
  - Varbit 6400 `tob_verzik_throne_visible`: no capture changes it, and its values are unknown.
  - The books' text: the Wiki's transcripts are the books' whole text, too much to copy in.
  - The rooms' "Arena: View" ledges: no capture uses one.
  - The Mysterious Stranger's in-raid advice: the old solo mode spawned him in rooms, but no capture has him there.
  - Xarpus' and Verzik's follow-up death forms where the units note them.

## Developer commands

| Command | What it does |
| --- | --- |
| `::tob` | To Ver Sinhaza, by the notice board. |
| `::tobcomplete` | Completes the room your party has reached, removing its NPCs. Without a boss death, Bloat uses its spawn plus (2, 2) and Verzik uses her phase-three start plus (1, 1). |
| `::tobroom <room>` | Moves your party to a room (`MAIDEN`, `BLOAT`, `NYLOCAS`, `SOTETSEG`, `XARPUS`, `VERZIK`, `REWARDS`). |

The Theatre of Blood is also in `::teleports` under Minigames.
