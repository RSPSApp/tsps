# Spirit trees and Magic Mushtrees

Two travel networks where an interface picks the destination, played as live OSRS does them (the [rsprox capture database](https://rsprox.net/database), rev 224–238), with requirements from the OSRS Wiki.

## Spirit trees

`server/plugins/world/SpiritTrees.plugin.js`, with the trees in `server/plugins/world/data/spirit-trees.json`.

**Travel** on a spirit tree opens the menu interface (187) in the main modal:
- **The packets:** `toplevel_mainmodal_open`, then the menu script (217) with "Spirit Tree Locations" and the trees joined by `|`, ending with Cancel, then pause-button events on 187:3, slots 0–512. The 14 destinations use slots 0–13 and Cancel uses 14.
- **Order:** the trees come in the game's order: Tree Gnome Village, Gnome Stronghold, Battlefield of Khazard, Grand Exchange, Feldip Hills, Prifddinas, Port Sarim, Etceteria, Brimhaven, Hosidius, Farming Guild, Your house, Poison Waste, Laguna Aurorae.
- **Greyed** (`<col=5f5f5f>`): trees the player can't travel to now. That's a farming patch without a grown, checked spirit tree; a missing requirement; and a house with no spirit tree built (or no house).

Closing the menu, or choosing from it, runs `chatdefault_restoreinput` (2158), as the game does; without it the chatbox can't be typed in afterwards. Other content opens the same interface (187) for its own lists, and most of it relies on this plugin for the script: it also runs when one of those lists closes, is picked from or gives way to another window. The Magic Mushtrees' interface does the same.

[World 504, revision 243](https://rsprox.com/recordings/80a088344f3443b8a83f25b6a623ee8d/?from=29813&to=29827#t29815) shows the menu at 29815, busy (12393) at 29816, slot 2 at 29821, the Battlefield landing at 29823, the second box at 29824 and busy clearing with the box at 29827. The server holds its own busy write through both boxes. A replacement busy write belongs to its new owner.

[World 409, revision 243](https://rsprox.com/recordings/463f53360f3d42ab8ae2afa330a0ff2c/?from=15786&to=15799#t15786) shows the same menu and busy timing, slot 1 at 15791, the Stronghold landing at 15793 and a later second box at 15795. Both moves reset the reach, camera and minimap. The server uses the minimap state varbit (6719) and leaves newer writes alone. Neither window establishes a travel sound, graphic or screen fade.

The list and dialogue replies belong to the window on which they were queued. Movement, death or logout ends pending travel without undoing an already completed landing. A server stop ends neither the list nor the trip, because it may still be called off: the tick in which a `::gameUpdate` countdown runs out is finished whole, trip included, and play goes on from there. A stop that completes saves the player at the tree they left or, once landed, at the one they reached. A level gained meanwhile is announced once the greeting, the list or the trip is over, because its box would close the list. Another box in its place ends a greeting, and another window in its place ends a list. A window or prompt opened beside either leaves it up. Once the player reaches for the tree they land whatever window opens or closes, and the second box is left out if something took the first one's place. The fairy mushroom's list stays up through a walk already under way. An item that holds the player for a few ticks (a bullroarer, a dossier) ends neither the list nor the trip. Access is checked again at selection and before landing. If a boost ran out or a patch was dug up during the reach, the tree says "You cannot travel to that land at this time." (its line for a greyed tree; not captured at this moment), and the fairy mushroom gives the same line in chat. These interruption rules are server safeguards.

**Choosing a tree** (the slot comes back as the pause button's sub):
1. **At once:** the menu closes, and "You place your hands on the dry tough bark of the spirit tree, and feel a surge of energy run through your veins." comes as a message-box chat line and in an objectbox without a button, beside `spirit_tree_dummy` (item 6063, zoom 400). The player reaches for the tree (animation 828).
2. **Two ticks later:** they stand by the other tree. The box stays up.
3. **A tick after that:** the same chat line, and the box again with "Click here to continue" (pause button on 193:0), which closes it. The player can't walk between the choice and this box. The server keeps a fixed one-tick delay. In 33 normal-world 187 menus the delay was one tick six times, two ticks 23 times, three ticks three times and four ticks once ([world 562](https://rsprox.com/recordings/487190ed45e44d30b9aa31161ddb0312/?from=3652&to=3666#t3658), landing 3658 and map completion and box 3662).

`spirit_tree_previous` (varbit 20252) holds the last tree chosen, as its menu slot plus one (0 before the first trip). It's sent with each choice and again on login.

**The tree speaks** (with its chathead) instead when:
- the choice is greyed: "You cannot travel to that land at this time.";
- it's the tree the player is at: "You're already here.".

**Talk-to:** the tree says "Hello gnome friend. Where would you like to go?" (captured), then the menu opens.

**Which version of a tree shows** (the cache picks it from the player's quest progress; only the Travel version has Travel):
- **Tree Gnome Village's tree:** `bolren_got_orbs` (varbit 598) at 2. Tree Gnome Village now sends it: 1 once the first orb is back, 2 once complete, on login and whenever its stage changes (QuestRuntime's `quest:stage-changed`).
- **The Grand Exchange, Battlefield, Feldip Hills, Prifddinas and Laguna Aurorae trees:** Tree Gnome Village's varp (111) at 9.
- **The Gnome Stronghold's tree:** The Grand Tree's varp (150) at 160.
- **The Poison Waste tree:** The Path of Glouphrie's varbit (15288), which its quest plugin sends. Talk-to also opens the menu. It's named "Spirit Tree", like the farming patches, and is taken only at its own tile.

**Last-destination** goes straight to the last tree travelled to. The first time, the tree says "This once, you will have to tell me where you wish to go, for I do not yet know where to take you back." and the menu opens.

**Landing tiles:**
- **Captured** for Tree Gnome Village, the Gnome Stronghold, the Battlefield, the Grand Exchange, Feldip Hills, Prifddinas and Port Sarim.
- **Not captured:** Poison Waste and Laguna Aurorae land beside the tree, on a walkable tile. The other grown trees land beside their patch, as Farming placed them before.

**Requirements** (Wiki):
- **The network:** Tree Gnome Village.
- **Leaving the Gnome Stronghold's tree:** The Grand Tree.
- **Prifddinas:** Song of the Elves.
- **Poison Waste:** The Path of Glouphrie, from the crystal chime healing Incomitatus (stage 38; Wiki: Spirit Tree (Incomitatus)) rather than its completion.
- **Laguna Aurorae:** Pandemonium, 58 Sailing and having moored there at least once.
- **The Farming Guild:** 85 current Farming, including temporary boosts ([Wiki revision 15402282](https://oldschool.runescape.wiki/w/Spirit_tree?oldid=15402282)).

Legacy saves without mooring history do not prove a previous moor, even when their last dock is Laguna Aurorae. Those players need to moor again; boarding or recovering a boat does not establish the visit.

Quests this server doesn't have don't block, as elsewhere. Quest varps are sent again on login (QuestRuntime), or after a relog the client would show the trees without Travel.

**Player-grown trees:**
- **Travel on a grown tree:** Farming opens the same menu (`spirit-trees:open`).
- **Which trees are grown:** SpiritTrees asks Farming (`spirit-trees:grown`) for the spirit tree patches the player has grown and checked.

**Your house** (captured, rev 224–237):
- **The label** names where the house stands: "Your house (Yanille)". It's offered once a Spirit tree or Spiritual fairy tree is built in the house, and greyed otherwise ("<col=5f5f5f>Your house (Rellekka)</col>"). A player with no house sees a greyed "Your house". SpiritTrees asks Construction for all of this (`construction:spirit-tree`: `owns`, `location`, `built`).
- **Choosing it:** the same bark message and reach. Two ticks later the box closes, with no second box, and Construction takes over (`construction:spirit-tree-travel`): the house loads as a house teleport does, with its loading screen and jingle and the house's default building mode. The player stands on the tile east of the tree's footprint, and the loading screen lifts two ticks after that. The trip is reported as a `teleport:landed`, as the other trees' trips are.
- **Last-destination** takes them back to the house after a trip there.
- **The Fairy's Flight relic's** spirit tree list still leaves the house out (it lists fixed tiles only).
- **Not captured:** choosing it while already inside the house (it reloads the house beside the tree), and the landing in a rotated superior garden (always east of the tree).

Before this, the plugin listened for "Spirit Tree", the farming patch's name. The permanent trees are named "Spirit tree", so their Travel did nothing, and the network was a chatbox list.

## Magic Mushtrees

Fossil Island's Mycelium Transportation System: `server/plugins/world/MagicMushtrees.plugin.js`, with the four trees in `server/plugins/world/data/magic-mushtrees.json`.

**Use** unlocks that tree for the player (persisted in `magic-mushtrees:discovered`) and opens `fossil_mushtrees` (608) in the main modal (`toplevel_mainmodal_open` 2524). Each discovered tree shows its name (`"<col=8f8f8f>2.</col> Verdant Valley"`, `"<col=8f8f8f>4.</col> Mushroom Meadow"`) and each undiscovered tree shows `"<col=8f8f8f>N.</col> Not yet found"` ([80a08834](https://rsprox.com/recordings/80a088344f3443b8a83f25b6a623ee8d/?from=9966&to=9977#t9967), [fbaa54ea](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=1052&to=1063#t1053), [832babad](https://rsprox.com/recordings/832babad1e2b4c2d95c87d16d32050e7/?from=1346&to=1356#t1347), rev 243 normal worlds). One tick after the menu opens, varbit `busy` (12393) becomes 1 and stays 1 across the crawl until fade-in (or clears when the menu closes without travelling, unless another busy holder owns it). Its buttons (608:4, 8, 12, 16) come back as pause buttons.

A queued choice applies only to its original map. A new movement hold, a forced step or pending logout stops a pending trip. Cleanup preserves a later busy write, even another 1. These are server safeguards.

**Server timing from crawl start**, with a free fade slot. A foreign overlay keeps its mount and message.

| Tick | What happens |
| ---: | --- |
| 0 | The player faces the mushtree, crawls in (animation 844), restores chat input (script 2158), plays sound 2266, clears `fade_overlay:message` (174:4 `""`), opens `fade_overlay` (174) with script 948 `[0, 255, 0, 0, 50]`, and closes interface 608 (`busy` stays 1). |
| 3 | They move to the destination mushtree's landing tile and reset animation (`-1`). |
| 4 | Movement unlocks, varbit `busy` (12393) clears to 0 (if no other busy holder owns it), animation resets (`-1`), `174:4` clears `""`, and the screen fades back in (script 948 `[0, 0, 0, 255, 50]`). |
| 6 | The plugin closes its own `fade_overlay` mount in `overlay_atmosphere` (161:1). |

The server fixes fade-in and close at +4/+6, as in [80a08834](https://rsprox.com/recordings/80a088344f3443b8a83f25b6a623ee8d/?from=9966&to=9977#t9971). In [fbaa54ea](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3/?from=1052&to=1063#t1057) the pause arrives at t1056, the crawl starts at t1057 and the move follows at t1060.

Live also shows +5/+7 (7ee001a1 t11108/11113/11115, ce5ed824 t8930/8935/8937, bd8de610 t3393/3398/3400) and +6/+8 (06d830d6 t795/801/803, 39bcd91e t7460/7466/7468). Map completion occurs at +4, +4, +5, +6 and +5 respectively. The deciding condition is unknown.

In 80a08834, t9967 includes sized facing. After each fade script at t9971 and t9975 the capture hides 303:5 and runs 2249 on 303:1. The server aims at the centre of the 2 by 2 footprint on Use, faces the anchor on choice and drops that target on landing. This translates the sized target to an angle. Each owned fade asks BossHud to clear the display. A later HUD, a replacement mount or a disabled listener is left alone. The plugin omits the surrounding refreshes (camera, minimap, PvP, combat, account and 5931 twice at t9974, 4517/4518 and ambient stop at t9975, 3954 at t9976). Region rebuild, music, inventory, energy and clock traffic in this window do not establish plugin output.

Choosing the tree the player is at: `"You are already at that Magic Mushtree."` (confirmed in rsprox.net search hit 3034, rev 231). Choosing an undiscovered tree refuses without travelling; the refusal line (`"You haven't discovered that Magic Mushtree yet."`) is calibrated (no public recording clicks an undiscovered button).

**Destinations** (server landings)

| Tree | Loc (rev 243) | Lands at |
| --- | --- | --- |
| House on the Hill | 30920 at (3764, 3880, 1) | (3764, 3879, 1) |
| Verdant Valley | 30924 at (3758, 3756, 0) | (3760, 3758, 0) |
| Sticky Swamp | 30924 at (3677, 3755, 0) | (3676, 3755, 0) |
| Mushroom Meadow | 30924 at (3674, 3871, 0) | (3676, 3871, 0) |

The scanned rev 242–243 normal-world opens show Mushroom Meadow to Verdant Valley. The other landings, first discovery, refusal clicks and interruptions remain unverified in those windows.

While the menu is open, a replacement modal, dialogue or input prompt retires the menu and preserves the replacement. During the crawl, death, teleport, forced movement, instance changes, logout or shutdown stop pending work. Moving away before +3 prevents the landing. Cleanup after landing leaves the move in place. These are defensive server rules.
