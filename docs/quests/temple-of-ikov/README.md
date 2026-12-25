---
quest: Temple of Ikov
key: temple_of_ikov
status: passed-with-issues
tested: 2026-12-06
tester: agent
model: claude-opus-5-5
commit: e931211a16
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Temple of Ikov

Reworked from the user's own revision 243 recording of a whole run on the Guardians' side (varp 26
`ikov` 0 → 80, ticks 276-3173; cited below as "the capture"), with local recording 1002171
(revision 242, the same branch) as a second sample. The Wiki decides where it states a value; the
capture decides timing, presentation and wording the Wiki leaves out. Lucien's side (handing him the
staff) follows two public rsprox.com recordings on normal worlds: 7746f46d (13 December 2026) and
20d69018 (14 December 2026).

## What the capture shows

- **Stages (varp 26):** 10 as Lucien's "Here is my pendant." line opens (tick 276); 20 when Search
  finds the lever trap (1281); 30 on the safe Pull (1291); 40 when the Fire Warrior dies (1444); 50
  at the end of Winelda's introduction (1493); 60 when she takes the roots and teleports the player
  (1896); 70 on "Ok! I'll help!" to a Guardian (2506); 80 when Lucien dies (3173). Lucien's side stays
  at 60 with the staff and goes to 90 as the talk that hands it over ends (7746f46d t3037, 20d69018
  t1819). Old saves are moved to these stages once, on login.
- **Lucien (varbit 10753 `ikov_lucien_vis`):** two world NPCs, not private copies. The inn Lucien
  (13645) shows as 13609 at 0; the house Lucien (13644) shows as 13608 (Talk-to) at 1 and 13607
  (Talk-to, Attack) at 2; 3 hides both. Chatheads use the base ids. 1 at tick 1281, 2 at 2506, 3 at
  3173. Whoever gives him the staff keeps 1, so he stays at his house (7746f46d t3037); there he has
  the Wiki's talk for them and replaces a lost Pendant of Lucien, until While Guthix Sleeps is
  complete (Wiki; no public recording).
- **The start:** the skill check before the menu is a warning (statement box), not a refusal. The
  pendant is given and the quest starts as "Here is my pendant." shows. A lost Pendant of Lucien is
  replaced by Lucien ("Imbecile!" and an item box; Wiki transcript, no public recording): at the inn, and
  from stage 20, once the inn Lucien is hidden, at his house (Wiki, Pendant of Lucien).
- **Lost items (ours: no public recording):** both pendants and the staff are given again only to a player who
  has none anywhere: inventory, worn, bank, grave, Death's Office, item retrieval or dropped by them and still
  on the ground (`OwnedItems.Quests.js`). A staff they dropped themselves can be picked up again. A pendant
  that finds the inventory full is dropped at the player's feet, also at the start; it lies there for the ordinary 300 ticks, for them alone.
- **Hemenster ladder (ticks 538-549, 1602-1608):** down from 2677,3404 lands on 2677,9804; up from
  2676,9805 lands on 2676,3405.
- **Double doors (ticks 657-658):** castledoubledoor 1521/1524 at 2645,9828-9829 swing west to
  2644 with `door_open` (62) and stay open.
- **Refusals (Wiki transcript; no public recording):** the dark stairs without a light and the locked ice gate
  answer with a message box, as the transcript marks them; it marks the recorded boxes and chat lines
  right.
- **Door of fear (94/95 at y 9815):** from the south without the worn Pendant of Lucien, a message
  and a stumble back (anim 846); worn, a walk-over gate with `grate_open` (69), shut two ticks later.
