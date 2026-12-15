# Player SDK API reference

> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;
> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.
> How the SDK works, and what each layer is for: [docs/player-sdk.md](../../docs/player-sdk.md).

- `actions.*` are whole actions. They return `{ success, message, reason? }` with what happened,
  checked in the game (the item is in the inventory, the door is open).
- `sdk.send*` are single client clicks. They go through the same handlers as a player's
  input, at the start of the player's next turn (or at once, for an immediate SDK); their
  return value means sent, not done. Read the state, or wait, to see the effect.
- `async` methods must be awaited.

## actions: PlayerActions (whole actions)

### Getting about

| Signature | Description |
|---|---|
| `async walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z } = {})` | Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no walk gets there, it travels: the route joins the walking by the live game's stairs, ladders, shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel), and clicks each. Arrives within `tolerance` tiles, on floor `z` (default: this one). |
| `async openDoor(target = /door\|gate/i)` | Open the nearest closed door or gate (or the one given). |
| `async dismissBlockingUI()` | Close whatever stands in the way: dialogues are clicked through, modals closed. |
| `async closeInterface()` | Close the open interface or dialogue, as its close button or Escape would. |
| `async skipTutorial({ randomizeAppearance = true } = {})` | Make a new character's first steps: accept a random design if the designer is open. |
| `async sailTo(x, y, tolerance = 3, { timeoutTicks = 2000, stop = true } = {})` | Sail the boat this player is aboard to within `tolerance` tiles of (x, y): the route over open water that keeps the whole hull off the land (sdk.planSail), steered by the helm's 16 headings, planned again when the boat is blown off, blocked or runs aground. The player must be at the helm (`interactLoc(/^Helm$/, "Navigate")`); the first heading starts the boat as the game's own setting says. On arrival it lowers the sails (`stop`, default true). Succeeds with `{ x, y }`, the sea tile reached; fails `not_aboard`, `cant_reach`, `aground` or `timeout`. |

### Clicking things

| Signature | Description |
|---|---|
| `async interactLoc(target, option, { timeoutTicks = 30 } = {})` | Click an option on a map object and wait until the player settles. |
| `async interactNpc(target, option, { timeoutTicks = 30 } = {})` | Click an option on an NPC and wait until the player settles. |
| `async talkTo(target, { timeoutTicks = 30 } = {})` | Talk to an NPC (an sdk NPC entry, a name or a pattern), walking to it; returns once its dialogue opens. |
| `async navigateDialog(choices = [], { timeoutTicks = 30 } = {})` | Work through a dialogue: each choice is an option index (0-based) or text to pick when an options dialogue shows; other dialogues are clicked through in between. |
| `async useItemOnLoc(item, target, { timeoutTicks = 30 } = {})` | Use an inventory item on a map object (a furnace, a range, a door), walking to it. |
| `async useItemOnNpc(item, target, { timeoutTicks = 30 } = {})` | Use an inventory item on an NPC, walking to it. |
| `async useItemOnItem(item, other, { timeoutTicks = 10 } = {})` | Use one inventory item on another (a knife on logs, a needle on leather). |

### Items

| Signature | Description |
|---|---|
| `async pickupItem(target, { timeoutTicks = 30 } = {})` | Pick up an item from the ground, walking to it; succeeds once it is in the inventory. |
| `async dropItem(target, amount = "all")` | Drop matching items: `amount` stacks/slots, or "all". |
| `async equipItem(target)` | Wield or wear an inventory item. |
| `async unequipItem(target)` | Take off a worn item (by slot name, item or pattern). |
| `getEquipment()` | What the player wears, as sdk.getEquipment. |
| `findEquippedItem(pattern)` | The worn item matching a name or pattern, or null. |
| `async eatFood(target)` | Eat (or drink) the given food, or the first edible item. |

### Combat and prayer

| Signature | Description |
|---|---|
| `async attack(target, { timeoutTicks = 10 } = {})` | Attack an NPC (an sdk entry, a name or a pattern); succeeds once the player is fighting it. |
| `async attackPlayer(target, { timeoutTicks = 10 } = {})` | Attack a player by name or entry; fails with the reason when the game refuses (level range, area). |
| `async castSpell(target, spell, { timeoutTicks = 5 } = {})` | Cast a combat spell on an NPC (by name or entry). |
| `async castSpellOnPlayer(target, spell, { timeoutTicks = 5 } = {})` | Cast a combat spell on a player. |
| `async enchantItem(target, spell, { timeoutTicks = 5 } = {})` | Cast a spell on an inventory item (alchemy, enchanting). |
| `async activatePrayer(prayer)` | Switch a prayer on (by name or id), if the player can use it. |
| `async deactivatePrayer(prayer)` | Switch a prayer off. |
| `async deactivateAllPrayers()` | Switch every active prayer off. |

### Skilling

