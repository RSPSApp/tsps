# Player SDK API reference

> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;
> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.
> How the SDK works, and what each layer is for: [docs/player-sdk.md](../../docs/player-sdk.md).

- `bot.*` are whole actions. They return `{ success, message, reason? }` with what happened,
  checked in the game (the item is in the inventory, the door is open).
- `sdk.send*` are single client clicks. They go through the same handlers as a player's
  input, at the start of the player's next turn (or at once, for an immediate SDK); their
  return value means sent, not done. Read the state, or wait, to see the effect.
- `async` methods must be awaited.

## bot: BotActions (whole actions)

### Getting about

| Signature | Description |
|---|---|
| `async walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z } = {})` | Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no walk gets there, it travels: the route joins the walking by the live game's stairs, ladders, shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel), and clicks each. Arrives within `tolerance` tiles, on floor `z` (default: this one). |
| `async openDoor(target = /door\|gate/i)` | Open the nearest closed door or gate (or the one given). |
| `async dismissBlockingUI()` | Close whatever stands in the way: dialogues are clicked through, modals closed. |
| `async closeInterface()` | Close the open interface or dialogue, as its close button or Escape would. |
| `async skipTutorial({ randomizeAppearance = true } = {})` | Make a new character's first steps: accept a random design if the designer is open. |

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

## sdk: BotSDK (reads, single clicks, waits)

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
| `getHintArrow()` | The hint arrow the client shows, or null. |
| `getClientEvents({ method, sinceSerial = 0, limit = 100 } = {})` | Everything else the client was told, in order: `{ serial, tick, method, args }`. |
| `getChat({ types, from, limit = 100 } = {})` | Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters (game, typed, public, private, request, special); `limit` keeps the newest. |
| `getNewChat(options = {})` | Messages this SDK has not returned from getNewChat before. |
| `getChatFrom(name, limit = 100)` | Recent chat from one player. |
| `findPath(x, y, { exact = false } = {})` | The walking route to a tile on this plane, without walking it: `{ result, from, destination, tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate carries `door: true` and the `doors` there; doors are never opened. |
| `async sendFindPath(x, y, maxWaypoints = 500)` | findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. |
| `planTravel(x, y, z, { exact = false, avoid = [] } = {})` | A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor, joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports (plugins/sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests, varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } \| { kind: "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport keys (from a leg's `key`) to route around. |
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