- **Fire Warrior (ticks 1353-1444):** the smoke, the camera move to 2641,9868,1000 and its look at the
  door, then pan to his tile come a tick before he does (also rsprox.com 20d69018 t920-921, 7746f46d
  t2037-2038, a147ceb3 t1779-1780); counted from when he appears, his first line two ticks on, "Amitus"
  and the fire blast a tick later, the knock-back at +6, the camera reset at +9. A scene cut short
  (a teleport, a death, a step away) gives the camera back at once (ours: no public recording). He casts nothing while
  the scene plays, nor afterwards until the player attacks him or answers "A mighty hero!" (Wiki
  walkthrough; player's attack 1370, first cast 1374; 1838 and 1842 in recording 1002171). Only ice
  arrows hurt him; any other attack is refused with "Your puny weapons do nothing against me human!
  ..." (tick 1431), which also ends his attack (Wiki). Firing the last ice arrow brings it up the next
  tick (1430, 1431), with no empty-quiver message; that arrow landing starts him again (hit 1432, cast
  1434).
- **Winelda's teleport:** as she casts, the camera moves to 2659,9880,1500 and turns to the tile the
  player stands on (2654,9876 at 20d69018 t1484, 2658,9876 at fd848627 t2918; rsprox.com), then to
  the landing 4 ticks later and back to the player 3 ticks after they land.
- **Wall to the Guardians (ticks 1939-1943):** secretdoor2 1597 at 2643,9892, Push: inviswall on its
  tile, inactivesecretdoor2 on the tile north, `scrape` (2410), the player steps over, the wall is
  back two ticks later.
- **Guardians (ticks 2213-2519):** the holy water line is a message box (2496); "The guardian has
  given you a pendant." an objectbox with the pendant (2519), dropped on the floor when the
  inventory is full (Wiki). After the quest (Wiki; no public recording) a Guardian replaces a helper's lost
  pendant and attacks a player who sided with Lucien.
- **Taking the staff (20d69018 t1606-1696):** the nearest Guardian says "That is not thine to take!" as
  the player reaches it and turns on them the next tick (also 7746f46d t2786-2787), unless they have
  died by then (ours: no public recording); once that one is
  dead the next Take gives the staff.
- **The staff to Lucien (7746f46d t3014-3037):** "You give Lucien the Staff of Armadyl." is an item box;
  the staff leaves the inventory only as the quest completes, after his last line.
- **Lucien's death (ticks 3164-3173):** counted from hitpoints 0 (T): his line at T+1, held with no
  continue; at T+3 the smoke puff (animation 804, a smokepuff graphic on his tile and the smokepuff
  area sound, range 10); gone, and the line continuable, at T+7; the quest completes at
  T+9 without a continue. Cut short before that, by a logout, a death, a move away or a teleport
  begun, even one that lands after T+9, his line closes and he
  can be beaten again (ours: no public recording).
- **Moved away with a talk open (ours: no public recording):** a line, menu or box continued after its player
  was moved away from where it opened, died, logged out or began a teleport closes and does nothing more: no
  stage, item, fight or reward. The same holds for the lever's box and the staff's Guardian. Whoever is
  talked to must still be there too, but for Lucien's defeat: he is gone as its line can be continued.
- **Another chat during a scene (ours: no public recording):** a dialogue, message box, menu or item box that
  opens during the Fire Warrior's door, Lucien's defeat or the Guardian's words over the staff ends that scene
  and stays on screen: no knock-back, completion or fight follows, and the camera is back. The scene can be had
  again. Closing Lucien's line alone changes nothing. A box already up as he falls, such as a level-up from that
  hit, gives way to his line; one already up on reaching the Fire Warrior's door or the staff's table waits for the
  next click: the door stays shut and the Guardian silent. The fitted lever's last words go to the chat when another box is open.
- **The completion scroll (rsprox.com fd848627 t3143):** a yew longbow at zoom 400, placed at 78,128,
  with jingle 153.

## Chat heads

`server/plugins/quests/data/temple-of-ikov-chatheads.json` has the head animation of every line the six
public rsprox.com recordings show (a147ceb3 t179-253 and t2048-2213, fd848627 t2904-3138, 20d69018
t303-1815, 7746f46d t2175 and t3014-3033); where two have a line they agree. Lines in none of them (Winelda's
introduction, the Guardians' other answers, the Fire Warrior's talk, Lucien's refusals) keep the default
head.

## Findings

- **open** wgs_spyvis_draynor (varbit 10800) goes to 1 on completion (tick 3173) and shows While
  Guthix Sleeps' Suspicious outsider in Draynor; tsps does not spawn him yet.
- **open** An owner-only NPC's projectile is visible to bystanders (engine).
- **open** The McGrubor's Wood shed door (ikov_shinykeydoor 99 at 2657,3496), where the temple's exit
  ladder comes up, does nothing on Open. The shiny key should open it (Wiki), but no recording or
  Wiki text gives its messages or open leaf. The shed's ladder (2659,3492) leads back down.
- **open** The unsteady bridge stops a player above 0 kg at its edge; the Wiki's fall (20 damage)
  isn't implemented, as no recording shows its landing or messages.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** fresh account at the Flying Horse Inn with `::tele`, set up (levels, bow, light,
  limpwurt roots) before the quest only.
- **Route:** Guardians' side through the agent MCP: Hemenster ladder, boots, door of fear worn
  and unworn, ice chests, lever and bracket, trapped lever (unsearched Pull into the pit, then
  Search and Pull), Fire Warrior (two deaths, then killed with ice arrows), Winelda, the wall,
  the Guardians (wrong branch, worn-pendant branch, then "Ok! I'll help!"), the exit ladder,
  then Lucien killed with the Armadyl pendant.
- **Result:** varp 26 10, 20, 30, 40, 50, 60, 70, 80 in order; 1 quest point, 10,500 Ranged and
  8,000 Fletching XP once; stage, varbit 10753 and rewards kept across relogs mid-quest and after.
  Clips of the Fire Warrior arrival, Winelda's teleport and Lucien's death looked right.
- **Not checked:** Lucien's side, the full-bag Armadyl pendant hand-over and the lost Armadyl
  pendant in game (both tested in code), post-quest talks to the Guardians and Winelda.
