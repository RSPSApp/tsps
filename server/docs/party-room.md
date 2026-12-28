# Party Room (Falador)

Wiki: [Party Room](https://oldschool.runescape.wiki/w/Party_Room), [Party chest](https://oldschool.runescape.wiki/w/Party_chest),
[Party balloon](https://oldschool.runescape.wiki/w/Party_balloon). Code: `plugins/minigames/PartyRoom.plugin.js`,
`plugins/minigames/partyroom/` (`Room`, `Store`, `Knights`, `Npcs`, `Shouts`, `Stairs`), and the offer screen shared with Clan
Halls in `plugins/interface/partychest/`.

## What it does

- **Chest:** Open on the shut chest (loc 26193): the player plays `human_openchest` with sound 52, the next tick the
  loc becomes the open chest (2418) and the tick after the screen mounts. Deposit at the open one goes straight to the
  screen; Shut puts 26193 back. A player the chest refuses (an Ironman, or an
  unreadable chest file) is told so and the chest stays shut. Offer from the inventory, Confirm. Nothing comes out except through balloons and
  Party Pete's clearing.
  216 individual items: a stackable id counts once, anything else each.
- On a free world a new account can open the chest, but cannot offer items until it has over 20 hours of play time,
  10 quest points and a total level of 100, or has redeemed membership through a bond. Eligibility is checked again
  after the pending save flush and before the chest takes the offer.
- **Lever** (2421, 26194): pulling it plays the lever animations and sound 2400 and asks "Balloon Bonanza.",
  "Nightly Dance." or "No action."; the Bonanza then asks "Balloon Bonanza costs 1,000 coins." (Confirm/Cancel).
  200 balloons (locs 115-122, Burst, any of four rotations) fall on tiles a player can walk to from the chest inside a
  box around the room (x 3037-3054, y 3372-3384, the bounds RSProx 101126 and 105691 both show): four on the tick of the Confirm, then none to four a tick. The drop ends early if no landing
  tile is left free. The coins are taken once balloons are down, so a lever that drops none costs nothing. Balloons
  last two minutes and live in memory, so a restart clears them and keeps the chest.
- **Knight dance:** select Nightly Dance at the lever for 500 coins. Six shared knights dance and sing; the chest can be
  empty. A second request while they dance costs nothing, as does a failed spawn. The song and Talk-to line use the
  generated Knight (Falador Party Room) transcript. The matching cache names the knight's idle animation `partyroom_dance`.
- **Bar:** Megan and Lucy play their generated transcripts (`npc-dialogues.json`): one beer for 2 coins, taken and handed
  over only when the coins are there and the beer fits. Like the other pubs, the sale is `DialogueHandouts.plugin.js`;
  Megan is paid on her hand-out line, so a full bag refuses before "Megan has given you a beer." rather than after it.
  Megan's "Can you dance, Megan?" and Party Pete's "I wanna party!" play the cache's single `partyroom_dance`
  sequence (784, loops, 37 ticks), as live OSRS sends it in the captures `megan_dancing` and `party_pete_dancing`
  (8 December 2026): clicking Continue on the final line sends it on the next tick (Megan and the player both, tick 46;
  Pete alone with his chatbox closing, tick 22), and neither sends a sound. The city barmaids (Emily, Kaylee,
  Tina) answer "If there are high value items in the party room chest:" from the chest's Grand Exchange guide price (50,000
  free / 76,000 members), so their party-room line is only offered while there is a party in the chest.
- **Party Pete's clearing:** he "will also remove items from the chest that fall below a certain threshold of value" (Wiki:
  Party chest). Every 1,000 ticks he throws out each item whose whole amount in the chest, noted and plain together, is worth under 100 coins at its
  guide price; an item with no known price stays, and so does everything while balloons are falling or lying about.
- **Shouts:** while the chest holds that much, Falador's guards, bankers, three men (3109, 3264, 3265), Norman, Emily, Kaylee,
  Tina and the drunken man call out one of five lines over their heads ("Someone's having a big party!"), and once
  the lever is pulled one of five others ("Get to the party room NOW!"), until the last balloon is gone, whatever has left the chest by then. The lines are
  the overhead sections of each one's generated transcript, read at startup. Guards and bankers of other towns share the
  NPC ids, so only those standing in the city shout. Nothing goes to the chatbox. The drunken man (3263) also
  has two conversations about it, one before the lever and one after, instead of his usual one.
- **Stairs:** Climb-down on either spiral staircase at the room's south wall (24248, 24249) walks the player into the Old
  School Museum's upper gallery (3014,9951 or 3065,9951), and Leave on the museum's old passageway (31892) walks them
  back beside the same staircase (3038,3382 or 3053,3382). `Stairs.PartyRoom.js` walks both directions itself, so the
  museum's upper level stays open when the optional `Ladders` plugin is turned off. The plain Climb, which asks "Climb up or
  down the stairs?", and the museum's own staircase need that plugin.