| Signature | Description |
|---|---|
| `async gather(target, option, { npc = false, until, timeoutTicks = 200 } = {})` | Gather from a map object (a tree, rock, fishing spot NPC) until `until` holds, the inventory is full, or the player stops: `{ gained: [{ name, count }], xp }`. |
| `async chopTree(target = /tree/i)` | Chop a tree (nearest matching), until the logs arrive or the tree falls. |
| `async mineRock(target = /rocks?/i, { timeoutTicks = 200 } = {})` | Mine a rock (nearest matching) until the ore arrives. |
| `async fish(target = /fishing spot/i, option = "Net", { timeoutTicks = 300 } = {})` | Fish at a fishing spot with an option (Net, Bait, Lure, Harpoon, Cage) until a catch arrives. |
| `async pickpocketNpc(target, { timeoutTicks = 10 } = {})` | Pickpocket an NPC; reports the loot or the stun. |
| `async burnLogs(logs = /logs/i, { timeoutTicks = 20 } = {})` | Light logs with a tinderbox and wait for the fire. |
| `async makeFromMenu(product, amount = 28, { timeoutTicks = 120 } = {})` | Choose `product` from the production (make-X) menu once it opens, and wait while the player makes it: `{ made }`. Used by every "use X on Y, pick from the menu" skill. |
| `async fletchLogs(product, logs = /logs/i)` | Fletch logs into a product (arrow shafts, a shortbow …) with a knife, through the make menu. |
| `async craftLeather(product, leather = /^leather$/i)` | Craft leather into a product (gloves, boots, a body …) with a needle and thread, through the make menu. |
| `async smithAtAnvil(product, bar = /bar$/i)` | Use a bar on a nearby anvil, then pick `product` from its menu. |
| `async craftJewelry(product, bar = /gold bar\|silver bar/i)` | Use a gold or silver bar on a nearby furnace, then pick `product` from its menu. |

### Banks and shops

| Signature | Description |
|---|---|
| `async openBank({ timeoutTicks = 30 } = {})` | Open the nearest bank (a booth, chest or banker), walking to it. |
| `async closeBank()` | Close the bank. |
| `async depositItem(target, amount = -1)` | Deposit matching items; amount -1 (or "all") deposits every one. |
| `async depositAll()` | Deposit the whole inventory into the open bank. |
| `async withdrawItem(target, amount = 1, { asNote = false } = {})` | Withdraw an item from the open bank: an amount, or as notes. |
| `async openShop(target = /shop\|store\|general/i, { timeoutTicks = 30 } = {})` | Open a shop by its keeper (name or pattern), walking to them. |
| `async closeShop()` | Close the shop. |
| `async buyFromShop(target, amount = 1)` | Buy `amount` of a stock item in 50/10/5/1 clicks. |
| `async sellToShop(target, amount = 1)` | Sell an amount of an inventory item to the open shop. |

### Trading with players

| Signature | Description |
|---|---|
| `async tradeWith(target, { timeoutTicks = 30 } = {})` | Ask a player to trade; succeeds once the trade screen opens. |
| `async offerTradeItems(items)` | Offer items on the open trade screen: `[{ item, amount }]` (amount "all" for every one). |
| `async acceptTrade({ timeoutTicks = 50 } = {})` | Accept both trade screens; succeeds when the trade completes. |
| `async declineTrade()` | Decline the open trade. |

### The Grand Exchange

| Signature | Description |
|---|---|
| `async openGE({ timeoutTicks = 30 } = {})` | Open the Grand Exchange at its clerks or a booth, walking there. |
| `searchGE(query)` | Items whose name contains `query`, as the exchange's search lists them: `[{ id, name }]`. |
| `async placeGEOffer({ type, item, quantity = 1, price, slot } = {})` | Place an offer: `{ type: "buy" \| "sell", item, quantity, price, slot? }`. The item is a name or id for a buy and an inventory item for a sale; price defaults to the guide price. |
| `async cancelGEOffer(slot)` | Abort the offer in `slot`. |
| `async collectGEOffer(slot)` | Collect one finished offer into the inventory. |
| `async collectGE({ toBank = false } = {})` | Collect every finished offer (to the inventory, or `{ toBank: true }`). |

### Waits

| Signature | Description |
|---|---|
| `async waitForIdle(timeoutTicks = 20)` | Wait until the player is doing nothing (not moving, animating or fighting). |
| `async waitForSkillLevel(skill, level, timeoutTicks = 1000)` | Wait until a skill reaches a level. |
| `async waitForInventoryItem(pattern, timeoutTicks = 50)` | Wait until an item matching a name or pattern is in the inventory. |
| `async waitForDialogClose(timeoutTicks = 50)` | Wait until no dialogue is open. |

## sdk: PlayerSDK (reads, single clicks, waits)

### The player

