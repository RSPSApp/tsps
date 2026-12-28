# Ironman modes

Ironman, Ultimate Ironman, Hardcore Ironman and Group Ironman as **account types**: per player, on a normal world, as in OSRS.
- **Plugin:** `server/plugins/modes/Ironman.plugin.js`, with one unit per area in `server/plugins/modes/ironman/`.
- **Data:** `server/plugins/modes/data/ironman.json`.

Group Ironman's groups are Grouping's (`server/docs/grouping.md`), its shared storage is
`GroupStorage.plugin.js` (`server/docs/group-storage.md`), and its own rules (The Node, forming,
Hardcore lives, Unranked, prestige, wealth caps, the Group Ironman tab) are
`GroupIronman.plugin.js` (`server/docs/group-ironman.md`).

## Setting a mode

**In game**, as captured on Tutorial Island (`server/plugins/modes/ironman/Setup.Ironman.js`):
- **The Ironman tutor (Paul)** on Tutorial Island: "I'd like to change my Ironman mode." opens the setup interface (`ironman_setup` 890, after varps 263=0, 264=1, 266=1). The mode buttons are None 21, IM 22, UIM 23, HCIM 24 and the group modes 25-27, in the order its script 519 lays them out (modes 0-6). Group, Hardcore Group and Unranked Group Ironman (25, 26, 27) are chosen like the others. None asks "Would you like to stop being a <mode>?" instead (ours). Closing the setup without choosing (the last one, after the PIN message reopens it) plays his next line, "Make sure you've got your Ironman settings all sorted before you leave Tutorial Island. Some things can't be changed later." (rsprox 241/900087, tick 864); after a choice whose message does not reopen the setup, he says nothing more (unrecorded).
- **Group and Hardcore Group Ironman only on the island** (Wiki: they are chosen before Tutorial Island ends): Adam answers such a choice with "Group Ironman can only be chosen on Tutorial Island." *(ours)*. Unranked Group Ironman can be chosen later, at the Ironman tutor in Lumbridge, and takes effect after 7 days (`server/docs/group-ironman.md`). A Group Ironman can still go down to None. While in a group, no change into or out of Group Ironman: "Leave your group first." (Grouping answers `ironman:change-mode`).
- **Confirming:** a mode button opens the confirmation (`popupoverlay` 289 in `890:29`, script 4212). The answer comes back as the count dialog: 1 Proceed, 0 Cancel. With no bank PIN yet, choosing a new mode uses the captured popup ("To play as an Ironman, you'll need to set a PIN… Would you like to set a PIN now?"): Proceed asks BankPin to set one (`bank-pin:setup`), the keypad is entered twice, the PIN is stored active at once (not the Banker settings' 7-day pending delay), then the mode is set and `ironman_downgradepermitted` (1776) = 1, and the captured line "Your Ironman mode has been updated, and your new PIN is now in effect." shows; its Continue opens the setup again on the same tick (rsprox 241/900087, ticks 857-859), except for a requester waiting on the setup's close (`onClosed`: the tutorial-off first choice and the tutorial skip), which was already told. Cancel, Exit or a mismatch leaves the mode unchanged and returns to the setup interface. A choice that does not set a PIN (leaving Ironman mode, a downgrade, or an account whose PIN exists) uses our "Would you like to become a …?" confirmation and "Your Ironman mode has been updated."
- **Already chosen:** "Your mode is already Hardcore Ironman." (captured).
- **Adam in Lumbridge** (311): a Group Ironman never becomes a solo Ironman there ("A Group Ironman can never become a solo Ironman." *(ours)*); leaving Group Ironman is by leaving the group. Otherwise his transcript's setup only allows downgrades, as the tutor explains (Hardcore or Ultimate to Ironman, Ironman to none). His "Armour" option hands out the mode's helm, platebody and platelegs (plus bracers for a Group Ironman, the Wiki's Group Ironman armour set; for a Group Ironman the set comes from Group Ironman, `ironman:armour` { player, items }: the mode's own set, Unranked's "(unranked)" one, with the platebody numbered for the group's size): "There you go. Wear it with pride." (captured), or "You're not an Ironman. This armour is only for them." (captured).
- **A world with Tutorial Island off** *(ours)* (`server/plugins/modes/ironman/Onboarding.Ironman.js`): OSRS offers the choice only at the end of Tutorial Island and never later (Wiki: Ironman Mode), so without the island a new character would have no chance to pick a mode. A brand-new account (no save yet, mode None, not a bot) on a world where `tutorial:availability` is false gets the saved attribute `ironman:initial-setup-pending`.
  - **When:** once the character designer closes, the tutor's setup (890) opens with every mode on offer (`upgrades: true, initial: true`), not Adam's downgrade-only one.
  - **Until it's chosen:** world input (`player:world-input`) is held, and a relog reopens the setup after the welcome screen. Disconnecting doesn't choose None.
  - **Done:** the attribute clears when the setup closes, whatever replaced it or if None was picked (None closes with no popup). It also clears on any login where the tutorial is available or the mode isn't None, and on `account:skip-onboarding` (test accounts, such as the agent MCP's).
  - **Proceed** still checks the mode hasn't changed meanwhile and asks `ironman:change-mode` again, so a league character's veto holds.