- **The museum** ([Wiki](https://oldschool.runescape.wiki/w/Old_School_Museum)) is open on a free world, its lower level too
  ("now accessible to free-to-play players", 1 March 2023): two `f2p` zones in `world.json`, one per level, from the map's own
  walls. The staircase in its centre (47314 and 47315) joins the levels, a pair in `plugins/objects/data/climb-links.json`. In a
  league it is Asgarnia's (the page's `leagueRegion`), not the Wilderness's above its map squares.
- **Pop:** the player stamps (`human_stamp`); the next tick the balloon becomes its popped loc (id + 8, 123-130) with
  area sound 3252 (radius 12), and the tick after it is gone. A balloon being stamped can't be claimed twice. The item
  is decided on the popped tick. Chance per balloon is `0.5 * items / 216`
  (ours: the Wiki gives no formula), then a uniform item; a stackable gives uniform 1..all, anything else one. Ironmen
  pop, are told "As an Ironman, you cannot receive items from the balloons.", and take nothing. The drop belongs to
  whoever popped it and is seen by everyone: the Wiki's Ironman page bars receiving balloon items, and `Loot.Ironman`
  turns an Ironman away from anything another player owns. Others can take it.
- League task "Use the Falador Party room" fires on a successful Confirm.

## Not done / ours

- Ours: how cheap and how often for Party Pete's clearing of the chest. The Wiki gives neither, and no recording shows it.
- Ours: the chat line on opening the chest ("Whatever you put in stays there until a balloon takes it, but Party Pete clears out cheap items.").
  Neither the Wiki nor a recording gives one.
- Ours: how often Falador shouts. The Wiki has the words and the condition but no interval. Neither rsprox.net's nor rsprox.com's
  text search covers overhead lines, and the 305 recordings round Falador read on 24 December 2026 have none of the ten. Each NPC waits 22 to 57 ticks, about a town
  crier's captured spacing, and 11 to 28 while the balloons are about ("with even greater urgency when it is in
  progress"). An NPC in a talk or a fight with a player keeps quiet.
- The stairs' landing pairs come from the Shortest Path plugin's live-game transport table
  (`plugins/agent/data/transports.json`), not from an rsprox capture; the map cannot derive them because the museum is a
  separate map area.
- On the museum's lower level, "Peer-into" on the four displays (Tombs of Amascut, Prifddinas, A Kingdom Divided,
  Darkmeyer) should play a cutscene each (Wiki). They do nothing yet, nor do the vampyric statue and the apple basket.
- The six knight positions and four-tick song cadence follow the Near-Reality reference, not a live OSRS capture; the
  existing map control finds blocked tiles there but does not establish the tabletop or exact retail positions. Pete's
  final line is played when he is nearby. No client rendering or live timing was verified.
- The F2P membership exception currently recognises the server's persisted bond-redemption history; no other source of
  membership purchase history was found, so externally granted membership is not represented by this check.
- Ironmen cannot donate (ours: the Wiki is silent and may allow it; Clan Halls have no such rule).
- Ours: the odds, one drop at a time, the refusals (still falling, empty chest, not enough coins), the dance's
  "Nightly Dance costs 500 coins." prompt, shutting the chest (`human_closechest`, "You shut the chest."), and the tick
  on which a popped balloon's item appears.
- The record of a deposit is keyed by the lower-cased username; a rename between a crash and the next login would miss it.
- Evidence: the cache (gameval names for the locs and animations), RSProx 4001, 349, 3237 (open chest at
  3054,3376,0; Pete walking) and 101126 (rev 227, a Leagues ironman's own drop: chest, lever, prompts, 148 balloons
  over 68 ticks until the player left, one burst), and the live captures `megan_dancing` (tick 45 sends "Dance with me
  Megan!", tick 46 both get `partyroom_dance` and the chatbox closes) and `party_pete_dancing` (tick 21 the player's
  line is clicked, tick 22 Pete gets `partyroom_dance` and the chatbox closes). The drop capture is one run only; the
  drop's total and pace after tick 68 are not shown.

## How a deposit stays safe

The chest file `data/saves/party-room.json` (`party-room.<profile>.json` on a league world, chosen when first used
because the league plugin sets the world's profile after this one registers) is the commit point.

1. An offer is saved in the player's save (`partyroom:chest-offer`: items and a random id) beside every change.
2. Confirm marks the offer pending, saves the player, and waits for the save to reach the disk (`flush`).
3. In one step with nothing awaited: the offer is checked again (same id, unchanged, still pending, screen still up),
   the capacity re-read, the chest file written (temp file, fsync, rename), and only then memory updated.
4. While pending, offering, taking back and reopening are refused; closing or logging out leaves the items in the saved offer.
5. At login a saved offer is judged by the chest: if the chest recorded its id, the items are in the chest and the offer is
   dropped (the record goes only after the cleared save is on the disk); otherwise they are returned. If the chest file
   can't be read the offer is kept, neither returned nor dropped, and opening the chest settles it first, so a file that
   reads again can't be written over a held offer.
6. A chest file that can't be read is copied to `.corrupt-<time>` and never overwritten; deposits and pops are refused.

Known limits:
- SQLite runs WAL with `synchronous=NORMAL`. After a power cut a save that `flush` reported can be lost while the chest
  file (fsynced) survives: the save then has the items and no offer, the chest has them too, and they are doubled. A
  narrow risk of the backend; its settings are not changed here.
- Rolling a character back (SaveHistory) past a deposit also doubles the items: the chest keeps them.
- `flush` fails for any player's failed write; deposits are refused with a neutral message and the log names the account.
- A pop writes the chest, then registers the ground item: a crash between loses the item, never doubles it.