| Signature | Description |
|---|---|
| `player()` | The live player object (for the runtime and the MCP; scripts read state through the SDK). |
| `isOnline()` | Whether the player is online. |
| `tick()` | The game tick now (the world's process cycle). |

### State reads

| Signature | Description |
|---|---|
| `getState({ radius = DEFAULT_RADIUS } = {})` | The whole client view in one object, as rs-sdk's getState(). Builds every part, so call the targeted reads (getInventory, findNearbyNpc, ...) in loops that run every tick. |
| `getStateAge()` | The state is read live from the server, so it is never stale: always 0 ticks old. |
| `getStateReceivedAt()` | When the state was read: it is read live, so now (ms since epoch), as rs-sdk's. |
| `isConnected()` | Whether the player is logged in. |
| `isAuthenticated()` | Whether the player is logged in (rs-sdk: the gateway accepted the credentials). |
| `getConnectionState()` | "connected" while the player is logged in, "disconnected" after. |
| `async waitForReady()` | The state once the player is in the game: at once, as there is nothing to load. |
| `async waitForStateUpdate()` | The state after the next game tick. |
| `async sendWait(ticks = 1)` | Wait `ticks` game ticks; rs-sdk's form of waitForTicks. |
| `getPlayer()` | This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. |
| `getSkills()` | Every skill: level, base level and experience. |
| `getSkill(name)` | One skill by name (case-insensitive), or null. |
| `getSkillXp(name)` | One skill's experience. |
| `getInventory()` | The inventory: occupied slots with id, name, amount and options. |
| `getInventoryItem(slot)` | The item in an inventory slot, or null. |
| `findInventoryItem(pattern)` | The first inventory slot matching a name or pattern, or null. |
| `countInventoryItems(pattern)` | Total amount of matching items across every inventory slot. |
| `getEquipment()` | What the player wears, by slot. |
| `getEquipmentItem(slot)` | The item worn in a slot, or null. |
| `findEquipmentItem(pattern)` | The worn item matching a name or pattern, or null. |
| `isBankOpen()` | Whether the bank is open. |
| `getBankItems()` | The open bank's items in display order; `slot` is what bank clicks use. Empty when closed. |
| `getBankItem(slot)` | The item in a bank slot, or null. |
| `findBankItem(pattern)` | The first bank slot matching a name or pattern, or null. |
| `getShop()` | The open shop: name, currency and stock (slot, name, count, price), or null. |
| `getNearbyNpcs({ radius = DEFAULT_RADIUS } = {})` | NPCs the player can see within `radius` tiles: index, id, name, position, options, health. |
| `getNearbyNpc(index)` | The visible NPC with this index, or null. |
| `findNearbyNpc(pattern, { radius = DEFAULT_RADIUS, option } = {})` | The best name match (shortest name, then nearest); `option` keeps only NPCs offering it. |
| `getNearbyPlayers({ radius = DEFAULT_RADIUS } = {})` | Other players the player can see within `radius` tiles. |
| `findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {})` | The nearest visible player matching a name or pattern, or null. |
| `getNearbyLocs({ radius = DEFAULT_RADIUS } = {})` | Map objects with options within `radius` tiles: id, name, position, options. |
| `getNearbyLoc(x, y, id)` | The map object with this id on this tile, or null. |
| `findNearbyLoc(pattern, { radius = DEFAULT_RADIUS, withOption, option } = {})` | A loc by name; `withOption` (rs-sdk's name) or `option` keeps only locs offering it. |
| `getGroundItems({ radius = DEFAULT_RADIUS } = {})` | Items on the ground within `radius` tiles that this player can see. |
| `findGroundItem(pattern, { radius = DEFAULT_RADIUS } = {})` | The nearest ground item matching a name or pattern, or null. |
| `scanNearbyLocs(radius = 32)` | rs-sdk's wider scans: the same reads with a larger radius (at most 64 tiles). |
| `scanGroundItems(radius = 32)` | Ground items within a wider radius than getGroundItems' default. |
| `scanFindNearbyLoc(pattern, radius = 32)` | The nearest map object matching a name or pattern within a wider radius. |
| `scanFindGroundItem(pattern, radius = 32)` | The nearest ground item matching a name or pattern within a wider radius. |
| `getWorldEntities()` | Boats and other world entities the client draws. |
| `getDialog()` | The open chatbox dialogue: kind, speaker, text and options, or null. |
| `getPrompt()` | The open input prompt (`{ kind: "amount" \| "text", title }`) or null. |
| `getCreationMenu()` | The open production (make-X) menu: `{ title, items: [{ index, id, name }] }`, or null. |
| `getTradeState()` | What the trade screens show: state, partner, both offers. |
| `getCombatStyle()` | The selected attack style: its combat-tab button (slot) and fight type name. |
| `getPrayerState()` | Prayer points and the prayers switched on, by name. |
| `getActivePrayers()` | The names of the prayers that are on. |
| `isPrayerActive(prayer)` | Whether a prayer (name or id) is on. |
| `getInterfaces()` | Every interface mounted right now: `{ groupId, target, type }`, target as "group:child". |
| `isInterfaceOpen(groupId)` | Whether an interface group is open. |
| `getWidgetText(widgetId)` | The last text sent to a widget (packed group << 16 \| child), or null. |
| `getWidgetItems(widgetIdOrInventoryId)` | Items shown in a widget (a reward chest, a party list, a shop) or in a numbered inventory. |
| `isWidgetHidden(widgetId)` | Whether a widget (group << 16 \| child) is hidden. |
| `getVarp(id)` | A varp's value, as the client was told it. |
| `getVarbit(id)` | A varbit's value, as the client was told it. |
| `getInstanceTile(x, y, z = 0)` | The tile of the player's instance that copies a map tile (getTemplateTile's other way), or null. |
| `getHintArrow()` | The hint arrow the client shows, or null. |
| `getClientEvents({ method, sinceSerial = 0, limit = 100 } = {})` | Everything else the client was told, in order: `{ serial, tick, method, args }`. |
| `getChat({ types, from, limit = 100 } = {})` | Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters (game, typed, public, private, request, special); `limit` keeps the newest. |
| `getNewChat(options = {})` | Messages this SDK has not returned from getNewChat before. |
| `getChatFrom(name, limit = 100)` | Recent chat from one player. |
| `findPath(x, y, { exact = false } = {})` | The walking route to a tile on this plane, without walking it: `{ result, from, destination, tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate carries `door: true` and the `doors` there; doors are never opened. |
| `async sendFindPath(x, y, maxWaypoints = 500)` | findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. |
| `planTravel(x, y, z, { exact = false, avoid = [] } = {})` | A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor, joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports (plugins/player-sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests, varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } \| { kind: "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport keys (from a leg's `key`) to route around. |
| `planSail(x, y, { tolerance = 2 } = {})` | A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js): `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or `{ result: "not-aboard" }`. actions.sailTo steers along it. |
| `clickTransport(transport)` | Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click opened a closed loc and the transport's own click is still to come. `{ error }` when nothing near offers it. |
| `blockDoorTemporarily(x, y, z, ticks = 100)` | A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). |
| `isDoorTemporarilyBlocked(x, y, z)` | Whether walkTo is avoiding the door on this tile (one that would not open). |
| `getGEState()` | The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. |