- **Other plugins** ask a player's mode with the custom event `ironman:mode` `{ player }`, which fills in `mode` and `label`. They open the setup with `ironman:open-setup` `{ player, upgrades }`, set a mode with `ironman:set-mode` `{ player, mode }` (a league character is always an Ironman, `server/docs/leagues.md`), and may refuse a setup choice: it asks `ironman:change-mode` `{ player, from, to, allowed, reason }` first, and `allowed: false` stops it with the reason. Opening the setup at all first asks `ironman:can-open-setup` `{ player, allowed, reason }`: refused, it stays shut (Hardcore Worlds have no Ironmen) and a setup the player asked for says the reason.
- **BankPin** answers `bank-pin:status` `{ player, set }` and the active setup request `bank-pin:setup` `{ player, title?, done?, cancelled?, handled }`: the keypad is entered twice, `done(pin)` runs once the PIN is active, and closing or mismatching calls `cancelled()`.

**Admin command** (administrator and up):

```
::ironman                show your mode
::ironman <mode>         set yours
::ironman <mode> <name>  set an online player's
::ironman unlock <name>  remove an online player's lock and keep their current mode
```

`<mode>` is `none`, `ironman`, `ultimate`, `hardcore`, `group`, `group-hardcore` or `group-unranked`.

Setting a mode updates the client at once: the `ironman` varbit and the chat icon. It's saved as the attribute `ironman:mode`.
Unlocking also refreshes the downgrade controls and queues a save. A locked account
needs this separate command before an administrator can set a different mode.

## What the client is told

