# Player SDK API reference

> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;
> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.
> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**
> How the SDK works, and what each group is for: [docs/player-sdk.md](../../docs/player-sdk.md).
> What each namespace may and must never do, the decision table and the open debt: [the hard rules](../../docs/player-sdk.md#the-namespaces-what-is-and-is-not-allowed).

Every method lives in one of four groups on `sdk`:

| | Reads (what is) | Writes (what is done) |
|---|---|---|
| **Raw** (what the client has or does) | **`sdk.read.*`**: the packets the server sent, the cache and map, the script's own notes | **`sdk.write.*`**: one client message each |
| **Derived** (composed) | **`sdk.queries.*`**: reads plus the game's rules | **`sdk.actions.*`**: writes and waits composed |

Dependencies point one way: actions use queries, reads and writes; queries use only reads; a write sends exactly one client message.
A read's **source** is where its data comes from: `packets` (what the server sent this client), `static` (cache, map, wiki
knowledge) or `own` (the script's own notes and client). There is no `server` source. `async` methods must be awaited.

## sdk.read.*: reads

Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own notes. Each carries its source. Calls no write.

### Source: packets

| Signature | Description |
|---|---|
| `sdk.read.isOnline()` | Whether the player is online. |
| `sdk.read.tick()` | The game tick now (the world's process cycle). |
| `sdk.read.getState({ radius = DEFAULT_RADIUS } = {})` | The whole client view in one object, as rs-sdk's getState(). Builds every part, so call the targeted reads (getInventory, findNearbyNpc, ...) in loops that run every tick. |
| `sdk.read.getStateAge()` | The state is read live from the server, so it is never stale: always 0 ticks old. |
| `sdk.read.getStateReceivedAt()` | When the state was read: it is read live, so now (ms since epoch), as rs-sdk's. |
| `sdk.read.isConnected()` | Whether the player is logged in. |
| `sdk.read.isAuthenticated()` | Whether the player is logged in (rs-sdk: the gateway accepted the credentials). |
| `sdk.read.getConnectionState()` | "connected" while the player is logged in, "disconnected" after. |
| `sdk.read.getPlayer()` | This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. |
| `sdk.read.getSkills()` | Every skill: level, base level and experience. |
| `sdk.read.getSkill(name)` | One skill by name (case-insensitive), or null. |
| `sdk.read.getSkillXp(name)` | One skill's experience. |
| `sdk.read.getInventory()` | The inventory: occupied slots with id, name, amount and options. |
| `sdk.read.getInventoryItem(slot)` | The item in an inventory slot, or null. |
| `sdk.read.findInventoryItem(pattern)` | The first inventory slot matching a name or pattern, or null. |
| `sdk.read.countInventoryItems(pattern)` | Total amount of matching items across every inventory slot. |
| `sdk.read.getEquipment()` | What the player wears, by slot. |
| `sdk.read.getEquipmentItem(slot)` | The item worn in a slot, or null. |
| `sdk.read.findEquipmentItem(pattern)` | The worn item matching a name or pattern, or null. |
| `sdk.read.isBankOpen()` | Whether the bank is open. |
| `sdk.read.getBankItems()` | The open bank's items in display order; `slot` is what bank clicks use. Empty when closed. |
| `sdk.read.getBankItem(slot)` | The item in a bank slot, or null. |
| `sdk.read.findBankItem(pattern)` | The first bank slot matching a name or pattern, or null. |
| `sdk.read.getShop()` | The open shop: name, currency and stock (slot, name, count, price), or null. |
| `sdk.read.getNearbyNpcs({ radius = DEFAULT_RADIUS } = {})` | NPCs the player can see within `radius` tiles: index, id, name, position, options, health. |
| `sdk.read.getNearbyNpc(index)` | The visible NPC with this index, or null. |
| `sdk.read.findNearbyNpc(pattern, { radius = DEFAULT_RADIUS, option } = {})` | The best name match (shortest name, then nearest); `option` keeps only NPCs offering it. |
| `sdk.read.getNearbyPlayers({ radius = DEFAULT_RADIUS } = {})` | Other players the player can see within `radius` tiles. |
| `sdk.read.findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {})` | The nearest visible player matching a name or pattern, or null. |
| `sdk.read.getNearbyLocs({ radius = DEFAULT_RADIUS } = {})` | Map objects with options within `radius` tiles: id, name, position, options. |
| `sdk.read.getNearbyLoc(x, y, id)` | The map object with this id on this tile, or null. |
| `sdk.read.findNearbyLoc(pattern, { radius = DEFAULT_RADIUS, withOption, option } = {})` | A loc by name; `withOption` (rs-sdk's name) or `option` keeps only locs offering it. |
| `sdk.read.getGroundItems({ radius = DEFAULT_RADIUS } = {})` | Items on the ground within `radius` tiles that this player can see. |
| `sdk.read.findGroundItem(pattern, { radius = DEFAULT_RADIUS } = {})` | The nearest ground item matching a name or pattern, or null. |
| `sdk.read.scanNearbyLocs(radius = 32)` | rs-sdk's wider scans: the same reads with a larger radius (at most 64 tiles). |
| `sdk.read.scanGroundItems(radius = 32)` | Ground items within a wider radius than getGroundItems' default. |
| `sdk.read.scanFindNearbyLoc(pattern, radius = 32)` | The nearest map object matching a name or pattern within a wider radius. |
| `sdk.read.scanFindGroundItem(pattern, radius = 32)` | The nearest ground item matching a name or pattern within a wider radius. |
| `sdk.read.getWorldEntities()` | Boats and other world entities the client draws. |
| `sdk.read.getDialog()` | The open chatbox dialogue: kind, speaker, text and options, or null. |
| `sdk.read.getPrompt()` | The open input prompt (`{ kind: "amount" \| "text", title }`) or null. |
| `sdk.read.getCreationMenu()` | The open production (make-X) menu: `{ title, items: [{ index, id, name }] }`, or null. |
| `sdk.read.getTradeState()` | What the trade screens show: state, partner, both offers. |
| `sdk.read.getCombatStyle()` | The selected attack style: its combat-tab button (slot) and fight type name. |
| `sdk.read.getPrayerState()` | Prayer points and the prayers switched on, by name. |
| `sdk.read.getActivePrayers()` | The names of the prayers that are on. |
| `sdk.read.isPrayerActive(prayer)` | Whether a prayer (name or id) is on. |
| `sdk.read.getInterfaces()` | Every interface mounted right now, as the packets told the client: `{ groupId, target, targetUid, type }`, target as "group:child". |
| `sdk.read.isInterfaceOpen(groupId)` | Whether an interface group is open. |
| `sdk.read.getWidgetText(widgetId)` | The last text sent to a widget (packed group << 16 \| child), or null. |
| `sdk.read.getWidgetActions(widgetId)` | The option labels sent for a widget (packed uid), or null. |
| `sdk.read.getWidgetState(widgetId)` | What the client was told about a widget's look: colour, model, position, angle, animation, flags, heads. Empty fields are null. |
| `sdk.read.getWidgetScripts()` | The client scripts the server ran lately: `{ tick, scriptId, args, when }`, newest last. |
| `sdk.read.interfaceName(groupId)` | An interface's name in the cache (`bank`), by group id; null when the cache has none. |
| `sdk.read.interfaceComponents(groupId)` | The interface's static layout from the cache: every named component, `{ id, uid, name }`. |
| `sdk.read.componentName(widgetId)` | `interface:component` for a packed widget uid (`bank:items`), from the cache, or null. |
| `sdk.read.componentId(name)` | The packed widget uid of `interface:component`, from the cache, or null. |
| `sdk.read.getWidgetItems(widgetIdOrInventoryId)` | Items shown in a widget (a reward chest, a party list, a shop) or in a numbered inventory. |
| `sdk.read.isWidgetHidden(widgetId)` | Whether a widget (group << 16 \| child) is hidden. |
| `sdk.read.getVarp(id)` | A varp's value, as the client was told it. |
| `sdk.read.getVarbit(id)` | A varbit's value, as the client was told it. |
| `sdk.read.getTemplateTile(x = this.#here().x, y = this.#here().y, z = this.#here().z)` | The map tile an instance tile copies (what the client's region rebuild tells it: each chunk's template), as { x, y, z }; the tile itself outside an instance. Turned chunks give null. |
| `sdk.read.getInstanceTile(x, y, z = 0)` | The tile of the player's instance that copies a map tile (getTemplateTile's other way), or null. |
| `sdk.read.getHintArrow()` | The hint arrow the client shows, or null. |
| `sdk.read.getProjectiles({ sinceTick = this.tick() - 10 } = {})` | Projectiles sent to this client, newest last; `sinceTick` keeps the recent ones. |
| `sdk.read.getGraphics({ sinceTick = this.tick() - 10 } = {})` | Spot graphics on tiles (a boss's ground attack), newest last. |
| `sdk.read.getClientEvents({ method, sinceSerial = 0, limit = 100 } = {})` | Everything else the client was told, in order: `{ serial, tick, method, args }`. |
| `sdk.read.getChat({ types, from, limit = 100 } = {})` | Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters (game, typed, public, private, request, special); `limit` keeps the newest. |
| `sdk.read.getNewChat(options = {})` | Messages this SDK has not returned from getNewChat before. |
| `sdk.read.getChatFrom(name, limit = 100)` | Recent chat from one player. |
| `sdk.read.getGEState()` | The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. |
| `sdk.read.playerNamed(name)` | The handle of the player online by that name, or null. |
| `sdk.read.name(handle)` | A player's username. |
| `sdk.read.index(handle)` | The player's (or NPC's) index in the world's list, as a client addresses it in a click. |
| `sdk.read.npcId(handle)` | An NPC's type id (its definition), or -1 for a player. |
| `sdk.read.online(handle)` | Whether the player is in the world (logged in and placed). |
| `sdk.read.connected(handle)` | Whether a real player's client is still connected (a bot is always). |
| `sdk.read.location(handle)` | Where the player stands: `{ x, y, z }`. |
| `sdk.read.teleporting(handle)` | Whether the player is teleporting. |
| `sdk.read.forceMoving(handle)` | Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. |
| `sdk.read.autoRetaliate(handle)` | Whether auto retaliate is on. |
| `sdk.read.runEnergy(handle)` | Run energy, 0 to 100. |
| `sdk.read.inventory(handle)` | The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. |
| `sdk.read.itemAmount(handle, itemId)` | How many of an item the player holds (stacks and single items together). |
| `sdk.read.inventorySlot(handle, itemId)` | The first inventory slot holding the item, or -1. |
| `sdk.read.inventoryFull(handle)` | Whether every inventory slot is taken. |
| `sdk.read.equipment(handle)` | The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. |
| `sdk.read.isPlayer(handle)` | Whether the handle is a player (an attacker or a target can also be an NPC). |
| `sdk.read.localPlayers(handle)` | The players this player's client shows (its local players), as handles. |
| `sdk.read.spellbook(handle)` | The player's spellbook: "normal", "ancient" or "lunar". |
| `sdk.read.nearbyPlayers(handle)` | The players near this one that the world updates it about (its update bucket), as handles. |
| `sdk.read.busy(handle)` | Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. |
| `sdk.read.hitpoints(handle)` | Exact hitpoints now (a client sees only a health bar, and only in combat). |
| `sdk.read.healthRatio(handle)` | The health bar a client draws over a player or NPC: the fraction of its hitpoints left, in the bar's 30 steps (1 = full). A client sees this of anyone; the exact hitpoints only of itself. |
| `sdk.read.overheadPrayers(handle)` | The prayers a client shows over a player's head (the overhead icon: protections, Smite, Redemption, Retribution), as an array of booleans indexed by prayer id like prayersOn; nothing else of another player's prayers. |
| `sdk.read.dying(handle)` | Whether the player is dying (its death animation is playing). |
| `sdk.read.level(handle, skill)` | A skill's current (boosted or drained) level: any player's, which a client cannot see. |
| `sdk.read.experience(handle, skill)` | A skill's experience. |
| `sdk.read.maxLevel(handle, skill)` | A skill's base level. |
| `sdk.read.frozen(handle)` | Whether the player is frozen (bound, iced, entangled). |
| `sdk.read.moving(handle)` | Whether the player's own tile changed within the last two ticks (what a client sees as walking). |
| `sdk.read.animating(handle)` | Whether the player's own character played an animation within the last few ticks (chopping, fishing, cooking: a client sees it work). |
| `sdk.read.onCooldown(handle, kind)` | Whether an action of this kind was just done and cannot be repeated yet, from what the client saw: "food" and "potion" (an item left the inventory under the eating animation within 3 ticks; a potion is an item named with its dose), "stun" (the "You've been stunned!" line within 5 ticks). |
| `sdk.read.teleblocked(handle)` | Whether the player is teleblocked. |
| `sdk.read.hasVengeance(handle)` | Whether the player has Vengeance cast on it (the next hit it takes is partly returned). |
| `sdk.read.vengeanceReady(handle)` | Whether Vengeance's cooldown is over for the player. |
| `sdk.read.prayerActive(handle, prayerId)` | Whether a prayer (by id: sdk.data.prayers) is on for any player. |
| `sdk.read.prayersOn(handle)` | Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). |
| `sdk.read.weaponInterface(handle)` | The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. |
| `sdk.read.staffEquipped(handle)` | Whether the player wields a staff (it may autocast). |
| `sdk.read.casting(handle)` | Whether the player was seen casting a combat spell in the last few ticks (the cast animation; a client never sees which spell). |
| `sdk.read.autocastSpell(handle)` | The combat spell the player autocasts, by name, or null. |
| `sdk.read.special(handle)` | The special attack of the weapon the player wields (sdk.data.special's record), or null. |
| `sdk.read.specialEnergy(handle)` | The player's special attack energy, in percent. |
| `sdk.read.specialActive(handle)` | Whether the player's special attack is switched on. |
| `sdk.read.specialStyle(handle)` | The combat style of the player's special attack ("melee", "ranged", "magic"), or null. |
| `sdk.read.target(handle)` | Who the player is attacking (a handle), or null. |
| `sdk.read.attacker(handle)` | Who last attacked the player and is still in combat with it (a handle), or null. |
| `sdk.read.interacting(handle)` | Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. |
| `sdk.read.running(handle)` | Whether the player is running now (its run setting, as the client's run orb shows it). |
| `sdk.read.runToggled(handle)` | Whether the player's run is switched on. |
| `sdk.read.npcsNear(handle, radius)` | NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. |
| `sdk.read.aboard(handle)` | Whether the player stands on a boat (its own screen shows the deck). |
| `sdk.read.boatAt(handle)` | The sea tile under the boat the player is aboard (`{ x, y, z }`), or null. |
| `sdk.read.presetsOpen(handle)` | Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. |
| `sdk.read.bankAmount(handle, itemId)` | The bank's items by id, over every tab: amounts, for a withdrawal plan. |
| `sdk.read.bankItems(handle)` | Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. |

### Source: static

| Signature | Description |
|---|---|
| `sdk.read.tileBlocked(handle, tile)` | Whether a tile is blocked for the player (walls, objects; its instance's own map). |
| `sdk.read.water(tile)` | Whether a tile is water. |
| `sdk.read.worldTag(tag)` | Whether the world has a tag in its definition ("pvp": a PvP world). |
| `sdk.read.wildernessHotspots()` | The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json): `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order. |
| `sdk.read.findObjects(handle, ids, { regionRadius = 1, z, ownArea = true } = {})` | Objects of these ids near the bot, from the bots' object index: `{ id, x, y, z }` each. `regionRadius` regions around it, on floor `z` (default its own); `ownArea: false` searches the open world rather than the bot's instance. |
| `sdk.read.objectOnRoute(handle, to, objectId, margin = 1)` | An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null. |
| `sdk.read.nearestIndexedObject(handle, ids, accept)` | The nearest indexed object of these ids anywhere (far regions too), `accept(id, x, y, z)` filtering: `{ x, y, z }` or null. |
| `sdk.read.objectExists(handle, object)` | Whether the object is still there (a felled tree, a depleted rock is another object). |
| `sdk.read.objectOptions(handle, object)` | The object's options (Chop down, Bank, Smelt...), in click order. |
| `sdk.read.objectsNamed(handle, names, maxTiles)` | Objects with one of these names within `maxTiles` on the bot's floor (fires, anyone's): `{ id, x, y, z }` each. |
| `sdk.read.npcClusters(kind, keys, from)` | The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name). `{ key, x, y, z, count, distance }` each, nearest first. |
| `sdk.read.objectSites(query = {})` | Where objects with this name are placed, anywhere in the world, as the wiki's map lists them: `{ name, id, x, y, z }` each (and `distance` with `near`). `query`: `name` (the object's name, or a RegExp), `near` ({ x, y, z? }) with `radius`, `limit` (default 50). Static placement (a bank booth, an anvil, a range, an altar); it does not say what is there now. Read live from the world's map. |
| `sdk.read.npcClusterKeys(kind)` | The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. |
| `sdk.read.slayerTaskMonsters(taskName)` | The names of the monsters that count for a Slayer task ("birds": chicken, duck...), as the game lists their spawns. |
| `sdk.read.agilityCourses()` | The Agility courses a lap can be run on, lowest level first: `{ key, name, level, obstacles: [{ index, objects }] }`, `objects` the obstacle's loc ids (alternatives share an index). Courses whose floors go in any order (the Agility Pyramid) or with an NPC or tile obstacle are left out. |
| `sdk.read.sailingDock()` | Where a first boat is moored: The Pandemonium's landing, `{ x, y, z }` (the wiki's map). |
| `sdk.read.salvageSites()` | Where shipwrecks can rise at sea, as the wiki's salvaging map shows them: `{ x, y, z, name, level }` for every wreck spot (`level`: the Sailing it takes). Static: it does not say which are raised now; that is seen by sailing near (a raised wreck is a "Shipwreck" loc with an Inspect option). |
| `sdk.read.fishingTool(tool)` | Whether a fishing tool name is one the fishing skill knows. |
| `sdk.read.fireNames()` | The names of fire objects food can be cooked on. |
| `sdk.read.logIds()` | The logs a fire can be lit with, by item id. |
| `sdk.read.smeltingRecipe({ bar, barId } = {})` | A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. |
| `sdk.read.catalogObjectIds(spec)` | The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). |
| `sdk.read.presetsLoadButton()` | The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). |
| `sdk.read.generalStoreShop(npc)` | The shop a general store keeper runs, by NPC, or null. |
| `sdk.read.bankBooths(handle, { regionRadius = 2 } = {})` | Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. |

### Source: own

| Signature | Description |
|---|---|
| `sdk.read.player()` | The live player object (for the runtime and the MCP; scripts read state through the SDK). |
| `sdk.read.takeMessages()` | Game messages since the last call, each once (the MCP's per-call view). |
| `sdk.read.takeClient()` | Client updates since the last call (the MCP's per-call view). |
| `sdk.read.self()` | This bot's own handle. |
| `sdk.read.client(handle)` | Bot-only: the client SDK a server bot clicks through when its script has none bound (the brain's support turn eating for any routine): an immediate SDK, each click acting at once. |
| `sdk.read.attribute(handle, key)` | A plugin's state on the player (a persisted attribute, saved with the player), as plain data, or null. Read only. |
| `sdk.read.setAttribute(handle, key, value)` | A plugin's state on the player itself: saves `value` (plain data) under `key` ("plugin:name") as a persisted attribute, so a script keeps what it knows about its own account with the account. Only the script's own player; never items, levels or anything else of the account (that is the plan's setup). |
| `sdk.read.forceChat(handle, text)` | Bot-only: text over the player's head, without a chat message. |
| `sdk.read.log(message, extra)` | Writes a line to the server log (`[bot] message`). |

## sdk.queries.*: queries

Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route). Calls only reads and other queries.

### sdk.queries.*

| Signature | Description |
|---|---|
| `sdk.queries.findPath(x, y, { exact = false } = {})` | The walking route to a tile on this plane, without walking it: `{ result, from, destination, tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate carries `door: true` and the `doors` there; doors are never opened. |
| `async sdk.queries.findPathWaypoints(x, y, maxWaypoints = 500)` | findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. |
| `sdk.queries.planTravel(x, y, z, { exact = false, avoid = [] } = {})` | A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor, joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports (plugins/player-sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests, varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } \| { kind: "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport keys (from a leg's `key`) to route around. |
| `sdk.queries.planSail(x, y, { tolerance = 2 } = {})` | A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js): `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or `{ result: "not-aboard" }`. actions.sailTo steers along it. |
| `sdk.queries.isDoorTemporarilyBlocked(x, y, z)` | Whether walkTo is avoiding the door on this tile (one that would not open). |
| `sdk.queries.inMulti(handle)` | Whether the player is standing in a multi-combat area. |
| `sdk.queries.canPray(handle, prayerId)` | Whether the player could switch a prayer (by id) on now: it has Prayer points, the level, and whatever else the prayer asks (a quest, an unlock, the world's rules). |
| `sdk.queries.maxHit(handle, kind)` | The player's max hit with its gear now, by the game's formula: "melee" or "ranged" (no special), or "volatile" (the Volatile nightmare staff special's base, before magic bonus). |
| `sdk.queries.strengthBonus(handle, style)` | The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. |
| `sdk.queries.attackReach(handle)` | How the player attacks this tick: `{ style, distance }`, the style of its combat method now (a spell, a special, its weapon) and the distance it attacks from. |
| `sdk.queries.attackDelay(handle)` | Ticks until the player's next attack is ready. |
| `sdk.queries.canWear(handle, itemId)` | Whether the player meets an item's requirements to wear it. |
| `sdk.queries.canCast(handle, spellName)` | Whether the player can cast a combat spell (by name) now: the spellbook it is in, the Magic level, and the runes and equipment the spell takes (a staff's runes count). |
| `sdk.queries.attackReadyIn(handle, ticks)` | Whether the player's next attack will be ready within `ticks` ticks. |
| `sdk.queries.projectileClear(handle, from, to)` | Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). |
| `sdk.queries.movementBlocked(handle)` | Whether something stops the player walking (a freeze, a stun, a cutscene). |
| `sdk.queries.canTeleport(handle, tile, wildernessLevel = 20)` | Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. |
| `sdk.queries.inWilderness(handle)` | Whether the player is in the Wilderness. |
| `sdk.queries.wildernessTile(tile)` | Whether a tile is in the Wilderness. |
| `sdk.queries.wildernessLevel(handle)` | The Wilderness level the player stands in (0 outside it). |
| `sdk.queries.wildernessLevelAt(x, y)` | The Wilderness level at a tile (0 outside it). |
| `sdk.queries.canAttack(attacker, target)` | Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). |
| `sdk.queries.measure(phase, fn)` | Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. |
| `sdk.queries.worldCycle()` | The world's tick counter (its process cycle). |
| `sdk.queries.questComplete(handle, name)` | Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. |
| `sdk.queries.canReachObject(handle, object)` | Whether the bot can walk to where it can use the object from here (a fence, a shut gate: no). |
| `sdk.queries.canReachEntity(handle, other)` | Whether the route finder can get `handle` into clicking reach of another entity (a player or an NPC in view). |
| `sdk.queries.routeExists(handle, spot, nowMs)` | Whether the route planner can get the bot to a far spot `{ x, y, z }`: true, false, or undefined while it is still planning (its per-tick budget is spent: ask again next tick). |
| `sdk.queries.fishingOption(npc, tool)` | The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. |
| `sdk.queries.cookable(handle)` | The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. |
| `sdk.queries.canBurn(handle, logId, { cutOnly = false } = {})` | Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). |
| `sdk.queries.fireTileClear(handle, tile)` | Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). |
| `sdk.queries.bestTool(handle, kind)` | The best tool ("axe", "pickaxe") the bot can use at its level on this world, by item id, or null. |
| `sdk.queries.membersWorld()` | Whether this is a members world. |
| `sdk.queries.membersArea(x, y)` | Whether the tile is members-only land on this world (a free world's land outside its f2p zones). |
| `sdk.queries.inLevelRange(a, b)` | Whether two players' combat levels are within the Wilderness level's range of each other. |

## sdk.write.*: writes

Raw writes: one message a client sends. The return value means sent, not done.

### sdk.write.*

| Signature | Description |
|---|---|
| `sdk.write.send(message)` | Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. |
| `sdk.write.sendNow(message)` | A client message acted on now, inside the caller's tick, through the same handlers a player's turn uses (animation stalls hold it, the trade lock drops it, interfaces close). For code that reads the result in the same tick: a server bot's turn script, such as PvP reacting to a hit. A player's own client cannot do this; their clicks wait for their turn (send). |
| `sdk.write.walk(x, y, run)` | Click a tile to walk there (run: force running on or off for this walk). |
| `sdk.write.interactLoc(x, y, id, option = 1)` | Click an option (label or 1-based number) on a map object. |
| `sdk.write.interactNpc(index, option = 1)` | Click an option (label or 1-based number) on an NPC by its index. |
| `sdk.write.talkToNpc(index)` | Click Talk-to on an NPC by index. |
| `sdk.write.interactPlayer(index, option = "Attack")` | Click Attack, Trade with, Follow (or a 1-based slot) on another player by index. |
| `sdk.write.pickup(x, y, itemId, option = "Take")` | Click Take (or another option) on a ground item. |
| `sdk.write.useItem(slot, option = 1)` | Click an inventory option (Eat, Wield, Bury, ...; default the first) on the item in `slot`. |
| `sdk.write.useItemSubOption(slot, option, subOption)` | An inventory option's submenu entry (Rub → a teleport destination). |
| `sdk.write.useEquipmentItem(slot)` | Click the worn item in equipment `slot` (Remove). |
| `sdk.write.dropItem(slot)` | Click Drop on an inventory slot. |
| `sdk.write.useItemOnItem(slot, targetSlot)` | Use an inventory slot on another. |
| `sdk.write.useItemOnLoc(slot, x, y, id)` | Use an inventory slot on a map object. |
| `sdk.write.useItemOnNpc(slot, index)` | Use an inventory slot on an NPC. |
| `sdk.write.useItemOnPlayer(slot, index)` | Use an inventory slot on a player. |
| `sdk.write.useItemOnGroundItem(slot, x, y, itemId)` | Use an inventory slot on a ground item. |
| `sdk.write.makeItem(item, amount = Messages.CREATION_MENU_MAX_QUANTITY)` | Make `amount` (1-28) of a production menu item, by its index or a name pattern. |
| `sdk.write.continueDialog()` | "Click here to continue" on the open dialogue. |
| `sdk.write.clickDialog(index = 0)` | Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. |
| `sdk.write.clickComponent(widgetId, buttonNum = 1)` | Click a component (packed group << 16 \| child) with an option number. |
| `sdk.write.clickComponentWithOption(widgetId, buttonNum, slot = -1, itemId = -1)` | Click a component's option on one of its slots (a bank or reward-chest item). |
| `sdk.write.clickInterfaceOption(widgetId, option, slot, itemId)` | Click a component by the option label its menu shows ("Withdraw-10", "Confirm"). |
| `sdk.write.closeModal()` | Close the open interface or dialogue (Escape). |
| `sdk.write.closeShop()` | Close the shop. |
| `sdk.write.countDialog(amount)` | Answer the open enter-amount prompt. |
| `sdk.write.textDialog(value)` | Answer the open text prompt (a name, a search). |
| `sdk.write.shopBuy(slot, amount = 1)` | One Buy click on shop stock `slot`: 1, 5, 10 or 50. |
| `sdk.write.shopSell(slot, amount = 1)` | One Sell click on inventory `slot`: 1, 5, 10 or 50. |
| `sdk.write.bankWithdraw(bankSlot, amount = 1)` | Withdraw from a bank slot (amount: 1, 5, 10, a number, or all). |
| `sdk.write.bankDeposit(slot, amount = 1)` | Deposit an inventory slot into the bank. |
| `sdk.write.bankDepositInventory()` | Click Deposit inventory in the bank. |
| `sdk.write.tradeRequest(index)` | Click Trade with on a player by index. |
| `sdk.write.offerItem(slot, quantity = 1)` | Offer the item in inventory `slot` on the open trade screen. |
| `sdk.write.retractItem(slot, quantity = 1)` | Take back the item in offer `slot`. |
| `sdk.write.acceptTrade()` | Accept the trade screen that is open (the first screen or the confirmation). |
| `sdk.write.declineTrade()` | Click Decline on the trade screen. |
| `sdk.write.setCombatStyle(slot)` | Combat style by its slot on the combat tab (0-3). |
| `sdk.write.specialAttack(offhand = false)` | Click the special attack bar (`offhand` for the offhand weapon's bar). |
| `sdk.write.togglePrayer(prayer)` | Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. |
| `sdk.write.autocastOff()` | Turn autocast off through the combat tab's autocast selector (one click). |
| `sdk.write.setRun(on)` | Switch running on or off. |
| `sdk.write.setAutoRetaliate(on)` | Switch auto retaliate on or off. |
| `sdk.write.spellOnNpc(index, spell)` | Cast a spell (by name) on an NPC by index. |
| `sdk.write.spellOnPlayer(index, spell)` | Cast a spell (by name) on a player by index. |
| `sdk.write.spellOnItem(slot, spell)` | Cast a spell (by name) on an inventory slot (alchemy, enchanting). |
| `sdk.write.spellOnLoc(x, y, id, spell)` | Cast a spell (by name) on a map object. |
| `sdk.write.spellOnGroundItem(x, y, itemId, spell)` | Cast a spell (by name) on a ground item (Telekinetic Grab). |
| `sdk.write.spellOnTarget(spell, target)` | Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. |
| `sdk.write.setTab(tab)` | Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. |
| `sdk.write.geSearch(query)` | Type a search into the Grand Exchange's item search prompt. |
| `sdk.write.acceptCharacterDesign({ gender, kits, colors })` | Submit a character design (gender 0/1, 7 kit ids, 5 colours). |
| `sdk.write.randomizeCharacterDesign()` | Randomize the character design screen's choices. |
| `sdk.write.worldEntityOption(index, clickType = 1)` | Click an option on a world entity (a ship) by index. |
| `sdk.write.setHeading(heading)` | Steer a boat at the helm: one of the 16 compass headings (0-15). |
| `sdk.write.emote(index, loop = false)` | Perform an emote by its index in the emote tab. |
| `sdk.write.movementInput(seq, dx, dy, rotation = 0, duration = 600, active = true, running = false)` | A held movement key (direction dx, dy for `duration` ms, `active` while a key is down). Not a walk: the server hands it to whatever mode listens for it (a boat's helm), and ignores it elsewhere. |
| `sdk.write.moveInventoryItem(from, to, widgetId)` | Drag an inventory item onto another slot (they swap places). |
| `sdk.write.moveBankItem(from, to, mode = "swap", tab)` | Drag a bank item to another slot, swapping or inserting (and into a tab). |
| `sdk.write.bankDepositEquipment()` | Click Deposit worn items in the bank. |
| `sdk.write.chatFilter(publicMode, privateMode, tradeMode)` | Set the chat filters: public, private and trade chat modes (0 on, 1 friends, 2 off, 3 hide...). |
| `sdk.write.clanChat(text, clanType = 0)` | Say something in the clan chat channel the player is in. |
| `sdk.write.clanChannelAction(action, name, value = 0)` | Kick, ban or mute a member of the clan channel (the player needs the rank). |
| `sdk.write.friendsChatAction(action)` | A friends chat or friends list click: `{ action: "join" \| "leave" \| "kick" \| "add_friend" \| "remove_friend" \| "set_friend_rank" \| "add_ignore" \| "remove_ignore", name?, rank? }`. |
| `sdk.write.reportAbuse(name, ruleId, mute = false)` | Report a player for breaking a rule (optionally muting them for the reporter). |
| `sdk.write.widgetOpenClose(action, groupId, modal)` | Open or close an interface group by id (a client plugin or hotkey opening a tab or modal). |
| `sdk.write.widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId = -1)` | Drag an item from one widget slot to another (a bank tab, an inventory slot, an equipment slot). |
| `sdk.write.examineNpc(id)` | Click Examine on an NPC by its type id. |
| `sdk.write.examineObject(id)` | Click Examine on a map object by its id. |
| `sdk.write.interactionStop()` | Cancel what the player is doing: stop walking, following, fighting and facing (a click on its own tile). |
| `sdk.write.face(target = {})` | Turn the character: to a camera rotation (0-2047) or towards a tile. |
| `sdk.write.localTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData)` | A raw interface trigger: a click on a child (and item) of a widget with the given option number (1-10). |
| `sdk.write.say(text)` | Public chat. Long text is split into lines the chatbox takes (80 characters). |
| `sdk.write.privateMessage(name, text)` | A private message to any online player. |
| `sdk.write.logout()` | Click the logout button (refused in combat, as for a player). |

## sdk.actions.*: actions

Derived writes: writes and waits composed, using queries and reads. They return what happened, checked in the game.

### sdk.actions.* Getting about

| Signature | Description |
|---|---|
| `async sdk.actions.walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z } = {})` | Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no walk gets there, it travels: the route joins the walking by the live game's stairs, ladders, shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel), and clicks each. Arrives within `tolerance` tiles, on floor `z` (default: this one). |
| `async sdk.actions.openDoor(target = /door\|gate/i)` | Open the nearest closed door or gate (or the one given). |
| `async sdk.actions.dismissBlockingUI()` | Close whatever stands in the way: dialogues are clicked through, modals closed. |
| `async sdk.actions.closeInterface()` | Close the open interface or dialogue, as its close button or Escape would. |
| `async sdk.actions.skipTutorial({ randomizeAppearance = true } = {})` | Make a new character's first steps: accept a random design if the designer is open. |
| `async sdk.actions.sailTo(x, y, tolerance = 3, { timeoutTicks = 2000, stop = true } = {})` | Sail the boat this player is aboard to within `tolerance` tiles of (x, y): the route over open water that keeps the whole hull off the land (sdk.planSail), steered by the helm's 16 headings, planned again when the boat is blown off, blocked or runs aground. The player must be at the helm (`interactLoc(/^Helm$/, "Navigate")`); the first heading starts the boat as the game's own setting says. On arrival it lowers the sails (`stop`, default true). Succeeds with `{ x, y }`, the sea tile reached; fails `not_aboard`, `cant_reach`, `aground` or `timeout`. |

### sdk.actions.* Clicking things

| Signature | Description |
|---|---|
| `async sdk.actions.interactLoc(target, option, { timeoutTicks = 30 } = {})` | Click an option on a map object and wait until the player settles. |
| `async sdk.actions.interactNpc(target, option, { timeoutTicks = 30 } = {})` | Click an option on an NPC and wait until the player settles. |
| `async sdk.actions.talkTo(target, { timeoutTicks = 30 } = {})` | Talk to an NPC (an sdk NPC entry, a name or a pattern), walking to it; returns once its dialogue opens. |
| `async sdk.actions.navigateDialog(choices = [], { timeoutTicks = 30 } = {})` | Work through a dialogue: each choice is an option index (0-based) or text to pick when an options dialogue shows; other dialogues are clicked through in between. |
| `async sdk.actions.useItemOnLoc(item, target, { timeoutTicks = 30 } = {})` | Use an inventory item on a map object (a furnace, a range, a door), walking to it. |
| `async sdk.actions.useItemOnNpc(item, target, { timeoutTicks = 30 } = {})` | Use an inventory item on an NPC, walking to it. |
| `async sdk.actions.useItemOnItem(item, other, { timeoutTicks = 10 } = {})` | Use one inventory item on another (a knife on logs, a needle on leather). |

### sdk.actions.* Items

| Signature | Description |
|---|---|
| `async sdk.actions.pickupItem(target, { timeoutTicks = 30 } = {})` | Pick up an item from the ground, walking to it; succeeds once it is in the inventory. |
| `async sdk.actions.dropItem(target, amount = "all")` | Drop matching items: `amount` stacks/slots, or "all". |
| `async sdk.actions.equipItem(target)` | Wield or wear an inventory item. |
| `async sdk.actions.unequipItem(target)` | Take off a worn item (by slot name, item or pattern). |
| `sdk.actions.getEquipment()` | What the player wears, as sdk.getEquipment. |
| `sdk.actions.findEquippedItem(pattern)` | The worn item matching a name or pattern, or null. |
| `async sdk.actions.eatFood(target)` | Eat (or drink) the given food, or the first edible item. |

### sdk.actions.* Combat and prayer

| Signature | Description |
|---|---|
| `async sdk.actions.attack(target, { timeoutTicks = 10 } = {})` | Attack an NPC (an sdk entry, a name or a pattern); succeeds once the player is fighting it. |
| `async sdk.actions.attackPlayer(target, { timeoutTicks = 10 } = {})` | Attack a player by name or entry; fails with the reason when the game refuses (level range, area). |
| `async sdk.actions.castSpell(target, spell, { timeoutTicks = 5 } = {})` | Cast a combat spell on an NPC (by name or entry). |
| `async sdk.actions.castSpellOnPlayer(target, spell, { timeoutTicks = 5 } = {})` | Cast a combat spell on a player. |
| `async sdk.actions.enchantItem(target, spell, { timeoutTicks = 5 } = {})` | Cast a spell on an inventory item (alchemy, enchanting). |
| `async sdk.actions.activatePrayer(prayer)` | Switch a prayer on (by name or id), if the player can use it. |
| `async sdk.actions.deactivatePrayer(prayer)` | Switch a prayer off. |
| `async sdk.actions.deactivateAllPrayers()` | Switch every active prayer off. |

### sdk.actions.* Skilling

| Signature | Description |
|---|---|
| `async sdk.actions.gather(target, option, { npc = false, until, timeoutTicks = 200 } = {})` | Gather from a map object (a tree, rock, fishing spot NPC) until `until` holds, the inventory is full, or the player stops: `{ gained: [{ name, count }], xp }`. |
| `async sdk.actions.chopTree(target = /tree/i)` | Chop a tree (nearest matching), until the logs arrive or the tree falls. |
| `async sdk.actions.mineRock(target = /rocks?/i, { timeoutTicks = 200 } = {})` | Mine a rock (nearest matching) until the ore arrives. |
| `async sdk.actions.fish(target = /fishing spot/i, option = "Net", { timeoutTicks = 300 } = {})` | Fish at a fishing spot with an option (Net, Bait, Lure, Harpoon, Cage) until a catch arrives. |
| `async sdk.actions.pickpocketNpc(target, { timeoutTicks = 10 } = {})` | Pickpocket an NPC; reports the loot or the stun. |
| `async sdk.actions.burnLogs(logs = /logs/i, { timeoutTicks = 20 } = {})` | Light logs with a tinderbox and wait for the fire. |
| `async sdk.actions.makeFromMenu(product, amount = 28, { timeoutTicks = 120 } = {})` | Choose `product` from the production (make-X) menu once it opens, and wait while the player makes it: `{ made }`. Used by every "use X on Y, pick from the menu" skill. |
| `async sdk.actions.fletchLogs(product, logs = /logs/i)` | Fletch logs into a product (arrow shafts, a shortbow …) with a knife, through the make menu. |
| `async sdk.actions.craftLeather(product, leather = /^leather$/i)` | Craft leather into a product (gloves, boots, a body …) with a needle and thread, through the make menu. |
| `async sdk.actions.stringAmulet(amulet = /amulet \(u\)/i)` | String an unstrung amulet with a ball of wool, from the crafting menu. |
| `async sdk.actions.smithAtAnvil(product, bar = /bar$/i)` | Use a bar on a nearby anvil, then pick `product` from its menu. |
| `async sdk.actions.craftJewelry(product, bar = /gold bar\|silver bar/i)` | Use a gold or silver bar on a nearby furnace, then pick `product` from its menu. |

### sdk.actions.* Banks and shops

| Signature | Description |
|---|---|
| `async sdk.actions.openBank({ timeoutTicks = 30 } = {})` | Open the nearest bank (a booth, chest or banker), walking to it. |
| `async sdk.actions.closeBank()` | Close the bank. |
| `async sdk.actions.depositItem(target, amount = -1)` | Deposit matching items; amount -1 (or "all") deposits every one. |
| `async sdk.actions.depositAll()` | Deposit the whole inventory into the open bank. |
| `async sdk.actions.setAutocast(spell)` | Autocast a combat spell by name through the combat tab's autocast selector (a short run of clicks); null turns autocast off. |
| `async sdk.actions.withdrawItem(target, amount = 1, { asNote = false } = {})` | Withdraw an item from the open bank: an amount, or as notes. |
| `async sdk.actions.openShop(target = /shop\|store\|general/i, { timeoutTicks = 30 } = {})` | Open a shop by its keeper (name or pattern), walking to them. |
| `async sdk.actions.closeShop()` | Close the shop. |
| `async sdk.actions.buyFromShop(target, amount = 1)` | Buy `amount` of a stock item in 50/10/5/1 clicks. |
| `async sdk.actions.sellToShop(target, amount = 1)` | Sell an amount of an inventory item to the open shop. |

### sdk.actions.* Trading with players

| Signature | Description |
|---|---|
| `async sdk.actions.tradeWith(target, { timeoutTicks = 30 } = {})` | Ask a player to trade; succeeds once the trade screen opens. |
| `async sdk.actions.offerTradeItems(items)` | Offer items on the open trade screen: `[{ item, amount }]` (amount "all" for every one). |
| `async sdk.actions.acceptTrade({ timeoutTicks = 50 } = {})` | Accept both trade screens; succeeds when the trade completes. |
| `async sdk.actions.declineTrade()` | Decline the open trade. |
| `async sdk.actions.trade(target, { give = [], accept = () => true, timeoutTicks = 100 } = {})` | Trade a player: give `give` (`[{ item, amount }]`) and accept when `accept(theirOffer)` allows. |
| `async sdk.actions.serveTrades({ forTicks = 1000, handle = async () => {}, accept = () => true } = {})` | Answer trade requests for `forTicks`: open each request, call `handle({ partner, sdk, actions })` to offer items, then accept if `accept(theirOffer)` allows. Returns the trades done. |

### sdk.actions.* The Grand Exchange

| Signature | Description |
|---|---|
| `async sdk.actions.openGE({ timeoutTicks = 30 } = {})` | Open the Grand Exchange at its clerks or a booth, walking there. |
| `sdk.actions.searchGE(query)` | Items whose name contains `query`, as the exchange's search lists them: `[{ id, name }]`. |
| `async sdk.actions.placeGEOffer({ type, item, quantity = 1, price, slot } = {})` | Place an offer: `{ type: "buy" \| "sell", item, quantity, price, slot? }`. The item is a name or id for a buy and an inventory item for a sale; price defaults to the guide price. |
| `async sdk.actions.cancelGEOffer(slot)` | Abort the offer in `slot`. |
| `async sdk.actions.collectGEOffer(slot)` | Collect one finished offer into the inventory. |
| `async sdk.actions.collectGE({ toBank = false } = {})` | Collect every finished offer (to the inventory, or `{ toBank: true }`). |

### sdk.actions.* Waits

| Signature | Description |
|---|---|
| `async sdk.actions.waitForIdle(timeoutTicks = 20)` | Wait until the player is doing nothing (not moving, animating or fighting). |
| `async sdk.actions.waitForSkillLevel(skill, level, timeoutTicks = 1000)` | Wait until a skill reaches a level. |
| `async sdk.actions.waitForInventoryItem(pattern, timeoutTicks = 50)` | Wait until an item matching a name or pattern is in the inventory. |
| `async sdk.actions.waitForDialogClose(timeoutTicks = 50)` | Wait until no dialogue is open. |

### sdk.actions.* Waits and composed clicks (the SDK's own)

| Signature | Description |
|---|---|
| `async sdk.actions.waitForReady()` | The state once the player is in the game: at once, as there is nothing to load. |
| `async sdk.actions.waitForStateUpdate()` | The state after the next game tick. |
| `async sdk.actions.wait(ticks = 1)` | Wait `ticks` game ticks; rs-sdk's form of waitForTicks. |
| `sdk.actions.clickTransport(transport)` | Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click opened a closed loc and the transport's own click is still to come. `{ error }` when nothing near offers it. |
| `sdk.actions.blockDoorTemporarily(x, y, z, ticks = 100)` | A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). |
| `sdk.actions.clickDialogByText(pattern)` | Pick the open dialogue's option whose text matches (exact first, then partial). |
| `async sdk.actions.waitForTicks(ticks = 1)` | Wait `ticks` game ticks. |
| `async sdk.actions.waitForCondition(predicate, timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait until `predicate(sdk)` is truthy, checked once per tick; returns its value. Throws after `timeoutTicks`. |
| `async sdk.actions.waitForStateChange(timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait for the next tick on which anything in this player's view changed. |
| `async sdk.actions.waitForChat({ from, matching, types, timeoutTicks = DEFAULT_WAIT_TICKS } = {})` | Wait for a chat message: `{ from, matching, types, timeoutTicks }`. |
| `async sdk.actions.waitForSettle(maxTicks = DEFAULT_WAIT_TICKS, target = null)` | Wait until the player settles: `arrived` (on `target`), `dialogue`/`interface` (input needed), `idle` (no activity on the same tile for 2 ticks; `stuck` when a target was given) or `timeout`. Returns `{ result, ticks, player }`. |
| `async sdk.actions.waitForTradeRequest(timeoutTicks = DEFAULT_WAIT_TICKS)` | Wait until someone asks this player to trade; returns the request. |
| `async sdk.actions.checkpoint()` | Throws when this SDK's execution was stopped; holds while it is paused. |

## Unclassified

_Nothing: every method fits a group._

## sdk.admin: server facts and actions (agent MCP only; a script never has it)

A bot script's SDK has `sdk.admin` (the bot-script runtime grants it, on its own player only). Code the agent MCP runs
(`execute_code`, `interject`, drafts) has it on any player. The MCP's player tools, sdk:create and sandboxed code get a
client's SDK, where reading `sdk.admin` throws.
Reads take any player or NPC; actions that change the game are a bot's own account setup
(a kit, a spawn). Everything a bot does in the game still goes through `sdk.write.*` clicks.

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
| `isBot(handle)` | Whether the player is a bot. |
| `instance(handle)` | A token for the instance the player is in (null in the open world): equal tokens, same instance. |
| `realPlayersInWilderness()` | Every player a PvP bot may hunt anywhere in the world: people (not bots) with a connected client, in the world, alive and in the Wilderness, in the world's own order. |
| `realPlayers()` | Every connected, logged-in player who is not a bot, anywhere in the world. |
| `allPlayers()` | Every logged-in player in the world, bots too, as handles. |
| `owner(handle)` | The username of the player a recruited bot belongs to (it follows and fights for them), or null. |

### Hitpoints, levels and timers

| Signature | Description |
|---|---|
| `hitpointsAfterPendingDamage(handle)` | The hitpoints the player will have once the hits already on their way land. |

### Combat

| Signature | Description |
|---|---|
| `recentDamagers(handle)` | Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a player who just died, the damage as it stood at the death. |
| `clearSpells(handle)` | Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. |
| `cancelSpecial(handle)` | Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). |
| `holdMovement(handle, ticks = 1)` | Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between hits, rather than the combat follow pulling it back); 0 ends the hold. |
| `damagedBy(handle, by)` | Whether `by` has dealt the player damage that still counts toward its kill. |
| `resetCombat(handle)` | Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). |
| `clearUnderAttack(handle)` | Bot-only: forgets who attacked the player, so it is no longer "under attack". |
| `clearDamageMap(handle)` | Bot-only: forgets the damage the player has taken, so no one has kill credit on it. |
| `setCombatFollowing(handle, target)` | Bot-only: the player follows `target` to attack it (null: stop). |
| `setInteraction(handle, target)` | Bot-only: the player interacts with (faces) `target`, or no one (null). |
| `faceNobody(handle)` | Bot-only: the player stops facing a tile or anyone it was turned to. |
| `clearInteraction(handle)` | Bot-only: the player stops interacting with and facing anyone. |
| `setFollowing(handle, target)` | Bot-only: the player follows `target` (null: stop). |

### Movement (bot-only: the bots' own movement requests, one route a turn)

| Signature | Description |
|---|---|
| `queueRoute(handle, x, y, options = {})` | Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs). The same tile asked again keeps the request. Marks the player's appearance for update. |
| `requestMove(handle, x, y, options = {})` | Bot-only: as queueRoute, without the appearance update. |
| `pendingMove(handle)` | The bot's pending movement request (its target, its failed path attempts), or null. |
| `dispatchMove(handle, request, state)` | Bot-only: walks a pending movement request now, this turn. |
| `clearMove(handle)` | Bot-only: drops the bot's pending movement request. |
| `stopWalking(handle)` | Bot-only: stops the player where it is (empties its walk queue). |
| `resetMovement(handle)` | Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued tasks (a skilling action), except a forced move under way (a ditch jump), which finishes. |

### Account setup (every account change: skills, items, kits, teleports, boosts...)

| Signature | Description |
|---|---|
| `setup(handle, setup)` | For code the agent MCP runs and the plan's own setup (never a script): changes the player's account with an account setup (skills, items, quests, hitpoints, godmode, location...: the format at the top of accounts/setup/Setup.AccountSetup.js, the agent MCP's run_plan setup). The whole setup is checked first; one that can't be applied whole changes nothing. `handle` is a player handle or an online player's name. Returns `{ ok: true, applied }` (what it did, in words) or `{ ok: false, error }`: it does not throw, so read `ok`. |
| `setNpcHitpoints(npc, hitpoints)` | Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight. `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or `{ ok: false, error }`. A script plays as a player does and never changes an NPC. |

### Events and timers (bot-only: world-level bot code that reacts to the game)

| Signature | Description |
|---|---|
| `on(event, handler)` | Bot-only: calls `handler(payload)` on each of the game's events by that name: its custom events ("combat:attack-started", "prayer:activated", "food:eaten", "player:dying") and "player:defeated" ({ killer, victim }, once a player has died). Players and NPCs in the payload are handles; the payload is a copy, so the handler only reads it. |
| `every(ticks, fn)` | Bot-only: runs `fn` every `ticks` game ticks, from the next one; returns a function that stops it. |
| `config(key)` | A value of the server's plugin config (world.json "pluginConfig"). |
| `ask(event, payload)` | Asks the server's plugins: emits a custom event with `payload` and returns the payload. |

### Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)

| Signature | Description |
|---|---|
| `approachObject(handle, object, options = {})` | Bot-only: a staged walk toward a far object; false when it is close enough to click. |
| `approachBlockedObject(handle, object, options = {})` | Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. |