### Single clicks

| Signature | Description |
|---|---|
| `send(message)` | Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. |
| `sendNow(message)` | A client message acted on now, inside the caller's tick, through the same handlers a player's turn uses (animation stalls hold it, the trade lock drops it, interfaces close). For code that reads the result in the same tick: a server bot's turn script, such as PvP reacting to a hit. A player's own client cannot do this; their clicks wait for their turn (send). |
| `sendWalk(x, y, run)` | Click a tile to walk there (run: force running on or off for this walk). |
| `sendInteractLoc(x, y, id, option = 1)` | Click an option (label or 1-based number) on a map object. |
| `sendInteractNpc(index, option = 1)` | Click an option (label or 1-based number) on an NPC by its index. |
| `sendTalkToNpc(index)` | Click Talk-to on an NPC by index. |
| `sendInteractPlayer(index, option = "Attack")` | Click Attack, Trade with, Follow (or a 1-based slot) on another player by index. |
| `sendPickup(x, y, itemId, option = "Take")` | Click Take (or another option) on a ground item. |
| `sendUseItem(slot, option = 1)` | Click an inventory option (Eat, Wield, Bury, ...; default the first) on the item in `slot`. |
| `sendUseItemSubOption(slot, option, subOption)` | An inventory option's submenu entry (Rub → a teleport destination). |
| `sendUseEquipmentItem(slot)` | Click the worn item in equipment `slot` (Remove). |
| `sendDropItem(slot)` | Click Drop on an inventory slot. |
| `sendUseItemOnItem(slot, targetSlot)` | Use an inventory slot on another. |
| `sendUseItemOnLoc(slot, x, y, id)` | Use an inventory slot on a map object. |
| `sendUseItemOnNpc(slot, index)` | Use an inventory slot on an NPC. |
| `sendUseItemOnPlayer(slot, index)` | Use an inventory slot on a player. |
| `sendUseItemOnGroundItem(slot, x, y, itemId)` | Use an inventory slot on a ground item. |
| `sendMakeItem(item, amount = Messages.CREATION_MENU_MAX_QUANTITY)` | Make `amount` (1-28) of a production menu item, by its index or a name pattern. |
| `sendContinueDialog()` | "Click here to continue" on the open dialogue. |
| `sendClickDialog(index = 0)` | Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. |
| `clickDialogByText(pattern)` | Pick the open dialogue's option whose text matches (exact first, then partial). |
| `sendClickComponent(widgetId, buttonNum = 1)` | Click a component (packed group << 16 \| child) with an option number. |
| `sendClickComponentWithOption(widgetId, buttonNum, slot = -1, itemId = -1)` | Click a component's option on one of its slots (a bank or reward-chest item). |
| `sendClickInterfaceOption(widgetId, option, slot, itemId)` | Click a component by the option label its menu shows ("Withdraw-10", "Confirm"). |
| `clickInterfaceOption(widgetId, option, slot, itemId)` | rs-sdk's alias of sendClickInterfaceOption. |
| `sendCloseModal()` | Close the open interface or dialogue (Escape). |
| `sendCloseShop()` | Close the shop. |
| `sendCountDialog(amount)` | Answer the open enter-amount prompt. |
| `sendTextDialog(value)` | Answer the open text prompt (a name, a search). |
| `sendShopBuy(slot, amount = 1)` | One Buy click on shop stock `slot`: 1, 5, 10 or 50. |
| `sendShopSell(slot, amount = 1)` | One Sell click on inventory `slot`: 1, 5, 10 or 50. |
| `sendBankWithdraw(bankSlot, amount = 1)` | Withdraw from a bank slot (amount: 1, 5, 10, a number, or all). |
| `sendBankDeposit(slot, amount = 1)` | Deposit an inventory slot into the bank. |
| `sendBankDepositInventory()` | Click Deposit inventory in the bank. |
| `sendTradeRequest(index)` | Click Trade with on a player by index. |
| `sendOfferItem(slot, quantity = 1)` | Offer the item in inventory `slot` on the open trade screen. |
| `sendRetractItem(slot, quantity = 1)` | Take back the item in offer `slot`. |
| `sendAcceptTrade()` | Accept the trade screen that is open (the first screen or the confirmation). |
| `sendDeclineTrade()` | Click Decline on the trade screen. |
| `sendSetCombatStyle(slot)` | Combat style by its slot on the combat tab (0-3). |
| `sendSpecialAttack(offhand = false)` | Click the special attack bar (`offhand` for the offhand weapon's bar). |
| `sendTogglePrayer(prayer)` | Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. |
| `sendSetAutocast(spell)` | Autocast a combat spell, by name, through the combat tab's autocast selector; null turns autocast off. |
| `sendSetRun(on)` | Switch running on or off. |
| `sendSetAutoRetaliate(on)` | Switch auto retaliate on or off. |
| `sendSpellOnNpc(index, spell)` | Cast a spell (by name) on an NPC by index. |
| `sendSpellOnPlayer(index, spell)` | Cast a spell (by name) on a player by index. |
| `sendSpellOnItem(slot, spell)` | Cast a spell (by name) on an inventory slot (alchemy, enchanting). |
| `sendSpellOnLoc(x, y, id, spell)` | Cast a spell (by name) on a map object. |
| `sendSpellOnGroundItem(x, y, itemId, spell)` | Cast a spell (by name) on a ground item (Telekinetic Grab). |
| `sendSpellOnTarget(spell, target)` | Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. |
| `sendSetTab(tab)` | Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. |
| `sendGESearch(query)` | Type a search into the Grand Exchange's item search prompt. |
| `sendAcceptCharacterDesign({ gender, kits, colors })` | Submit a character design (gender 0/1, 7 kit ids, 5 colours). |
| `sendRandomizeCharacterDesign()` | Randomize the character design screen's choices. |
| `sendWorldEntityOption(index, clickType = 1)` | Click an option on a world entity (a ship) by index. |
| `sendSetHeading(heading)` | Steer a boat at the helm: one of the 16 compass headings (0-15). |
| `sendEmote(index, loop = false)` | Perform an emote by its index in the emote tab. |
| `say(text)` | Public chat. Long text is split into lines the chatbox takes (80 characters). |
| `sendSay(text)` | Say something in public chat. |
| `dm(name, text)` | A private message to any online player. |
| `sendPrivateMessage(name, text)` | Send a private message to a player. |
| `logout()` | Click the logout button (refused in combat, as for a player). |

### Waits (game ticks)

| Signature | Description |
|---|---|
| `async waitForTicks(ticks = 1)` | Wait `ticks` game ticks. |
| `async waitForCondition(predicate, timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait until `predicate(sdk)` is truthy, checked once per tick; returns its value. Throws after `timeoutTicks`. |
| `async waitForStateChange(timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait for the next tick on which anything in this player's view changed. |
| `async waitForChat({ from, matching, types, timeoutTicks = DEFAULT_WAIT_TICKS } = {})` | Wait for a chat message: `{ from, matching, types, timeoutTicks }`. |
| `async waitForSettle(maxTicks = DEFAULT_WAIT_TICKS, target = null)` | Wait until the player settles: `arrived` (on `target`), `dialogue`/`interface` (input needed), `idle` (no activity on the same tile for 2 ticks; `stuck` when a target was given) or `timeout`. Returns `{ result, ticks, player }`. |
| `async waitForTradeRequest(timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait until someone asks this player to trade; returns the request. |
| `async checkpoint()` | Throws when this SDK's execution was stopped; holds while it is paused. |

### For the agent MCP's per-call reporting

| Signature | Description |
|---|---|
| `takeMessages()` | Game messages since the last call, each once (the MCP's per-call view). |
| `takeClient()` | Client updates since the last call (the MCP's per-call view). |

## sdk.admin: server facts and actions (bot-only)

A bot script's SDK has `sdk.admin` (the bot-script runtime grants it, on its own player only). Code the agent MCP runs
(`execute_code`, `interject`, drafts) has it on any player. The MCP's player tools, sdk:create and sandboxed code get a
client's SDK, where reading `sdk.admin` throws.
Reads take any player or NPC; actions that change the game are a bot's own account setup
(a kit, a spawn). Everything a bot does in the game still goes through `sdk.send*` clicks.

### General

| Signature | Description |
|---|---|
| `resolve(handle)` | The player a handle names: a handle, or an online player's name (a script's own name is its own). |
| `mayAct(name, handle)` | Throws unless this server may act on the player: one script = one player's brain. |

### Players

| Signature | Description |
|---|---|
| `static handleOf(player)` | The handle of a game player (the SDK's own use: the runtime hands scripts handles). |
| `static playerOf(handle)` | The game player behind a handle (the SDK's own use). |
| `self()` | This bot's own handle. |
| `playerNamed(name)` | The handle of the player online by that name, or null. |
| `name(handle)` | A player's username. |
| `isBot(handle)` | Whether the player is a bot. |
| `index(handle)` | The player's (or NPC's) index in the world's list, as a client addresses it in a click. |
| `npcId(handle)` | An NPC's type id (its definition), or -1 for a player. |
| `client(handle)` | Bot-only: the client SDK a server bot clicks through when its script has none bound (the brain's support turn eating for any routine): an immediate SDK, each click acting at once. |
| `online(handle)` | Whether the player is in the world (logged in and placed). |
| `connected(handle)` | Whether a real player's client is still connected (a bot is always). |
| `instance(handle)` | A token for the instance the player is in (null in the open world): equal tokens, same instance. |
| `location(handle)` | Where the player stands: `{ x, y, z }`. |
| `realPlayersInWilderness()` | Every player a PvP bot may hunt anywhere in the world: people (not bots) with a connected client, in the world, alive and in the Wilderness, in the world's own order. |
| `realPlayers()` | Every connected, logged-in player who is not a bot, anywhere in the world. |
| `allPlayers()` | Every logged-in player in the world, bots too, as handles. |
| `teleporting(handle)` | Whether the player is teleporting. |
| `forceMoving(handle)` | Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. |
| `autoRetaliate(handle)` | Whether auto retaliate is on. |
| `runEnergy(handle)` | Run energy, 0 to 100. |
| `inventory(handle)` | The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. |
| `itemAmount(handle, itemId)` | How many of an item the player holds (stacks and single items together). |
| `inventorySlot(handle, itemId)` | The first inventory slot holding the item, or -1. |
| `inventoryFull(handle)` | Whether every inventory slot is taken. |
| `equipment(handle)` | The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. |
| `isPlayer(handle)` | Whether the handle is a player (an attacker or a target can also be an NPC). |
| `localPlayers(handle)` | The players this player's client shows (its local players), as handles. |
| `spellbook(handle)` | The player's spellbook: "normal", "ancient" or "lunar". |
| `inMulti(handle)` | Whether the player is standing in a multi-combat area. |
| `nearbyPlayers(handle)` | The players near this one that the world updates it about (its update bucket), as handles. |
| `attribute(handle, key)` | A plugin's state on the player (a persisted attribute, saved with the player), as plain data, or null. Read only. |
| `setAttribute(handle, key, value)` | A plugin's state on the player itself: saves `value` (plain data) under `key` ("plugin:name") as a persisted attribute, so a script keeps what it knows about its own account with the account. Only the script's own player; never items, levels or anything else of the account (that is the plan's setup). |
| `owner(handle)` | The username of the player a recruited bot belongs to (it follows and fights for them), or null. |
| `clanChannel(handle)` | The clan chat channel the player is in, or null. |
| `busy(handle)` | Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. |

### Hitpoints, levels and timers

| Signature | Description |
|---|---|
| `hitpoints(handle)` | Exact hitpoints now (a client sees only a health bar, and only in combat). |
| `healthRatio(handle)` | The health bar a client draws over a player or NPC: the fraction of its hitpoints left, in the bar's 30 steps (1 = full). A client sees this of anyone; the exact hitpoints only of itself. |
| `overheadPrayers(handle)` | The prayers a client shows over a player's head (the overhead icon: protections, Smite, Redemption, Retribution), as an array of booleans indexed by prayer id like prayersOn; nothing else of another player's prayers. |
| `dying(handle)` | Whether the player is dying (its death animation is playing). |
| `level(handle, skill)` | A skill's current (boosted or drained) level: any player's, which a client cannot see. |
| `experience(handle, skill)` | A skill's experience. |
| `maxLevel(handle, skill)` | A skill's base level. |
| `frozen(handle)` | Whether the player is frozen (bound, iced, entangled). |
| `timerActive(handle, name)` | Whether one of the player's game timers is running, by its name ("food", "potion", "stun", "freeze_immunity"...; the game's TimerKey names). |
| `hitpointsAfterPendingDamage(handle)` | The hitpoints the player will have once the hits already on their way land. |
| `timerTicksLeft(handle, name)` | Ticks left on one of the player's game timers, by name (0 when it is not running). |
| `teleblocked(handle)` | Whether the player is teleblocked. |
| `hasVengeance(handle)` | Whether the player has Vengeance cast on it (the next hit it takes is partly returned). |
| `vengeanceReady(handle)` | Whether Vengeance's cooldown is over for the player. |

### Combat

| Signature | Description |
|---|---|
| `prayerActive(handle, prayerId)` | Whether a prayer (by id: sdk.data.prayers) is on for any player. |
| `prayersOn(handle)` | Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). |
| `canPray(handle, prayerId)` | Whether the player could switch a prayer (by id) on now: it has Prayer points, the level, and whatever else the prayer asks (a quest, an unlock, the world's rules). |
| `combatStyle(handle)` | The style the player fights with now ("melee", "ranged", "magic"), from its weapon and spell. |
| `recentDamagers(handle)` | Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a player who just died, the damage as it stood at the death. |
| `weaponInterface(handle)` | The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. |
| `staffEquipped(handle)` | Whether the player wields a staff (it may autocast). |
| `castingSpell(handle)` | The combat spell the player is casting (a manual cast queued on its target), by name, or null. |
| `autocastSpell(handle)` | The combat spell the player autocasts, by name, or null. |
| `specialQueued(handle)` | Whether a special attack that hits at once (the granite maul's) is queued for the player. |
| `clearSpells(handle)` | Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. |
| `special(handle)` | The special attack of the weapon the player wields (sdk.data.special's record), or null. |
| `specialEnergy(handle)` | The player's special attack energy, in percent. |
| `cancelSpecial(handle)` | Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). |
| `maxHit(handle, kind)` | The player's max hit with its gear now, by the game's formula: "melee" or "ranged" (no special), or "volatile" (the Volatile nightmare staff special's base, before magic bonus). |
| `strengthBonus(handle, style)` | The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. |
| `attackReach(handle)` | How the player attacks this tick: `{ style, distance }`, the style of its combat method now (a spell, a special, its weapon) and the distance it attacks from. |
| `holdMovement(handle, ticks = 1)` | Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between hits, rather than the combat follow pulling it back); 0 ends the hold. |
| `attackDelay(handle)` | Ticks until the player's next attack is ready. |
| `specialActive(handle)` | Whether the player's special attack is switched on. |
| `specialStyle(handle)` | The combat style of the player's special attack ("melee", "ranged", "magic"), or null. |
| `presetAutocastSpell(handle)` | The spell the player's PvP preset autocasts, by name, or null (Wilderness weapon switches clear autocast). |
| `canWear(handle, itemId)` | Whether the player meets an item's requirements to wear it. |
| `canCast(handle, spellName)` | Whether the player can cast a combat spell (by name) now: the spellbook it is in, the Magic level, and the runes and equipment the spell takes (a staff's runes count). |
| `attackReadyIn(handle, ticks)` | Whether the player's next attack will be ready within `ticks` ticks. |
| `target(handle)` | Who the player is attacking (a handle), or null. |
| `attacker(handle)` | Who last attacked the player and is still in combat with it (a handle), or null. |
| `combatFollowing(handle)` | Who the player follows to attack (a handle), or null. |
| `following(handle)` | Who the player follows (a handle), or null. |
| `damagedBy(handle, by)` | Whether `by` has dealt the player damage that still counts toward its kill. |
| `resetCombat(handle)` | Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). |
| `clearUnderAttack(handle)` | Bot-only: forgets who attacked the player, so it is no longer "under attack". |
| `clearDamageMap(handle)` | Bot-only: forgets the damage the player has taken, so no one has kill credit on it. |
| `setCombatFollowing(handle, target)` | Bot-only: the player follows `target` to attack it (null: stop). |
| `interacting(handle)` | Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. |
| `setInteraction(handle, target)` | Bot-only: the player interacts with (faces) `target`, or no one (null). |
| `faceNobody(handle)` | Bot-only: the player stops facing a tile or anyone it was turned to. |
| `clearInteraction(handle)` | Bot-only: the player stops interacting with and facing anyone. |
| `forceChat(handle, text)` | Bot-only: text over the player's head, without a chat message. |
| `setFollowing(handle, target)` | Bot-only: the player follows `target` (null: stop). |

### Movement (bot-only: the bots' own movement requests, one route a turn)

| Signature | Description |
|---|---|
| `running(handle)` | Whether the player is running now (its run setting, as the client's run orb shows it). |
| `runToggled(handle)` | Whether the player's run is switched on. |
| `walkQueue(handle)` | The tiles the player will walk, in order (its walk queue). |
| `tileBlocked(handle, tile)` | Whether a tile is blocked for the player (walls, objects; its instance's own map). |
| `water(tile)` | Whether a tile is water. |
| `projectileClear(handle, from, to)` | Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). |
| `queueRoute(handle, x, y, options = {})` | Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs). The same tile asked again keeps the request. Marks the player's appearance for update. |
| `requestMove(handle, x, y, options = {})` | Bot-only: as queueRoute, without the appearance update. |
| `pendingMove(handle)` | The bot's pending movement request (its target, its failed path attempts), or null. |
| `dispatchMove(handle, request, state)` | Bot-only: walks a pending movement request now, this turn. |
| `clearMove(handle)` | Bot-only: drops the bot's pending movement request. |
| `stopWalking(handle)` | Bot-only: stops the player where it is (empties its walk queue). |
| `resetMovement(handle)` | Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued tasks (a skilling action), except a forced move under way (a ditch jump), which finishes. |
| `walkQueueSize(handle)` | Steps left in the player's walk queue. |
| `movementBlocked(handle)` | Whether something stops the player walking (a freeze, a stun, a cutscene). |

### Teleports

| Signature | Description |
|---|---|
| `canTeleport(handle, tile, wildernessLevel)` | Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. |

### Rules

| Signature | Description |
|---|---|
| `worldTag(tag)` | Whether the world has a tag in its definition ("pvp": a PvP world). |
| `inWilderness(handle)` | Whether the player is in the Wilderness. |
| `wildernessTile(tile)` | Whether a tile is in the Wilderness. |
| `wildernessLevel(handle)` | The Wilderness level the player stands in (0 outside it). |
| `wildernessLevelAt(x, y)` | The Wilderness level at a tile (0 outside it). |
| `wildernessHotspots()` | The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json): `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order. |
| `canAttack(attacker, target)` | Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). |

### The server

| Signature | Description |
|---|---|
| `measure(phase, fn)` | Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. |

### Account setup (every account change: skills, items, kits, teleports, boosts...)

| Signature | Description |
|---|---|
| `setup(handle, setup)` | For code the agent MCP runs and the plan's own setup (never a script): changes the player's account with an account setup (skills, items, quests, hitpoints, godmode, location...: the format at the top of accounts/setup/Setup.AccountSetup.js, the agent MCP's run_plan setup). The whole setup is checked first; one that can't be applied whole changes nothing. `handle` is a player handle or an online player's name. Returns `{ ok: true, applied }` (what it did, in words) or `{ ok: false, error }`: it does not throw, so read `ok`. |
| `setNpcHitpoints(npc, hitpoints)` | Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight. `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or `{ ok: false, error }`. A script plays as a player does and never changes an NPC. |
| `worldCycle()` | The world's tick counter (its process cycle). |

### Events and timers (bot-only: world-level bot code that reacts to the game)

| Signature | Description |
|---|---|
| `on(event, handler)` | Bot-only: calls `handler(payload)` on each of the game's events by that name: its custom events ("combat:attack-started", "prayer:activated", "food:eaten", "player:dying") and "player:defeated" ({ killer, victim }, once a player has died). Players and NPCs in the payload are handles; the payload is a copy, so the handler only reads it. |
| `every(ticks, fn)` | Bot-only: runs `fn` every `ticks` game ticks, from the next one; returns a function that stops it. |
| `log(message, extra)` | Writes a line to the server log (`[bot] message`). |
| `config(key)` | A value of the server's plugin config (world.json "pluginConfig"). |
| `questComplete(handle, name)` | Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. |
| `ask(event, payload)` | Asks the server's plugins: emits a custom event with `payload` and returns the payload. |

### Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)

| Signature | Description |
|---|---|
| `findObjects(handle, ids, { regionRadius = 1, z, ownArea = true } = {})` | Objects of these ids near the bot, from the bots' object index: `{ id, x, y, z }` each. `regionRadius` regions around it, on floor `z` (default its own); `ownArea: false` searches the open world rather than the bot's instance. |
| `objectOnRoute(handle, to, objectId, margin = 1)` | An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null. |
| `nearestIndexedObject(handle, ids, accept)` | The nearest indexed object of these ids anywhere (far regions too), `accept(id, x, y, z)` filtering: `{ x, y, z }` or null. |
| `objectExists(handle, object)` | Whether the object is still there (a felled tree, a depleted rock is another object). |
| `objectOptions(handle, object)` | The object's options (Chop down, Bank, Smelt...), in click order. |
| `objectsNamed(handle, names, maxTiles)` | Objects with one of these names within `maxTiles` on the bot's floor (fires, anyone's): `{ id, x, y, z }` each. |
| `canReachObject(handle, object)` | Whether the bot can walk to where it can use the object from here (a fence, a shut gate: no). |
| `canReachEntity(handle, other)` | Whether the bot can walk next to a player or NPC from here. |
| `routeExists(handle, spot, nowMs)` | Whether the route planner can get the bot to a far spot `{ x, y, z }`: true, false, or undefined while it is still planning (its per-tick budget is spent: ask again next tick). |
| `approachObject(handle, object, options = {})` | Bot-only: a staged walk toward a far object; false when it is close enough to click. |
| `approachBlockedObject(handle, object, options = {})` | Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. |
| `npcsNear(handle, radius)` | NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. |
| `npcClusters(kind, keys, from)` | The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name). `{ key, x, y, z, count, distance }` each, nearest first. |
| `mapIcons(query = {})` | The world map's icons (banks, altars, shops, fishing spots, mines, agility courses, quest starts, Slayer masters...), as a player reads them on the map: `{ kind, name, group, x, y, z }` each. `query`: `kind` (the icon's name or part of it), `group` ("bank", "altar", "shop", "fishing", "mining", "agility", "quest", "slayer", ...), `near` ({ x, y, z? }) with `radius`, `limit` (default 50); nearest first with `near`. |
| `mapKinds()` | The kinds of icon the world map shows: `{ kind, name, group, count }` each. |
| `npcClusterKeys(kind)` | The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. |
| `slayerTaskMonsters(taskName)` | The names of the monsters that count for a Slayer task ("birds": chicken, duck...), as the game lists their spawns. |
| `agilityCourses()` | The Agility courses a lap can be run on, lowest level first: `{ key, name, level, obstacles: [{ index, objects }] }`, `objects` the obstacle's loc ids (alternatives share an index). Courses whose floors go in any order (the Agility Pyramid) or with an NPC or tile obstacle are left out. |
| `agilityLap(handle)` | The lap the player is on: `{ course, index }`, the course's key and the last obstacle crossed in order, or null between laps. |
| `mahoganyContract(handle)` | The player's Mahogany Homes contract, as its contract message and the home's highlighted furniture show it: `{ client, tier, plank, home: { x, y }, todo: [{ loc, work, material, amount }] }` (tier 0-3, Beginner to Expert; `home` the middle of the client's home; `loc` the piece's loc id; `work` "repair", "remove" or "build"; `material` the plank or "Steel bar" it takes, `amount` how many), or null. |
| `sailing(handle)` | The player's Sailing: `{ boats, aboard, at, dock }`, how many boats they own, whether they are on one, the sea tile under them when they are (`{ x, y, z }`, else null), and The Pandemonium's landing, where a first boat is moored. |
| `shipwrecks()` | The shipwrecks raised at sea now, to salvage: `{ x, y, z, name, level }` each (`level`: the Sailing it takes). |
| `nexFight(handle)` | The Nex fight in the player's chamber (public or private), as her shouts tell the room: `{ phase, mage }`, the phase ("smoke", "shadow", "blood", "ice", "zaros"; null while she spawns) and the name of the mage she has called to fight (null when none), or null outside a fight. |
| `skillActive(handle, skill = null)` | Whether a skilling session is running: "woodcutting", "mining", "fishing", "cooking", "firemaking", "smelting"; no skill: any of them. |
| `fishingOption(npc, tool)` | The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. |
| `fishingTool(tool)` | Whether a fishing tool name is one the fishing skill knows. |
| `cookable(handle)` | The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. |
| `fireNames()` | The names of fire objects food can be cooked on. |
| `logIds()` | The logs a fire can be lit with, by item id. |
| `canBurn(handle, logId, { cutOnly = false } = {})` | Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). |
| `fireTileClear(handle, tile)` | Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). |
| `smeltingRecipe({ bar, barId } = {})` | A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. |
| `catalogObjectIds(spec)` | The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). |
| `bestTool(handle, kind)` | The best tool ("axe", "pickaxe") the bot can use at its level on this world, by item id, or null. |
| `presetsOpen(handle)` | Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. |
| `presetsLoadButton()` | The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). |
| `generalStoreShop(npc)` | The shop a general store keeper runs, by NPC, or null. |
| `bankBooths(handle, { regionRadius = 2 } = {})` | Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. |
| `bankAmount(handle, itemId)` | The bank's items by id, over every tab: amounts, for a withdrawal plan. |
| `bankItems(handle)` | Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. |

### Rules (levels)

| Signature | Description |
|---|---|
| `wildernessHotspots()` | The Wilderness PvP hotspots, `{ id, anchor, area, f2p }` (a fact of the world: areas/wilderness). |
| `membersWorld()` | Whether this is a members world. |
| `membersArea(x, y)` | Whether the tile is members-only land on this world (a free world's land outside its f2p zones). |
| `inLevelRange(a, b)` | Whether two players' combat levels are within the Wilderness level's range of each other. |