- **The `ironman` varbit (1777):** 0 none, 1 Ironman, 2 Ultimate Ironman, 3 Hardcore Ironman, 4 Group Ironman, 5 Hardcore Group Ironman, 6 Unranked Group Ironman, as the cache's enum 859 names them, and the account summary shows "Your mode:" from it. It's sent on login and whenever the mode changes.
- **`bank_chest_access` (13677):** 2 for any of the three Group Ironman modes, which turns the bank-side stools into the Group storage chests; 1 for a Deadman character, which shows the Deadman chests (docs/deadman-mode-preparation.md); 0 otherwise.
- **`ironman_downgradepermitted` (1776):** 0 for a locked mode and 1 for an unlocked solo Ironman mode. The server sends it on login and when a lock changes.
- **A fallen Hardcore Ironman:** `ironman_hardcore_dead` (5403) = 1, `ironman_downgradepermitted` (1776) = 1, and `ironman_hardcore_downgradedate` (5405) = the day of the death, counted from 27 February 2002. All three as in the rsprox captures, where the varbits appear together.
- **The chat icon:** Ironman 2, Ultimate 3, Hardcore 10, Group Ironman 41, Hardcore Group 42, Unranked Group 43 (mod icons; the cache's `mod_icons` frames 41, 42 and 43 are the Group, Hardcore Group and Unranked Group helms, with blue, red and green trim; 41 checked in game).
  - StaffCrowns sets it: a staff crown first, otherwise the account's icon, which content answers through the custom event `account:chat-icon`.
  - `account:refresh-chat-icons` recomputes it.
  - The game sends these numbers with the chat line, so they're not in a cache table. Check them in game.

## The rules

Each rule comes from the rsprox capture database (https://rsprox.net/database) or the OSRS Wiki. A message marked *ours* hasn't been recorded or documented, and is meant to be replaced when someone records it. On 13 November 2026 the rsprox database had none of them (every recording with an Ironman message is a standard Ironman's, none a Group Ironman's). A rule for every mode says "As an Ironman" to each of them, as the cache's own lines tell Group and Ultimate Ironmen (`raids_storage_side_warning`).

| Rule | Modes | Message |
| --- | --- | --- |
| No trading with players, either way | all | "You are an Ironman. You stand alone." (captured); to someone asking an Ironman: "*name* is an Ironman. He/She stands alone." (captured) |
| No picking up items other players own (their drops and kills, also once public; unowned spawns are fine). Stacks from different owners never merge, so a public stack cannot absorb someone else's drop | all | "You're an Ironman, so you can't take items that other players have dropped." (captured) |
| No laying a Hunter trap that another player left on the ground: the pickup rule above decides that too *(ours for traps; captured for lighting logs, [firemaking.md](firemaking.md))* | all | the pickup line above |
| No items from the Falador Party Room balloons (Wiki: Party chest, Party balloon): a pop takes nothing from the chest, and a drop another player popped is theirs (owned), so the pickup rule above applies. Ironmen cannot donate to the chest either (ours) | all | "As an Ironman, you stand alone." (donating, ours) |
| No drop from a kill another player damaged in the last 60 seconds (the same damage record that decides the killer; 0-damage hits aren't recorded). Group-boss rewards are exempt (Wiki: Ironman Mode): Tempoross, Wintertodt and Zalcano; Callisto, Venenatis and Vet'ion (their singles variants follow the same code path here *(ours; the Wiki names only the multicombat bosses)*); Chambers of Xeric, Theatre of Blood and Tombs of Amascut; The Hueycoatl; Moons of Peril; Nex; The Nightmare; the Forinthry Surge from Revenant maledictus (only the top damager is eligible, and an Ironman who isn't gets no blighted supplies either); Royal Titans; and Yama (solo-only here; a duo will need its own `ironman:shared-kill-keeps` answer). Each content plugin emits each player's share as their own roll or grants it directly; Zalcano, Nex, The Nightmare, The Hueycoatl and Royal Titans answer `ironman:shared-kill-keeps` to keep individual rolls through the shared-kill filter. The Chaos Temple's zombie pirates are not exempt but shared: an Ironman's drops are in proportion to their part of the players' damage, rounded down, so a drop of one item goes (Wiki: Zombie pirate, 28 January 2026: "the loot obtained will be proportional to the damage dealt"); the line is shown when nothing is left. *Ours:* only the Ironman with the most damage gets them, the loot being the top damager's as for any kill. No source says what an Ironman with less damage gets; closest is the [Game Jam VII post](https://oldschool.runescape.wiki/w/Update:Game_Jam_VII?oldid=15403902) of 10 February 2026, which would give Ironmen revenant loot "so long as they did the most damage", as from other Wilderness bosses "(and now the Zombie Pirates)". The members of an Ironman group count together, for the share and for who did the most: with 15 damage each, two mates are ahead of an outsider with 20. The mate with the most damage then gets the loot, in proportion to the group's damage; the kill itself (Slayer, kill counts) stays with whoever did the most alone (ours; no source says how a group counts). Scurrius is not an exception: his handler keeps only the MVP's medium clue (Wiki: Scurrius). | all | "As an Ironman, you don't get loot if other players helped you kill the monster." (captured) |
| A Slayer kill another player helped with still counts for the task, for half its Slayer experience at most, even with the most damage and the last attack (rsprox 1104 ticks 22645 and 22930, 1144 tick 7732; eleven more in 91, 96, 550, 555, 1768 and 1788) | all | none |
| A warning when attacking an npc another player damaged (once per npc) | all | "As an Ironman, you might not receive kill-credit for this monster." (captured) |
| Loot from a player an Ironman kills is the fallen player's (Wiki: Ironmen can't take PvP loot) | all | none |
| No combat experience from fighting players (Wiki); a Group Ironman gets an eighth of it (Wiki, Group Ironman Mode: Combat) | all | none |
| No entering another player's house (Wiki); own house remains available | all | Existing house-unavailable message *(ours)* |
| Shops sell only their own stock, never what players sold to them (Wiki) | all | "As an Ironman, you can only buy the shop's own stock." *(ours)* |
| Grand Exchange: only single-bond buy offers (Wiki); no sales or other purchases | all | "As an Ironman, you can only buy one bond per Grand Exchange offer." *(ours)* |
| No presets: this server's PvP loadouts hand out items. Covers `::presets`, the interface, and the automatic opening after a death, which is skipped quietly | all | "As an Ironman, you cannot use presets." *(ours)* |
| No staking in the Duel Arena; a free duel is still allowed (Wiki: Ironmen can't stake) | all | "As an Ironman, you cannot take part in a staked duel." *(ours)* |
| No bank (the Ironman tutor, captured) | Ultimate | "As an Ultimate Ironman, you cannot use the bank." *(ours)* |
| What content sends to the bank isn't sent: Peer the Seer's bank spell leaves them their items, the Fishing Trawler's net gives them what fits in the inventory and keeps the rest *(ours)*, and Advisor Ghrim collects nothing (Wiki, Ultimate Ironman Mode: no resources from Managing Miscellania) | Ultimate | the bank's line above; the net's own *(ours)* |
| Bank-all and its like do nothing: the raids' (and the Chambers' storage unit outside), Moons of Peril, Fortis Colosseum and Doom reward chests, herb boxes and seed packs, drift nets, the tip jar and a crewmate's Bank-cargo. The things stay where they are and can still be taken *(ours; the Wiki says only that they can't use a bank)* | Ultimate | the bank's line above |
| What a full inventory sends to the bank lies at their feet: abyssal pearls, a bounty task's coins, a pet rock left on a pressure pad, the weapon the Blue Moon froze (which waits for the login instead if they are leaving the world). The Fractured Archive's unclaimed rewards go to the inventory, and the rest waits for room. What a save would bank for want of room comes back at the login: what they gained in one of Pete Kayer's challenges, or a raw chompy left roasting. The tutorial's 25 coins are in hand *(ours)* | Ultimate | the bank's line above; none for the tutorial's coins or as a save is made, and at the login only what doesn't fit is told: "Your inventory is full, so some of your items have been placed on the ground." |
| No Seed Vault access ([Jagex update](https://oldschool.runescape.wiki/w/Update%3AThe_Seed_Vault)) | Ultimate | no Vault-specific line |
| All items dropped on death, none kept (the Ironman tutor, captured) | Ultimate | none |
| A death in an instance or a God Wars boss room drops the items just outside it, where another player's grave would stand (Wiki, Ultimate Ironman Mode and Items Kept on Death); the spots are in [gravestones.md](gravestones.md#deaths-in-an-instance) | Ultimate | none |
| One life: a dangerous death makes them a standard Ironman; a safe death (a minigame) doesn't. The Gauntlet and every raid but the Chambers of Xeric are dangerous. Heard on `player:died`, which every death reaches whichever plugin takes the respawn | Hardcore | "You have fallen as a Hardcore Ironman, your Hardcore status has been revoked." (Wiki) |
| Every rule above, except with the members of their own group (a member in their leaving period included): they trade freely, pick up each other's items, keep the drop of a kill only group mates helped with, get no kill-credit warning for a group mate's damage, can loot a group mate they kill in the Wilderness, and can enter a group mate's house, also by Teleport to House's Group options (Wiki, Group Ironman Mode). An outsider's help still means no loot | Group | to an outsider: "*name* is a Group Ironman. He/She/They can only trade members of their group." (Wiki); to the Group Ironman: "You are a Group Ironman. You can only trade members of your group." *(ours)*. The Ironman tutor says the same rule: "Group Ironmen have the same restrictions as regular Ironmen except you can trade your items with each other!" (rsprox 3178, rev 232, tick 164) |

Content that puts things in a player's bank asks `Bank.takesDeliveries(player)` first. It asks as a deposit box does: a Bank PIN not yet entered doesn't matter.

**Item-on-player:** the only hand-off that actually moves an item into the target's inventory
is a bond (`Bonds.plugin.js`), and the Wiki lets Ironmen give and receive bonds; Shield of
Arrav's half certificates are the other hand-off the Wiki exempts. Both are left alone, and no
other item-on-player route transfers an item (Castle Wars bandages and Hunter butterflies aid,
they don't give one), so there is nothing else to refuse.

## How it hooks in

Existing hooks:
- `onTradeRequest` (the trade request) and `onCanTrade` (the trade window itself, so a mode
  set mid-trade or a trade started directly still closes)
- `onGroundItemPickup`
- `onCanAttack`
- `onPlayerDeathItemDrop`
- `onCanGainExperience`
- `onCanBank`
- `onShouldKeepItemOnDeath`
- `player:died` (a custom event: every death)

Generic additions for these rules:
- **The npc death event** carries `damagers`: every player who damaged the npc, recorded before the killer is chosen. NpcDrops passes them into `npc-drops:roll`. A shared roll asks `ironman:shared-kill-keeps` `{ player, npc, npcId, drops, helpers, keep }` so content can keep the Ironman's own share (`helpers`: the others who damaged it, group mates left out; the listener may change `drops` and pushes the item ids to keep), and `ironman:top-damager` `{ entries, player }` answers whose loot a kill is with the members of an Ironman group counted together (the Chaos Temple's zombie pirates); Tempoross, Wintertodt, the raids, Moons of Peril, the Wilderness bosses and Revenant maledictus grant each player's share outside the shared filter instead.
- **The player death events** carry `itemsLost`: whether the death itself took items. `player:died` also carries `area`, the area the death began in, and whether the death counts: `dangerous` for a Hardcore Ironman, `groupDangerous` for a Hardcore group and on a Hardcore World.
- **Which deaths are dangerous:** those that lose items, unless their content answers `player:death-dangerous` `{ player, killer, itemsLost, dangerous, groupDangerous }`. The Gauntlet, the Theatre of Blood (Entry Mode too), the Tombs of Amascut and the Fractured Archive keep the items off the ground and take them themselves, and set `dangerous`, as do The Blood Moon Rises' theatre rooms; that quest's Sotfa Forest, Wyrd and last Drakan fights call the death off and wake the player at a checkpoint, and send `player:died` themselves as a dangerous one (`Death.TheBloodMoonRises.js`); Lunar Diplomacy's Dream World, the Fishing Trawler (whose grave stays), a random event's stay and Koschei's first three forms are safe for a Hardcore Ironman but set `groupDangerous`. The other places that count for a Hardcore group and a Hardcore World alone are one list (`server/docs/group-ironman.md`).
- **A death belongs to where it began:** it takes five ticks, and an activity may end or begin meanwhile (the trawler reaches port, a game starts). So `PlayerDeathTask` settles the area, whether items are lost (`onShouldDropItemsOnDeath`) and whom it is dangerous to (`player:death-dangerous`) as the killing blow lands, once, and `player:died` carries them.
- **Logouts that are deaths:** `player:died-away` `{ player, dangerous, groupDangerous, id }`, emitted at the next login, wherever that is, by content where the Wiki counts leaving a fight as a death: the [Theatre of Blood](theatre-of-blood.md) and the [Tombs of Amascut](tombs-of-amascut.md). The Hardcore rules hear it as they do `player:died`; nothing else of a death happens. `id` is the logout's own: an older save of the character tells the same logout again, so a group's record keeps every one it paid for, and a Hardcore World every one chosen over. The Gauntlet, the Fractured Archive and the Chambers of Xeric have no such rule. Only the player's own logout or lost connection counts, not a kick, an update or an error on the server (`Player.wasRemovedByServer`), and a server stop saves players without logging them out.
- **Presets** ask `presets:account-barred` `{ player, barred, message }` (the account may never use
  presets: an Ironman answers here), then `presets:can-use` `{ player, allow, message }` (not where
  the player stands), before opening or applying one. PvP mode hands out its preset prayers only to
  an account that is not barred, so an Ironman (every league character) earns them.
- **`ShopManager`** asks `shop:buy-limit` `{ player, shopId, itemId, available, original, limit, message }` before a purchase.
- **The Grand Exchange** emits `ge:offer-confirmed` `{ player, itemId, sell, quantity, accepted }` before escrow; Ironman restrictions can veto the offer. Collecting to a bank checks `onCanBank` first, including locked PIN, duel and Nightmare Zone restrictions. The collection box does not open a PIN keypad; enter the PIN elsewhere before banking a collection.
- **The Duel Arena** asks `duelarena:can-stake` `{ player, session, allow, message }` before an
  item is offered and, whenever a staked duel is accepted, for both players, so a mode change
  between the two final confirmations still refuses it.

## Not done yet

- **Group Ironman:** group storage unlocks beyond 80 spaces, Teleport to House's group options, and the rest listed in `server/docs/group-ironman.md`.
- **Bonds:** Ironmen can buy a single bond per offer through the existing Grand Exchange screen; the OSRS Ironman-specific presentation is not yet implemented.
- **Other limits:**
  - Nightmare Zone group dreams;
  - Yama's group (duo) case: Yama is solo-only here, so a duo will need its own `ironman:shared-kill-keeps` answer;
  - other Ultimate storage limits (looting bag on PvP worlds, the POH costume room…).
