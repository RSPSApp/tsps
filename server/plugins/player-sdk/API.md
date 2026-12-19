# Player SDK API reference

> Generated from the source by `node scripts/player-sdk-api.cjs`. Do not edit by hand;
> `--check` (run by tests/player-sdk-api.test.cjs) fails when it is out of date.
> **`sdk` is only what a client can see and control; anything a player could not know or do is the plan's (`sdk.plan`).**
> How the SDK works, and what each group is for: [docs/player-sdk.md](../../docs/player-sdk.md).
> How to extend each namespace, and why every method records a reason (the **Why here** column; a method without one fails the build): [How to extend each namespace](../../docs/player-sdk.md#how-to-extend-each-namespace).
> What each namespace may and must never do, the decision table and what is still read from the server: [the hard rules](../../docs/player-sdk.md#the-namespaces-what-is-and-is-not-allowed).

## Who may call what

<a id="access"></a>

| Namespace | Saved bot script | Saved plan | `define_script` draft | `execute_code` / `bot_plan` run (agent MCP) |
|---|---|---|---|---|
| `sdk.read`, `sdk.queries`, `sdk.write`, `sdk.actions` | yes | no (plans are JSON and call no sdk) | yes | yes |
| `sdk.data` | yes | yes (the plan machinery reads it directly) | yes | yes |
| `sdk.admin` | no (it throws; `tests/bot-scripts-no-admin.test.cjs` guards the files) | no | no (drafts follow the saved-file rules) | yes, prototyping only |
| `sdk.plan` | no (it throws) | the engine runs plans; plans do not call it | no (it throws) | yes |

A `define_script` draft runs through the script runtime, which hides `sdk.admin` and `sdk.plan`: drafts follow the saved-file rules, and `execute_code` is the route for prototyping with admin. Each method below carries a **Who** label derived from its group: `script + draft + MCP` (the four client groups) or `MCP only` (admin, plan).

Every method lives in one of four groups on `sdk`:

| | Reads (what is) | Writes (what is done) |
|---|---|---|
| **Raw** (what the client has or does) | **`sdk.read.*`**: the packets the server sent, the cache and map, the script's own notes | **`sdk.write.*`**: one client message each |
| **Derived** (composed) | **`sdk.queries.*`**: reads plus the game's rules | **`sdk.actions.*`**: writes and waits composed |

Dependencies point one way: actions use queries, reads and writes; queries use only reads; a write sends exactly one client message.
A read's **source** is where its data comes from: `packets` (what the server sent this client), `static` (cache, map, wiki
knowledge) or `own` (the script's own notes and client). There is no `server` source. `async` methods must be awaited.

## sdk.read.*: reads

**Who: scripts, drafts and the agent MCP.**

Raw reads: what the server sent the client (packets), what the cache and map say (static), or the script's own notes. Each carries its source. Calls no write.

### Source: packets

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.read.isOnline()` | script + draft + MCP | packets: the connection and the game tick the client sees | Whether the player is online. |
| `sdk.read.tick()` | script + draft + MCP | packets: the connection and the game tick the client sees | The game tick now (the world's process cycle). |
| `sdk.read.getState({ radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | The whole client view in one object, as rs-sdk's getState(). Builds every part, so call the targeted reads (getInventory, findNearbyNpc, ...) in loops that run every tick. |
| `sdk.read.getStateAge()` | script + draft + MCP | packets: the tick of the last frame the client decoded | How many ticks old the state is: the ticks since the client was last sent its scene (its last TICK frame). |
| `sdk.read.getStateReceivedAt()` | script + draft + MCP | packets: when the last frame the client decoded arrived | When the client was last sent its scene (ms since epoch, as rs-sdk's), or now before the first. |
| `sdk.read.isConnected()` | script + draft + MCP | packets: the connection and the game tick the client sees | Whether the player is logged in. |
| `sdk.read.isAuthenticated()` | script + draft + MCP | packets: the connection and the game tick the client sees | Whether the player is logged in (rs-sdk: the gateway accepted the credentials). |
| `sdk.read.getConnectionState()` | script + draft + MCP | packets: the connection and the game tick the client sees | "connected" while the player is logged in, "disconnected" after. |
| `sdk.read.getPlayer()` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. |
| `sdk.read.getSkills()` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | Every skill: level, base level and experience. |
| `sdk.read.getSkill(name)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | One skill by name (case-insensitive), or null. |
| `sdk.read.getSkillXp(name)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | One skill's experience. |
| `sdk.read.getInventory()` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | The inventory: occupied slots with id, name, amount and options. |
| `sdk.read.getInventoryItem(slot)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | The item in an inventory slot, or null. |
| `sdk.read.findInventoryItem(pattern)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | The first inventory slot matching a name or pattern, or null. |
| `sdk.read.countInventoryItems(pattern)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | Total amount of matching items across every inventory slot. |
| `sdk.read.getEquipment()` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | What the player wears, by slot. |
| `sdk.read.getEquipmentItem(slot)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The item worn in a slot, or null. |
| `sdk.read.findEquipmentItem(pattern)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The worn item matching a name or pattern, or null. |
| `sdk.read.isBankOpen()` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | Whether the bank is open. |
| `sdk.read.getBankItems()` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | The open bank's items in display order; `slot` is what bank clicks use. Empty when closed. |
| `sdk.read.getBankItem(slot)` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | The item in a bank slot, or null. |
| `sdk.read.findBankItem(pattern)` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | The first bank slot matching a name or pattern, or null. |
| `sdk.read.getClan(clanType = 0)` | script + draft + MCP | packets: the clan settings and clan channel packets, full and delta (ClientView clans) | A clan of one type as the clan packets told the client (CLANSETTINGS and CLANCHANNEL, full and delta): 0 your clan, 1 your Group Ironman group (affined), 2 a guest clan. `{ name, owner, members: [{ name, rank, muted, extraInfo }], vars: { id: value }, channel: { name, users: [{ name, rank, world }] } \| null }`, or null when the client has none of that type. |
| `sdk.read.getShop()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The open shop: name, currency and stock (slot, name, count, price), or null. |
| `sdk.read.getNearbyNpcs({ radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | NPCs the player can see within `radius` tiles: index, id, name, position, options, health. |
| `sdk.read.getNearbyNpc(index)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The visible NPC with this index, or null. |
| `sdk.read.findNearbyNpc(pattern, { radius = DEFAULT_RADIUS, option } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The best name match (shortest name, then nearest); `option` keeps only NPCs offering it. |
| `sdk.read.getNearbyPlayers({ radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Other players the player can see within `radius` tiles. |
| `sdk.read.findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The nearest visible player matching a name or pattern, or null. |
| `sdk.read.getNearbyLocs({ radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Map objects with options within `radius` tiles: id, name, position, options. |
| `sdk.read.getNearbyLoc(x, y, id)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The map object with this id on this tile, or null. |
| `sdk.read.findNearbyLoc(pattern, { radius = DEFAULT_RADIUS, withOption, option } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | A loc by name; `withOption` (rs-sdk's name) or `option` keeps only locs offering it. |
| `sdk.read.getGroundItems({ radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Items on the ground within `radius` tiles that this player can see. |
| `sdk.read.findGroundItem(pattern, { radius = DEFAULT_RADIUS } = {})` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The nearest ground item matching a name or pattern, or null. |
| `sdk.read.scanNearbyLocs(radius = 32)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | rs-sdk's wider scans: the same reads with a larger radius (at most 64 tiles). |
| `sdk.read.scanGroundItems(radius = 32)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Ground items within a wider radius than getGroundItems' default. |
| `sdk.read.scanFindNearbyLoc(pattern, radius = 32)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The nearest map object matching a name or pattern within a wider radius. |
| `sdk.read.scanFindGroundItem(pattern, radius = 32)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The nearest ground item matching a name or pattern within a wider radius. |
| `sdk.read.getWorldEntities()` | script + draft + MCP | packets: the world-entity info and rebuild packets (boats in view, their fine position and heading), the own boat's sailing varbits | Boats and other world entities the client draws. |
| `sdk.read.getDialog()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The open chatbox dialogue: kind, speaker, text and options, or null. |
| `sdk.read.getPrompt()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The open input prompt (`{ kind: "amount" \| "text", title }`) or null. |
| `sdk.read.getCreationMenu()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The open production (make-X) menu: `{ title, items: [{ index, id, name }] }`, or null. |
| `sdk.read.getTradeState()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | What the trade screens show: state, partner, both offers. |
| `sdk.read.getCombatStyle()` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The selected attack style: its combat-tab button (slot) and fight type name. |
| `sdk.read.getPrayerState()` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | Prayer points and the prayers switched on, by name. |
| `sdk.read.getActivePrayers()` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | The names of the prayers that are on. |
| `sdk.read.isPrayerActive(prayer)` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | Whether a prayer (name or id) is on. |
| `sdk.read.getInterfaces()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | Every interface mounted right now, as the packets told the client: `{ groupId, target, targetUid, type }`, target as "group:child". |
| `sdk.read.isInterfaceOpen(groupId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | Whether an interface group is open. |
| `sdk.read.getWidgetText(widgetId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The last text sent to a widget (packed group << 16 \| child), or null. |
| `sdk.read.getWidgetActions(widgetId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The option labels sent for a widget (packed uid), or null. |
| `sdk.read.getWidgetState(widgetId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | What the client was told about a widget's look: colour, model, position, angle, animation, flags, heads. Empty fields are null. |
| `sdk.read.getWidgetScripts()` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The client scripts the server ran lately: `{ tick, scriptId, args, when }`, newest last. |
| `sdk.read.interfaceName(groupId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | An interface's name in the cache (`bank`), by group id; null when the cache has none. |
| `sdk.read.interfaceComponents(groupId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The interface's static layout from the cache: every named component, `{ id, uid, name }`. |
| `sdk.read.componentName(widgetId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | `interface:component` for a packed widget uid (`bank:items`), from the cache, or null. |
| `sdk.read.componentId(name)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | The packed widget uid of `interface:component`, from the cache, or null. |
| `sdk.read.getWidgetItems(widgetIdOrInventoryId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | Items shown in a widget (a reward chest, a party list, a shop) or in a numbered inventory. |
| `sdk.read.isWidgetHidden(widgetId)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | Whether a widget (group << 16 \| child) is hidden. |
| `sdk.read.getVarp(id)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | A varp's value, as the client was told it. |
| `sdk.read.getVarbit(id)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | A varbit's value, as the client was told it. |
| `sdk.read.getTemplateTile(x = this.#here().x, y = this.#here().y, z = this.#here().z)` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | The map tile an instance tile copies (what the client's region rebuild tells it: each chunk's template), as { x, y, z }; the tile itself outside an instance. Turned chunks give null. |
| `sdk.read.getInstanceTile(x, y, z = 0)` | script + draft + MCP | packets: the region rebuild's template palette (which source chunk, plane and rotation each instance chunk shows) | The tile of the player's instance that copies a map tile (getTemplateTile's other way), or null. |
| `sdk.read.getHintArrow()` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | The hint arrow the client shows, or null. |
| `sdk.read.getProjectiles({ sinceTick = this.tick() - 10 } = {})` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | Projectiles sent to this client, newest last; `sinceTick` keeps the recent ones. |
| `sdk.read.getGraphics({ sinceTick = this.tick() - 10 } = {})` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | Spot graphics on tiles (a boss's ground attack), newest last. |
| `sdk.read.getClientEvents({ method, sinceSerial = 0, limit = 100 } = {})` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | Everything else the client was told, in order: `{ serial, tick, method, args }`. |
| `sdk.read.getChat({ types, from, limit = 100 } = {})` | script + draft + MCP | packets: the chat message packets (ClientView chat) | Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters (game, typed, public, private, request, special); `limit` keeps the newest. |
| `sdk.read.getNewChat(options = {})` | script + draft + MCP | packets: the chat message packets (ClientView chat) | Messages this SDK has not returned from getNewChat before. |
| `sdk.read.getChatFrom(name, limit = 100)` | script + draft + MCP | packets: the chat message packets (ClientView chat) | Recent chat from one player. |
| `sdk.read.getGEState()` | script + draft + MCP | packets: the map, hint, projectile, graphic and event packets (ClientView) | The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. |
| `sdk.read.playerNamed(name)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The handle of the player online by that name, or null. |
| `sdk.read.name(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | A player's username. |
| `sdk.read.index(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The player's (or NPC's) index in the world's list, as a client addresses it in a click. |
| `sdk.read.npcId(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | An NPC's type id (its definition), or -1 for a player. |
| `sdk.read.online(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Whether the player is in the world (logged in and placed). |
| `sdk.read.connected(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Whether a real player's client is still connected (a bot is always). |
| `sdk.read.location(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Where the player stands: `{ x, y, z }`. |
| `sdk.read.teleporting(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player is teleporting. |
| `sdk.read.forceMoving(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. |
| `sdk.read.autoRetaliate(handle)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | Whether auto retaliate is on. |
| `sdk.read.runEnergy(handle)` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | Run energy, 0 to 100. |
| `sdk.read.inventory(handle)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. |
| `sdk.read.itemAmount(handle, itemId)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | How many of an item the player holds (stacks and single items together). |
| `sdk.read.inventorySlot(handle, itemId)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | The first inventory slot holding the item, or -1. |
| `sdk.read.inventoryFull(handle)` | script + draft + MCP | packets: the inventory container packets (ClientView inventory) | Whether every inventory slot is taken. |
| `sdk.read.equipment(handle)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. |
| `sdk.read.isPlayer(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Whether the handle is a player (an attacker or a target can also be an NPC). |
| `sdk.read.localPlayers(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The players this player's client shows (its local players), as handles. |
| `sdk.read.spellbook(handle)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | The player's spellbook: "normal", "ancient" or "lunar". |
| `sdk.read.nearbyPlayers(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The players near this one that the world updates it about (its update bucket), as handles. |
| `sdk.read.busy(handle)` | script + draft + MCP | packets: the interface mount, widget text, item and script packets (ClientView widgets) | Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. |
| `sdk.read.hitpoints(handle)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | Exact hitpoints now (a client sees only a health bar, and only in combat). |
| `sdk.read.healthRatio(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The health bar a client draws over a player or NPC: the fraction of its hitpoints left, in the bar's 30 steps (1 = full). A client sees this of anyone; the exact hitpoints only of itself. |
| `sdk.read.overheadPrayers(handle)` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | The prayers a client shows over a player's head (the overhead icon: protections, Smite, Redemption, Retribution), as an array of booleans indexed by prayer id like prayersOn; nothing else of another player's prayers. |
| `sdk.read.dying(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player is dying (its death animation is playing). |
| `sdk.read.level(handle, skill)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | A skill's current (boosted or drained) level: any player's, which a client cannot see. |
| `sdk.read.experience(handle, skill)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | A skill's experience. |
| `sdk.read.maxLevel(handle, skill)` | script + draft + MCP | packets: the skill levels and xp the server sent (ClientView skills) | A skill's base level. |
| `sdk.read.frozen(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player is frozen (bound, iced, entangled). |
| `sdk.read.moving(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player's own tile changed within the last two ticks (what a client sees as walking). |
| `sdk.read.animating(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player's own character played an animation within the last few ticks (chopping, fishing, cooking: a client sees it work). |
| `sdk.read.onCooldown(handle, kind)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether an action of this kind was just done and cannot be repeated yet, from what the client saw: "food" and "potion" (an item left the inventory under the eating animation within 3 ticks; a potion is an item named with its dose), "stun" (the "You've been stunned!" line within 5 ticks). |
| `sdk.read.teleblocked(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player is teleblocked. |
| `sdk.read.hasVengeance(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether the player has Vengeance cast on it (the next hit it takes is partly returned). |
| `sdk.read.vengeanceReady(handle)` | script + draft + MCP | packets: the effect, animation and hitsplat packets the server sent (ClientView effects) and the client scene entry | Whether Vengeance's cooldown is over for the player. |
| `sdk.read.prayerActive(handle, prayerId)` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | Whether a prayer (by id: sdk.data.prayers) is on for any player. |
| `sdk.read.prayersOn(handle)` | script + draft + MCP | packets: the prayer varbits the server sent (ClientView) and the head icons on the client scene | Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). |
| `sdk.read.weaponInterface(handle)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. |
| `sdk.read.staffEquipped(handle)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | Whether the player wields a staff (it may autocast). |
| `sdk.read.casting(handle)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | Whether the player was seen casting a combat spell in the last few ticks (the cast animation; a client never sees which spell). |
| `sdk.read.autocastSpell(handle)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | The combat spell the player autocasts, by name, or null. |
| `sdk.read.special(handle)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The special attack of the weapon the player wields (sdk.data.special's record), or null. |
| `sdk.read.specialEnergy(handle)` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | The player's special attack energy, in percent. |
| `sdk.read.specialActive(handle)` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | Whether the player's special attack is switched on. |
| `sdk.read.specialStyle(handle)` | script + draft + MCP | packets: the equipment container packets and the varps the server set (ClientView) | The combat style of the player's special attack ("melee", "ranged", "magic"), or null. |
| `sdk.read.target(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Who the player is attacking (a handle), or null. |
| `sdk.read.attacker(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Who last attacked the player and is still in combat with it (a handle), or null. |
| `sdk.read.interacting(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. |
| `sdk.read.running(handle)` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | Whether the player is running now (its run setting, as the client's run orb shows it). |
| `sdk.read.runToggled(handle)` | script + draft + MCP | packets: the run energy, weight and varp packets (ClientView) | Whether the player's run is switched on. |
| `sdk.read.npcsNear(handle, radius)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. |
| `sdk.read.aboard(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | Whether the player stands on a boat (its own screen shows the deck). |
| `sdk.read.boatAt(handle)` | script + draft + MCP | packets: the client scene: the players and NPCs the player sync and NPC info packets put in view, the locs of the region rebuild and loc packets, the ground items of the object packets (Scene.PlayerSdk.js) | The sea tile under the boat the player is aboard (`{ x, y, z }`), or null. |
| `sdk.read.presetsOpen(handle)` | script + draft + MCP | packets: the varp and varbit packets (ClientView widgets.vars) | Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. |
| `sdk.read.bankAmount(handle, itemId)` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | The bank's items by id, over every tab: amounts, for a withdrawal plan. |
| `sdk.read.bankItems(handle)` | script + draft + MCP | packets: the bank interface mount and its item container packets (ClientView bank) | Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. |

### Source: own

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.read.player()` | script + draft + MCP | own: the script's own notes and client | The live player object (for the runtime and the MCP; scripts read state through the SDK). |
| `sdk.read.takeMessages()` | script + draft + MCP | own: the script's own notes and client | Game messages since the last call, each once (the MCP's per-call view). |
| `sdk.read.takeClient()` | script + draft + MCP | own: the script's own notes and client | Client updates since the last call (the MCP's per-call view). |
| `sdk.read.self()` | script + draft + MCP | own: the script's own notes and client | This bot's own handle. |
| `sdk.read.client(handle)` | script + draft + MCP | own: the script's own notes and client | Bot-only: the client SDK a server bot clicks through when its script has none bound (the brain's support turn eating for any routine). Its clicks queue for the bot's turn, as a client's do. |
| `sdk.read.attribute(handle, key)` | script + draft + MCP | own: the script's own notes and client | A plugin's state on the player (a persisted attribute, saved with the player), as plain data, or null. Read only. |
| `sdk.read.setAttribute(handle, key, value)` | script + draft + MCP | own: the script's own notes and client | A plugin's state on the player itself: saves `value` (plain data) under `key` ("plugin:name") as a persisted attribute, so a script keeps what it knows about its own account with the account. Only the script's own player; never items, levels or anything else of the account (that is the plan's setup). |
| `sdk.read.forceChat(handle, text)` | script + draft + MCP | own: the script's own notes and client | Bot-only: text over the player's head, without a chat message. |
| `sdk.read.log(message, extra)` | script + draft + MCP | own: the script's own notes and client | Writes a line to the server log (`[bot] message`). |

## sdk.queries.*: queries

**Who: scripts, drafts and the agent MCP.**

Derived reads: what a player works out from reads and the game's rules (can I attack, what is the best tool, a route). Calls only reads and other queries.

### sdk.queries.*

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.queries.getGroup()` | script + draft + MCP | derived from read.getClan | The Group Ironman group as its tab draws it (clan type 1): `{ name, leader, size, prestige, lives, members: [{ name, leader, online, world, prestige }] }`, or null outside a group. online/world from the clan channel; a member's prestige star is extra-info bit 28; size, group prestige and Hardcore lives are clan settings 37, 39 and 41 (gim_sidepanel's scripts). |
| `sdk.queries.accountMode()` | script + draft + MCP | derived from read.getVarbit | The account type the client shows (the ironman varbit): "none", "ironman", "ultimate", "hardcore", "group", "group-hardcore" or "group-unranked"; null when the cache does not name the varbit. |
| `sdk.queries.questStates(query = {})` | script + draft + MCP | derived from read.getVarp, read.getVarbit | The quest list and its overviews: `{ name, state, members, difficulty, requirements, startNpc, start }` per quest. `state` is "not_started", "in_progress" or "complete" (the quest's var as sent, against the cache row's states); `requirements` (`skills` by name, `quests` by name, `questPoints`, `combat`) is in `unmetRequirements`' shape; `start` is the overview's "Show on Map" point. `query`: `name` (one quest), `state` (only quests in it). |
| `sdk.queries.questPoints()` | script + draft + MCP | derived from read.getVarp | The quest points the quest tab shows (varp 101). |
| `sdk.queries.diaryStates(query = {})` | script + draft + MCP | derived from read.getVarbit | The achievement diary tab, per diary tier: `{ diary, name, tier, done, total, complete, claimed, tasks }`. `done` is how many of the tier's tasks are done, as sent (the client is not told which); `tasks` are the journal's texts. `query`: `diary` ("varrock"), `tier` ("easy"). |
| `sdk.queries.getGroupStorage()` | script + draft + MCP | derived from read.isInterfaceOpen, read.getWidgetItems | The Group Ironman group storage while it is open (interface shared_bank): its items as the client draws them, from inventory inv_group_temp, `[{ slot, id, name, count }]`; null when it is not open. |
| `sdk.queries.findPath(x, y, { exact = false } = {})` | script + draft + MCP | derived from read.player, queries.isDoorTemporarilyBlocked | The walking route to a tile on this plane, without walking it: `{ result, from, destination, tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate carries `door: true` and the `doors` there; doors are never opened. |
| `async sdk.queries.findPathWaypoints(x, y, maxWaypoints = 500)` | script + draft + MCP | derived from queries.findPath | findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. |
| `sdk.queries.unmetRequirements(requirement = {})` | script + draft + MCP | derived from read.player | The requirements this player does not meet, as readable reasons (`[]`: it meets them all), checked as planTravel checks a transport's: from what the client was sent (its skill levels, what it carries and wears, the quest list's and the diary tab's variables). `requirement`: `{ skills, items, quests, varbits, varps }`, each in the transports' own format (`skills: "40 Agility; 30 Thieving"`, `items: "1925=1\|ROPE=1"`, `quests: "Dragon Slayer I"`, `varbits: "4560>2"`), or friendlier: `skills: { agility: 40 }`, `quests: ["Dragon Slayer I"]`, `items: [{ id: 954, count: 1 }]` (all of them). |
| `sdk.queries.planTravel(x, y, z, options = {})` | script + draft + MCP | derived from read.player | A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor, joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports (plugins/player-sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests, varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } \| { kind: "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport keys (from a leg's `key`) to route around. `maxExpansions` bounds each search (a quick "is it near" check): a search it stops is `{ result: "no-route", reason: "search-limit" }`, not remembered. actions.planRoute is the same plan spread over game ticks. `reach` (0 to 10 tiles) ends the route that close to (x, y), as a player stands across a bank booth or a counter from the NPC behind it: a route to a tile no one can stand on (a banker, a booth) is then one search that arrives, not a search of the whole map that never does. Default: within 1 tile; `exact` means 0. |
| `sdk.queries.planSail(x, y, { tolerance = 2 } = {})` | script + draft + MCP | derived from read.getWorldEntities, the static deck map (boats.json), the sailable-sea rule | A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js): `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or `{ result: "not-aboard" }`. actions.sailTo steers along it. |
| `sdk.queries.isDoorTemporarilyBlocked(x, y, z)` | script + draft + MCP | derived from read.tick | Whether walkTo is avoiding the door on this tile (one that would not open). |
| `sdk.queries.inMulti(handle)` | script + draft + MCP | derived from read.location | Whether the player is standing in a multi-combat area. |
| `sdk.queries.canPray(handle, prayerId)` | script + draft + MCP | derived from read.level, read.maxLevel, read.getVarbit | Whether the player could switch a prayer (by id) on now: it has Prayer points, the Prayer and Defence levels, and the unlock its slot needs as the prayer book shows it (the Knight Waves, a prayer scroll). |
| `sdk.queries.maxHit(handle, kind)` | script + draft + MCP | derived from read.prayerActive, read.level, queries.strengthBonus | The player's max hit with its gear now, by the game's formula: "melee" or "ranged" (no special), or "volatile" (the Volatile nightmare staff special's base, before magic bonus). |
| `sdk.queries.strengthBonus(handle, style)` | script + draft + MCP | derived from read.equipment | The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. |
| `sdk.queries.attackReach(handle)` | script + draft + MCP | derived from read.casting, read.autocastSpell | How the player attacks this tick: `{ style, distance }`, the style of its combat method now (a spell, a special, its weapon) and the distance it attacks from. |
| `sdk.queries.attackDelay(handle)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Ticks until the player's next attack is ready. |
| `sdk.queries.canWear(handle, itemId)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the player meets an item's requirements to wear it. |
| `sdk.queries.canCast(handle, spellName)` | script + draft + MCP | derived from read.spellbook, read.inventory, read.equipment, read.level | Whether the player can cast a combat spell (by name) now: the spellbook it is in, the Magic level, and the runes and equipment the spell takes (a staff's runes count). |
| `sdk.queries.attackReadyIn(handle, ticks)` | script + draft + MCP | derived from queries.attackDelay | Whether the player's next attack will be ready within `ticks` ticks. |
| `sdk.queries.tileBlocked(handle, tile)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | Whether a tile is blocked for the player (walls, objects; its instance's own map). |
| `sdk.queries.water(tile)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | Whether a tile is water. |
| `sdk.queries.projectileClear(handle, from, to)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). |
| `sdk.queries.movementBlocked(handle)` | script + draft + MCP | derived from read.frozen, read.onCooldown | Whether something stops the player walking (a freeze, a stun, a cutscene). |
| `sdk.queries.canTeleport(handle, tile, wildernessLevel = 20)` | script + draft + MCP | derived from read.busy, queries.movementBlocked, queries.inWilderness, queries.wildernessLevel, read.teleblocked | Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. |
| `sdk.queries.worldTag(tag)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | Whether the world has a tag in its definition ("pvp": a PvP world). |
| `sdk.queries.inWilderness(handle)` | script + draft + MCP | derived from read.location, queries.wildernessTile | Whether the player is in the Wilderness. |
| `sdk.queries.wildernessTile(tile)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether a tile is in the Wilderness. |
| `sdk.queries.wildernessLevel(handle)` | script + draft + MCP | derived from read.location | The Wilderness level the player stands in (0 outside it). |
| `sdk.queries.wildernessLevelAt(x, y)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | The Wilderness level at a tile (0 outside it). |
| `sdk.queries.canAttack(attacker, target)` | script + draft + MCP | derived from read.isPlayer, read.dying, read.healthRatio, queries.inMulti, read.attacker, read.location, ... | Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). |
| `sdk.queries.measure(phase, fn)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. |
| `sdk.queries.worldCycle()` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | The world's tick counter (its process cycle). |
| `sdk.queries.questComplete(handle, name)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. |
| `sdk.queries.findObjects(handle, ids, { regionRadius = 1, z, ownArea = true } = {})` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | Objects of these ids near the bot, from the bots' object index: `{ id, x, y, z }` each. `regionRadius` regions around it, on floor `z` (default its own); `ownArea: false` searches the open world rather than the bot's instance. |
| `sdk.queries.objectOnRoute(handle, to, objectId, margin = 1)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null. |
| `sdk.queries.nearestIndexedObject(handle, ids, accept)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | The nearest indexed object of these ids anywhere (far regions too), `accept(id, x, y, z)` filtering: `{ x, y, z }` or null. |
| `sdk.queries.objectExists(handle, object)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | Whether the object is still there (a felled tree, a depleted rock is another object). |
| `sdk.queries.objectOptions(handle, object)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons) | The object's options (Chop down, Bank, Smelt...), in click order. |
| `sdk.queries.objectsNamed(handle, names, maxTiles)` | script + draft + MCP | a rule over the map and the object catalogue (collision, object index, map icons), with the scene's loc packets for what changed | Objects with one of these names within `maxTiles` on the bot's floor (fires, anyone's): `{ id, x, y, z }` each. |
| `sdk.queries.canReachObject(handle, object)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the bot can walk to where it can use the object from here (a fence, a shut gate: no). |
| `sdk.queries.canReachEntity(handle, other)` | script + draft + MCP | derived from read.location, read.npcId | Whether the route finder can get `handle` into clicking reach of another entity (a player or an NPC in view). |
| `sdk.queries.routeExists(handle, spot, nowMs)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the route planner can get the bot to a far spot `{ x, y, z }`: true, false, or undefined while it is still planning (its per-tick budget is spent: ask again next tick). |
| `sdk.queries.fishingOption(npc, tool)` | script + draft + MCP | derived from read.npcId | The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. |
| `sdk.queries.cookable(handle)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. |
| `sdk.queries.canBurn(handle, logId, { cutOnly = false } = {})` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). |
| `sdk.queries.fireTileClear(handle, tile)` | script + draft + MCP | a rule over the map's locs and the decoded scene's loc packets (a fire is a loc the client was sent) | Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). |
| `sdk.queries.bestTool(handle, kind, { among = null } = {})` | script + draft + MCP | derived from read.inventory, read.equipment, read.level, queries.membersWorld | The best tool ("axe", "pickaxe") the bot can use at its level on this world, by item id, or null. Of the tools it holds (worn or carried); with `{ among: [itemIds] }`, of those instead, held or not: which of the tools it could get (a shop's stock) it could use, as a player reads the wiki's tool table before buying (a level-36 woodcutter buys an adamant axe, not a bronze one). |
| `sdk.queries.generalStoreShop(npc)` | script + draft + MCP | a rule over the cache and the wiki-style game tables (static data a client also has) | The shop a general store keeper runs, by NPC, or null. |
| `sdk.queries.bankBooths(handle, { regionRadius = 2 } = {})` | script + draft + MCP | a rule over the bank interface mount and its item container packets (ClientView bank) | Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. |
| `sdk.queries.membersWorld()` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether this is a members world. |
| `sdk.queries.membersArea(x, y)` | script + draft + MCP | a rule over constants, the cache and the map (no live read) | Whether the tile is members-only land on this world (a free world's land outside its f2p zones). |
| `sdk.queries.inLevelRange(a, b)` | script + draft + MCP | derived from read.location | Whether two players' combat levels are within the Wilderness level's range of each other. |

## sdk.write.*: writes

**Who: scripts, drafts and the agent MCP.**

Raw writes: one message a client sends. The return value means sent, not done.

### sdk.write.*

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.write.send(message)` | script + draft + MCP | sends the one client message it is given (the generic fallback) | Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. It is queued and acted on at the start of the player's turn, as a client's click is: a bot's brain runs before the players' turns, so a click it makes is acted on in the same tick, and its result is seen in the next update, as a client sees it. |
| `sdk.write.walk(x, y, run)` | script + draft + MCP | sends one `move` client message | Click a tile to walk there (run: force running on or off for this walk). |
| `sdk.write.interactLoc(x, y, id, option = 1)` | script + draft + MCP | sends one `object_option` client message | Click an option (label or 1-based number) on a map object. |
| `sdk.write.interactNpc(index, option = 1)` | script + draft + MCP | sends one `npc_option` client message | Click an option (label or 1-based number) on an NPC by its index. |
| `sdk.write.talkToNpc(index)` | script + draft + MCP | sends one `npc_option` client message (the Talk-to option, as interactNpc) | Click Talk-to on an NPC by index. |
| `sdk.write.interactPlayer(index, option = "Attack")` | script + draft + MCP | sends one `player_option` client message | Click Attack, Trade with, Follow (or a 1-based slot) on another player by index. |
| `sdk.write.pickup(x, y, itemId, option = "Take")` | script + draft + MCP | sends one `ground_item_action` client message | Click Take (or another option) on a ground item. |
| `sdk.write.useItem(slot, option = 1)` | script + draft + MCP | sends one `inventory_action` client message | Click an inventory option (Eat, Wield, Bury, ...; default the first) on the item in `slot`. |
| `sdk.write.useItemSubOption(slot, option, subOption)` | script + draft + MCP | sends one `inventory_action` client message | An inventory option's submenu entry (Rub → a teleport destination). |
| `sdk.write.useEquipmentItem(slot)` | script + draft + MCP | sends one `widget_action` client message | Click the worn item in equipment `slot` (Remove). |
| `sdk.write.dropItem(slot)` | script + draft + MCP | sends one `widget_action` client message | Click Drop on an inventory slot. |
| `sdk.write.useItemOnItem(slot, targetSlot)` | script + draft + MCP | sends one `inventory_use_on` client message | Use an inventory slot on another. |
| `sdk.write.useItemOnLoc(slot, x, y, id)` | script + draft + MCP | sends one `inventory_use_on` client message | Use an inventory slot on a map object. |
| `sdk.write.useItemOnNpc(slot, index)` | script + draft + MCP | sends one `inventory_use_on` client message | Use an inventory slot on an NPC. |
| `sdk.write.useItemOnPlayer(slot, index)` | script + draft + MCP | sends one `inventory_use_on` client message | Use an inventory slot on a player. |
| `sdk.write.useItemOnGroundItem(slot, x, y, itemId)` | script + draft + MCP | sends one `inventory_use_on` client message | Use an inventory slot on a ground item. |
| `sdk.write.makeItem(item, amount = Messages.CREATION_MENU_MAX_QUANTITY)` | script + draft + MCP | sends one `dialogue_continue` client message | Make `amount` (1-28) of a production menu item, by its index or a name pattern. |
| `sdk.write.continueDialog()` | script + draft + MCP | sends one `dialogue_continue` client message | "Click here to continue" on the open dialogue. |
| `sdk.write.clickDialog(index = 0)` | script + draft + MCP | sends one `dialogue_continue` client message | Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. |
| `sdk.write.clickComponent(widgetId, buttonNum = 1)` | script + draft + MCP | sends one `widget_action` client message | Click a component (packed group << 16 \| child) with an option number. |
| `sdk.write.clickComponentWithOption(widgetId, buttonNum, slot = -1, itemId = -1)` | script + draft + MCP | sends one `widget_action` client message | Click a component's option on one of its slots (a bank or reward-chest item). |
| `sdk.write.clickInterfaceOption(widgetId, option, slot, itemId)` | script + draft + MCP | sends one `widget_action` client message | Click a component by the option label its menu shows ("Withdraw-10", "Confirm"). |
| `sdk.write.closeModal()` | script + draft + MCP | sends one `interface_close` client message | Close the open interface or dialogue (Escape). |
| `sdk.write.closeShop()` | script + draft + MCP | sends one `interface_close` client message (closing the shop interface) | Close the shop. |
| `sdk.write.countDialog(amount)` | script + draft + MCP | sends one `dialogue_amount` client message | Answer the open enter-amount prompt. |
| `sdk.write.textDialog(value)` | script + draft + MCP | sends one `dialogue_input` client message | Answer the open text prompt (a name, a search). |
| `sdk.write.shopBuy(slot, amount = 1)` | script + draft + MCP | sends one `widget_action` client message | One Buy click on shop stock `slot`: 1, 5, 10 or 50. |
| `sdk.write.shopSell(slot, amount = 1)` | script + draft + MCP | sends one `inventory_action` client message | One Sell click on inventory `slot`: 1, 5, 10 or 50. |
| `sdk.write.bankWithdraw(bankSlot, amount = 1)` | script + draft + MCP | sends one `widget_action` client message | Withdraw from a bank slot (amount: 1, 5, 10, a number, or all). |
| `sdk.write.bankDeposit(slot, amount = 1)` | script + draft + MCP | sends one `inventory_action` client message | Deposit an inventory slot into the bank. |
| `sdk.write.bankWear(slot)` | script + draft + MCP | sends one `widget_action` client message | Wear or Wield an inventory slot from the open bank's side panel (its worn view): the bank stays open. |
| `sdk.write.bankDepositInventory()` | script + draft + MCP | sends one `widget_action` client message | Click Deposit inventory in the bank. |
| `sdk.write.tradeRequest(index)` | script + draft + MCP | sends one `player_option` client message (the Trade with option) | Click Trade with on a player by index. |
| `sdk.write.offerItem(slot, quantity = 1)` | script + draft + MCP | sends one `inventory_action` client message | Offer the item in inventory `slot` on the open trade screen. |
| `sdk.write.retractItem(slot, quantity = 1)` | script + draft + MCP | sends one `trade_action` client message | Take back the item in offer `slot`. |
| `sdk.write.acceptTrade()` | script + draft + MCP | sends one `trade_action` client message | Accept the trade screen that is open (the first screen or the confirmation). |
| `sdk.write.declineTrade()` | script + draft + MCP | sends one `trade_action` client message | Click Decline on the trade screen. |
| `sdk.write.setCombatStyle(slot)` | script + draft + MCP | sends one `widget_action` client message | Combat style by its slot on the combat tab (0-3). |
| `sdk.write.specialAttack(offhand = false)` | script + draft + MCP | sends one `widget_action` client message | Click the special attack bar (`offhand` for the offhand weapon's bar). |
| `sdk.write.togglePrayer(prayer)` | script + draft + MCP | sends one `widget_action` client message | Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. |
| `sdk.write.autocastOff()` | script + draft + MCP | sends one `widget_action` client message | Turn autocast off through the combat tab's autocast selector (one click). |
| `sdk.write.setRun(on)` | script + draft + MCP | sends one `varp_transmit` client message | Switch running on or off. |
| `sdk.write.setAutoRetaliate(on)` | script + draft + MCP | sends one `varp_transmit` client message | Switch auto retaliate on or off. |
| `sdk.write.spellOnNpc(index, spell)` | script + draft + MCP | sends one `widget_action` client message | Cast a spell (by name) on an NPC by index. |
| `sdk.write.spellOnPlayer(index, spell)` | script + draft + MCP | sends one `widget_action` client message | Cast a spell (by name) on a player by index. |
| `sdk.write.spellOnItem(slot, spell)` | script + draft + MCP | sends one `widget_action` client message | Cast a spell (by name) on an inventory slot (alchemy, enchanting). |
| `sdk.write.spellOnLoc(x, y, id, spell)` | script + draft + MCP | sends one `widget_action` client message | Cast a spell (by name) on a map object. |
| `sdk.write.spellOnGroundItem(x, y, itemId, spell)` | script + draft + MCP | sends one `widget_action` client message | Cast a spell (by name) on a ground item (Telekinetic Grab). |
| `sdk.write.spellOnTarget(spell, target)` | script + draft + MCP | sends one `widget_action` client message | Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. |
| `sdk.write.setTab(tab)` | script + draft + MCP | sends nothing: a side tab is client-side only (kept so rs-sdk scripts keep working) | Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. |
| `sdk.write.geSearch(query)` | script + draft + MCP | sends one `dialogue_input` client message (the typed search text) | Type a search into the Grand Exchange's item search prompt. |
| `sdk.write.acceptCharacterDesign({ gender, kits, colors })` | script + draft + MCP | sends one `appearance` client message | Submit a character design (gender 0/1, 7 kit ids, 5 colours). |
| `sdk.write.randomizeCharacterDesign()` | script + draft + MCP | sends one `appearance` client message (a random design, as accepting the character creation screen) | Randomize the character design screen's choices. |
| `sdk.write.worldEntityOption(index, clickType = 1)` | script + draft + MCP | sends one `world_entity_option` client message | Click an option on a world entity (a ship) by index. |
| `sdk.write.setHeading(heading)` | script + draft + MCP | sends one `set_heading` client message | Steer a boat at the helm: one of the 16 compass headings (0-15). |
| `sdk.write.emote(index, loop = false)` | script + draft + MCP | sends one `emote` client message | Perform an emote by its index in the emote tab. |
| `sdk.write.movementInput(seq, dx, dy, rotation = 0, duration = 600, active = true, running = false)` | script + draft + MCP | sends one `movement_input` client message | A held movement key (direction dx, dy for `duration` ms, `active` while a key is down). Not a walk: the server hands it to whatever mode listens for it (a boat's helm), and ignores it elsewhere. |
| `sdk.write.moveInventoryItem(from, to, widgetId)` | script + draft + MCP | sends one `inventory_move` client message | Drag an inventory item onto another slot (they swap places). |
| `sdk.write.moveBankItem(from, to, mode = "swap", tab)` | script + draft + MCP | sends one `bank_move` client message | Drag a bank item to another slot, swapping or inserting (and into a tab). |
| `sdk.write.bankDepositEquipment()` | script + draft + MCP | sends one `bank_deposit_equipment` client message | Click Deposit worn items in the bank. |
| `sdk.write.chatFilter(publicMode, privateMode, tradeMode)` | script + draft + MCP | sends one `chat_filter` client message | Set the chat filters: public, private and trade chat modes (0 on, 1 friends, 2 off, 3 hide...). |
| `sdk.write.clanChat(text, clanType = 0)` | script + draft + MCP | sends one `clan_chat` client message | Say something in the clan chat channel the player is in. |
| `sdk.write.clanChannelAction(action, name, value = 0)` | script + draft + MCP | sends one `clan_channel_action` client message | Kick, ban or mute a member of the clan channel (the player needs the rank). |
| `sdk.write.friendsChatAction(action)` | script + draft + MCP | sends one `friends_chat_action` client message | A friends chat or friends list click: `{ action: "join" \| "leave" \| "kick" \| "add_friend" \| "remove_friend" \| "set_friend_rank" \| "add_ignore" \| "remove_ignore", name?, rank? }`. |
| `sdk.write.reportAbuse(name, ruleId, mute = false)` | script + draft + MCP | sends one `report_abuse` client message | Report a player for breaking a rule (optionally muting them for the reporter). |
| `sdk.write.widgetOpenClose(action, groupId, modal)` | script + draft + MCP | sends one `widget` client message | Open or close an interface group by id (a client plugin or hotkey opening a tab or modal). |
| `sdk.write.widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId = -1)` | script + draft + MCP | sends one `widget_drag` client message | Drag an item from one widget slot to another (a bank tab, an inventory slot, an equipment slot). |
| `sdk.write.examineNpc(id)` | script + draft + MCP | sends one `examine_npc` client message | Click Examine on an NPC by its type id. |
| `sdk.write.examineObject(id)` | script + draft + MCP | sends one `examine_object` client message | Click Examine on a map object by its id. |
| `sdk.write.interactionStop()` | script + draft + MCP | sends one `interaction_stop` client message | Cancel what the player is doing: stop walking, following, fighting and facing (a click on its own tile). |
| `sdk.write.face(target = {})` | script + draft + MCP | sends one `face` client message | Turn the character: to a camera rotation (0-2047) or towards a tile. |
| `sdk.write.localTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData)` | script + draft + MCP | sends one `local_trigger` client message | A raw interface trigger: a click on a child (and item) of a widget with the given option number (1-10). |
| `sdk.write.say(text)` | script + draft + MCP | sends one `chat` client message | Public chat. Long text is split into lines the chatbox takes (80 characters). |
| `sdk.write.privateMessage(name, text)` | script + draft + MCP | sends one `private_message` client message | A private message to any online player. |
| `sdk.write.logout()` | script + draft + MCP | sends one `logout` client message | Click the logout button (refused in combat, as for a player). |

## sdk.actions.*: actions

**Who: scripts, drafts and the agent MCP.**

Derived writes: writes and waits composed, using queries and reads. They return what happened, checked in the game.

### sdk.actions.* Getting about

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z, teleports = false, stopOnQuestion = false } = {})` | script + draft + MCP | composes writes: setRun; reads: tick, getPlayer; actions: dismissBlockingUI; waits | Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no walk gets there, it travels: the route joins the walking by the live game's stairs, ladders, shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel), and clicks each. Arrives within `tolerance` tiles, on floor `z` (default: this one). With `teleports`, the route may start with a teleport this player can cast (a spell or home teleport, its levels met and its runes in the bag or from a worn staff; a rune pouch is not counted) when that is quicker; off by default. With `stopOnQuestion`, a door or gate whose click asks a question (Femi at the Tree Gnome Stronghold's gate) stops the walk with `dialogue`, as a transport's question does: answer it (navigateDialog), then walk on. Off by default: the walk closes it and goes another way. |
| `async sdk.actions.planRoute(x, y, z, options = {})` | script + draft + MCP | composes queries: planTravel; reads: tick; waits (one plan spread over game ticks) | queries.planTravel(x, y, z, options), the same answer, spread over game ticks: it searches a slice at a time and waits a tick whenever the bots' shared share of this tick is spent, so a long or failing search never stalls the game. Use it for any plan whose route may be long or not exist; a script waits for it as for any action. |
| `async sdk.actions.openDoor(target = /door\|gate/i)` | script + draft + MCP | composes writes: interactLoc; reads: getNearbyLoc; actions: waitForSettle; waits | Open the nearest closed door or gate (or the one given). |
| `async sdk.actions.dismissBlockingUI()` | script + draft + MCP | composes writes: continueDialog, closeModal; reads: getDialog, getPlayer, getPrompt; actions: waitForTicks; waits | Close whatever stands in the way: dialogues are clicked through, modals closed. |
| `async sdk.actions.closeInterface()` | script + draft + MCP | composes writes: closeModal; actions: waitForTicks; waits | Close the open interface or dialogue, as its close button or Escape would. |
| `async sdk.actions.skipTutorial({ randomizeAppearance = true } = {})` | script + draft + MCP | composes writes: randomizeCharacterDesign; reads: isInterfaceOpen; actions: waitForTicks, dismissBlockingUI; waits | Make a new character's first steps: accept a random design if the designer is open. |
| `async sdk.actions.sailTo(x, y, tolerance = 3, { timeoutTicks = 2000, stop = true } = {})` | script + draft + MCP | composes writes: setHeading; queries: planSail; reads: tick, getWorldEntities; actions: interactLoc, waitForTicks; waits | Sail the boat this player is aboard to within `tolerance` tiles of (x, y): the route over open water that keeps the whole hull off the land (sdk.planSail), steered by the helm's 16 headings, planned again when the boat is blown off, blocked or runs aground. The player must be at the helm (`interactLoc(/^Helm$/, "Navigate")`); the first heading starts the boat as the game's own setting says. On arrival it lowers the sails (`stop`, default true). Succeeds with `{ x, y }`, the sea tile reached; fails `not_aboard`, `cant_reach`, `aground` or `timeout`. |

### sdk.actions.* Clicking things

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.interactLoc(target, option, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes actions: waitForSettle; waits | Click an option on a map object and wait until the player settles. |
| `async sdk.actions.interactNpc(target, option, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes actions: waitForSettle; waits | Click an option on an NPC and wait until the player settles. |
| `async sdk.actions.talkTo(target, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: talkToNpc; reads: getDialog, getChat; actions: waitForCondition; waits | Talk to an NPC (an sdk NPC entry, a name or a pattern), walking to it; returns once its dialogue opens. |
| `async sdk.actions.navigateDialog(choices = [], { timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: clickDialog, continueDialog; reads: tick, getDialog; actions: waitForTicks, clickDialogByText; waits | Work through a dialogue: each choice is an option index (0-based) or text to pick when an options dialogue shows; other dialogues are clicked through in between. |
| `async sdk.actions.useItemOnLoc(item, target, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes actions: waitForSettle; waits | Use an inventory item on a map object (a furnace, a range, a door), walking to it. |
| `async sdk.actions.useItemOnNpc(item, target, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes actions: waitForSettle; waits | Use an inventory item on an NPC, walking to it. |
| `async sdk.actions.useItemOnItem(item, other, { timeoutTicks = 10 } = {})` | script + draft + MCP | composes actions: waitForSettle; waits | Use one inventory item on another (a knife on logs, a needle on leather). |

### sdk.actions.* Items

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.pickupItem(target, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: pickup; reads: findGroundItem, countInventoryItems; actions: waitForCondition; waits | Pick up an item from the ground, walking to it; succeeds once it is in the inventory. |
| `async sdk.actions.dropItem(target, amount = "all")` | script + draft + MCP | composes actions: waitForTicks; waits | Drop matching items: `amount` stacks/slots, or "all". |
| `async sdk.actions.equipItem(target)` | script + draft + MCP | composes writes: useItem, bankWear; reads: getEquipment, isBankOpen; actions: waitForCondition; waits | Wield or wear an inventory item; with the bank open, from its side panel, and the bank stays open. |
| `async sdk.actions.unequipItem(target)` | script + draft + MCP | composes writes: useEquipmentItem; reads: findEquipmentItem, getEquipmentItem; actions: waitForCondition; waits | Take off a worn item (by slot name, item or pattern). |
| `sdk.actions.getEquipment()` | script + draft + MCP | composes reads: player | What the player wears, as sdk.getEquipment. |
| `sdk.actions.findEquippedItem(pattern)` | script + draft + MCP | composes reads: findEquipmentItem | The worn item matching a name or pattern, or null. |
| `async sdk.actions.eatFood(target)` | script + draft + MCP | composes writes: useItem; reads: getInventory, getPlayer; actions: waitForTicks; waits | Eat (or drink) the given food, or the first edible item. |

### sdk.actions.* Combat and prayer

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.attack(target, { timeoutTicks = 10 } = {})` | script + draft + MCP | composes writes: interactNpc; reads: getPlayer; actions: attackPlayer, waitForCondition; waits | Attack an NPC (an sdk entry, a name or a pattern); succeeds once the player is fighting it. |
| `async sdk.actions.attackPlayer(target, { timeoutTicks = 10 } = {})` | script + draft + MCP | composes writes: interactPlayer; reads: getPlayer; actions: waitForCondition; waits | Attack a player by name or entry; fails with the reason when the game refuses (level range, area). |
| `async sdk.actions.castSpell(target, spell, { timeoutTicks = 5 } = {})` | script + draft + MCP | composes writes: spellOnNpc; reads: getSkillXp; actions: waitForCondition; waits | Cast a combat spell on an NPC (by name or entry). |
| `async sdk.actions.castSpellOnPlayer(target, spell, { timeoutTicks = 5 } = {})` | script + draft + MCP | composes writes: spellOnPlayer; reads: getSkillXp; actions: waitForCondition; waits | Cast a combat spell on a player. |
| `async sdk.actions.enchantItem(target, spell, { timeoutTicks = 5 } = {})` | script + draft + MCP | composes writes: spellOnItem; reads: getSkillXp; actions: waitForCondition; waits | Cast a spell on an inventory item (alchemy, enchanting). |
| `async sdk.actions.activatePrayer(prayer)` | script + draft + MCP | composes writes: togglePrayer; reads: isPrayerActive; actions: waitForCondition; waits | Switch a prayer on (by name or id), if the player can use it. |
| `async sdk.actions.deactivatePrayer(prayer)` | script + draft + MCP | composes writes: togglePrayer; reads: isPrayerActive; actions: waitForCondition; waits | Switch a prayer off. |
| `async sdk.actions.deactivateAllPrayers()` | script + draft + MCP | composes reads: getActivePrayers; actions: deactivatePrayer; waits | Switch every active prayer off. |

### sdk.actions.* Skilling

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.gather(target, option, { npc = false, until, timeoutTicks = 200 } = {})` | script + draft + MCP | composes writes: interactNpc, interactLoc; reads: getInventory, getSkills, tick, getPlayer, getChat; actions: waitForTicks; waits | Gather from a map object (a tree, rock, fishing spot NPC) until `until` holds, the inventory is full, or the player stops: `{ gained: [{ name, count }], xp }`. |
| `async sdk.actions.chopTree(target = /tree/i)` | script + draft + MCP | composes reads: getInventory; actions: gather; waits | Chop a tree (nearest matching), until the logs arrive or the tree falls. |
| `async sdk.actions.mineRock(target = /rocks?/i, { timeoutTicks = 200 } = {})` | script + draft + MCP | composes actions: gather | Mine a rock (nearest matching) until the ore arrives. |
| `async sdk.actions.fish(target = /fishing spot/i, option = "Net", { timeoutTicks = 300 } = {})` | script + draft + MCP | composes actions: gather | Fish at a fishing spot with an option (Net, Bait, Lure, Harpoon, Cage) until a catch arrives. |
| `async sdk.actions.pickpocketNpc(target, { timeoutTicks = 10 } = {})` | script + draft + MCP | composes writes: interactNpc; reads: getSkillXp; actions: waitForSettle; waits | Pickpocket an NPC; reports the loot or the stun. |
| `async sdk.actions.burnLogs(logs = /logs/i, { timeoutTicks = 20 } = {})` | script + draft + MCP | composes writes: useItemOnItem; reads: getSkillXp; actions: waitForCondition; waits | Light logs with a tinderbox and wait for the fire. |
| `async sdk.actions.makeFromMenu(product, amount = 28, { timeoutTicks = 120 } = {})` | script + draft + MCP | composes writes: makeItem; reads: getCreationMenu, getInventory; actions: waitForCondition, waitForSettle; waits | Choose `product` from the production (make-X) menu once it opens, and wait while the player makes it: `{ made }`. Used by every "use X on Y, pick from the menu" skill. |
| `async sdk.actions.fletchLogs(product, logs = /logs/i)` | script + draft + MCP | composes writes: useItemOnItem; actions: makeFromMenu | Fletch logs into a product (arrow shafts, a shortbow …) with a knife, through the make menu. |
| `async sdk.actions.craftLeather(product, leather = /^leather$/i)` | script + draft + MCP | composes writes: useItemOnItem; actions: makeFromMenu | Craft leather into a product (gloves, boots, a body …) with a needle and thread, through the make menu. |
| `async sdk.actions.stringAmulet(amulet = /amulet \(u\)/i)` | script + draft + MCP | composes writes: useItemOnItem; actions: waitForSettle; waits | String an unstrung amulet with a ball of wool, from the crafting menu. |
| `async sdk.actions.smithAtAnvil(product, bar = /bar$/i, { timeoutTicks = 120 } = {})` | script + draft + MCP | composes writes: useItemOnLoc, clickComponent; reads: getCreationMenu, isInterfaceOpen, getInventory, getChat; actions: waitForCondition, waitForSettle, makeFromMenu; waits | Use a bar on a nearby anvil and smith `product` (a name or pattern: "Bronze dagger", /med helm/i) from the smithing grid, All of them; a bar that opens a make-X menu picks from that. |
| `async sdk.actions.craftJewelry(product, bar = /gold bar\|silver bar/i)` | script + draft + MCP | composes writes: useItemOnLoc; actions: makeFromMenu | Use a gold or silver bar on a nearby furnace, then pick `product` from its menu. |

### sdk.actions.* Banks and shops

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.openDepositBox({ timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: interactLoc; reads: findNearbyLoc, isInterfaceOpen, getChat; actions: waitForCondition; waits | Open the nearest bank deposit box (its Deposit option), walking to it. With it open, depositItem and depositAll deposit into it as they do into the bank; nothing can be withdrawn. |
| `async sdk.actions.openGroupStorage({ timeoutTicks = 10 } = {})` | script + draft + MCP | composes writes: clickComponent; reads: isInterfaceOpen, isBankOpen, getChat; actions: waitForCondition; waits | Open the Group Ironman group storage from the open bank (its Group Storage button), as a member of a group. |
| `async sdk.actions.withdrawFromGroupStorage(target, amount = 1)` | script + draft + MCP | composes writes: clickComponentWithOption, countDialog; reads: isInterfaceOpen, getWidgetItems; actions: waitForTicks; waits | Withdraw `amount` (1, 5, 10, any other number by X, -1 all) of an item from the open group storage into the backpack. |
| `async sdk.actions.depositToGroupStorage(target, amount = -1)` | script + draft + MCP | composes writes: clickComponentWithOption, countDialog; reads: isInterfaceOpen, getWidgetItems; actions: waitForTicks; waits | Deposit `amount` (1, 5, 10, any other number by X, -1 all) of an item from the backpack into the open group storage. |
| `async sdk.actions.saveGroupStorage()` | script + draft + MCP | composes writes: clickComponent; reads: isInterfaceOpen; actions: waitForTicks; waits | Save the group storage: what was moved while it was open is kept (closing it saves too). |
| `async sdk.actions.openBank({ timeoutTicks = 30, depositBox = false, tries = 3 } = {})` | script + draft + MCP | composes writes: interactLoc, interactNpc; reads: isBankOpen, getNearbyLocs, getNearbyNpcs, findNearbyLoc, getChat; actions: waitForCondition, openDepositBox; waits | Open the nearest bank, walking to it, as a player picks what offers it: any loc in view with a *Bank* option (a booth, a bank chest) or a bank chest's *Use* (Ferox Enclave, Castle Wars), or any NPC with a *Bank* option, whatever its name (a banker, Emerald Benedict, Jade, Fadli...): the nearest first, the next when one answers "I can't reach that!". With `depositBox`, a bank deposit box is the last one tried (`kind: "deposit_box"`: depositItem and depositAll work there, nothing can be withdrawn). |
| `async sdk.actions.closeBank()` | script + draft + MCP | composes reads: isBankOpen; actions: closeInterface | Close the bank, or a deposit box that is open in its place. |
| `async sdk.actions.depositItem(target, amount = -1)` | script + draft + MCP | composes writes: bankDeposit, clickComponentWithOption, countDialog; reads: isBankOpen, isInterfaceOpen; actions: waitForTicks; waits | Deposit matching items; amount -1 (or "all") deposits every one. |
| `async sdk.actions.depositAll()` | script + draft + MCP | composes writes: bankDepositInventory, clickComponent; reads: isBankOpen, isInterfaceOpen; actions: waitForTicks; waits | Deposit the whole inventory into the open bank. |
| `async sdk.actions.setAutocast(spell)` | script + draft + MCP | composes writes: autocastOff, send | Autocast a combat spell by name through the combat tab's autocast selector (a short run of clicks); null turns autocast off. |
| `async sdk.actions.withdrawItem(target, amount = 1, { asNote = false } = {})` | script + draft + MCP | composes writes: clickComponent, bankWithdraw, countDialog; reads: isBankOpen, getBankItems, findBankItem, getVarbit, getInventory, ...; actions: waitForTicks, waitForCondition; waits | Withdraw an item from the open bank: an amount, or as notes. |
| `async sdk.actions.openShop(target = /shop\|store\|general/i, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: interactNpc; reads: getShop, getChat; actions: waitForCondition; waits | Open a shop by its keeper (name or pattern), walking to them. |
| `async sdk.actions.closeShop()` | script + draft + MCP | composes reads: getShop; actions: closeInterface | Close the shop. |
| `async sdk.actions.buyFromShop(target, amount = 1)` | script + draft + MCP | composes writes: shopBuy; reads: getShop, countInventoryItems; actions: waitForTicks; waits | Buy `amount` of a stock item in 50/10/5/1 clicks. |
| `async sdk.actions.sellToShop(target, amount = 1)` | script + draft + MCP | composes writes: shopSell; reads: getShop, countInventoryItems; actions: waitForTicks; waits | Sell an amount of an inventory item to the open shop. |

### sdk.actions.* Trading with players

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.tradeWith(target, { timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: tradeRequest; reads: getTradeState; actions: waitForCondition; waits | Ask a player to trade; succeeds once the trade screen opens. |
| `async sdk.actions.offerTradeItems(items)` | script + draft + MCP | composes writes: offerItem; reads: getTradeState, countInventoryItems; actions: waitForTicks; waits | Offer items on the open trade screen: `[{ item, amount }]` (amount "all" for every one). |
| `async sdk.actions.acceptTrade({ timeoutTicks = 50 } = {})` | script + draft + MCP | composes reads: tick, getTradeState; actions: waitForTicks; waits | Accept both trade screens; succeeds when the trade completes. |
| `async sdk.actions.declineTrade()` | script + draft + MCP | composes reads: getTradeState; actions: waitForTicks; waits | Decline the open trade. |
| `async sdk.actions.trade(target, { give = [], accept = () => true, timeoutTicks = 100 } = {})` | script + draft + MCP | composes reads: getTradeState; actions: tradeWith, offerTradeItems, declineTrade, waitForTicks, acceptTrade; waits | Trade a player: give `give` (`[{ item, amount }]`) and accept when `accept(theirOffer)` allows. |
| `async sdk.actions.serveTrades({ forTicks = 1000, handle = async () => {}, accept = () => true } = {})` | script + draft + MCP | composes reads: tick, getTradeState; actions: waitForTradeRequest, tradeWith, waitForTicks, declineTrade, acceptTrade; waits | Answer trade requests for `forTicks`: open each request, call `handle({ partner, sdk, actions })` to offer items, then accept if `accept(theirOffer)` allows. Returns the trades done. |

### sdk.actions.* The Grand Exchange

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.openGE({ timeoutTicks = 30 } = {})` | script + draft + MCP | composes writes: interactNpc, interactLoc; reads: getGEState, findNearbyNpc, findNearbyLoc; actions: waitForCondition; waits | Open the Grand Exchange at its clerks or a booth, walking there. |
| `sdk.actions.searchGE(query)` | script + draft + MCP | queries the item names the cache holds (Messages.itemIdByName); sends nothing | Items whose name contains `query`, as the exchange's search lists them: `[{ id, name }]`. |
| `async sdk.actions.placeGEOffer({ type, item, quantity = 1, price, slot } = {})` | script + draft + MCP | composes writes: send, clickComponentWithOption, textDialog, countDialog, clickComponent; reads: getGEState; actions: openGE, waitForTicks, waitForCondition; waits | Place an offer: `{ type: "buy" \| "sell", item, quantity, price, slot? }`. The item is a name or id for a buy and an inventory item for a sale; price defaults to the guide price. |
| `async sdk.actions.cancelGEOffer(slot)` | script + draft + MCP | composes writes: clickComponent, clickComponentWithOption; reads: getGEState; actions: openGE, waitForTicks, waitForCondition; waits | Abort the offer in `slot`. |
| `async sdk.actions.collectGEOffer(slot)` | script + draft + MCP | composes writes: clickComponent, clickComponentWithOption; reads: getGEState; actions: openGE, waitForTicks; waits | Collect one finished offer into the inventory. |
| `async sdk.actions.collectGE({ toBank = false } = {})` | script + draft + MCP | composes writes: clickComponentWithOption; reads: getGEState; actions: openGE, waitForTicks; waits | Collect every finished offer (to the inventory, or `{ toBank: true }`). |

### sdk.actions.* Waits

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.waitForIdle(timeoutTicks = 20)` | script + draft + MCP | composes actions: waitForSettle; waits | Wait until the player is doing nothing (not moving, animating or fighting). |
| `async sdk.actions.waitForSkillLevel(skill, level, timeoutTicks = 1000)` | script + draft + MCP | composes reads: getSkill; actions: waitForCondition; waits | Wait until a skill reaches a level. |
| `async sdk.actions.waitForInventoryItem(pattern, timeoutTicks = 50)` | script + draft + MCP | composes reads: findInventoryItem; actions: waitForCondition; waits | Wait until an item matching a name or pattern is in the inventory. |
| `async sdk.actions.waitForDialogClose(timeoutTicks = 50)` | script + draft + MCP | composes reads: getDialog; actions: waitForCondition; waits | Wait until no dialogue is open. |

### sdk.actions.* Waits and composed clicks (the SDK's own)

| Signature | Who | Why here | Description |
|---|---|---|---|
| `async sdk.actions.waitForReady()` | script + draft + MCP | composes reads: getState; actions: checkpoint; waits | The state once the player is in the game: at once, as there is nothing to load. |
| `async sdk.actions.waitForStateUpdate()` | script + draft + MCP | composes reads: getState; actions: waitForTicks; waits | The state after the next game tick. |
| `async sdk.actions.wait(ticks = 1)` | script + draft + MCP | composes actions: waitForTicks; waits | Wait `ticks` game ticks; rs-sdk's form of waitForTicks. |
| `sdk.actions.clickTransport(transport)` | script + draft + MCP | composes writes: send; reads: player | Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click opened a closed loc and the transport's own click is still to come. `{ error }` when nothing near offers it. |
| `sdk.actions.blockDoorTemporarily(x, y, z, ticks = 100)` | script + draft + MCP | composes reads: tick | A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). |
| `sdk.actions.clickDialogByText(pattern)` | script + draft + MCP | composes writes: send; reads: getDialog, player | Pick the open dialogue's option whose text matches (exact first, then partial). |
| `async sdk.actions.waitForTicks(ticks = 1)` | script + draft + MCP | composes reads: tick; actions: checkpoint; waits | Wait `ticks` game ticks. |
| `async sdk.actions.waitForCondition(predicate, timeoutTicks = DEFAULT_WAIT_TICKS)` | script + draft + MCP | composes reads: tick; actions: checkpoint, waitForTicks; waits | Wait until `predicate(sdk)` is truthy, checked once per tick; returns its value. Throws after `timeoutTicks`. |
| `async sdk.actions.waitForStateChange(timeoutTicks = DEFAULT_WAIT_TICKS)` | script + draft + MCP | composes reads: getPlayer, getInventory, getDialog, player; actions: waitForCondition; waits | Wait for the next tick on which anything in this player's view changed. |
| `async sdk.actions.waitForChat({ from, matching, types, timeoutTicks = DEFAULT_WAIT_TICKS } = {})` | script + draft + MCP | composes reads: player, getChat; actions: waitForCondition; waits | Wait for a chat message: `{ from, matching, types, timeoutTicks }`. |
| `async sdk.actions.waitForSettle(maxTicks = DEFAULT_WAIT_TICKS, target = null)` | script + draft + MCP | composes reads: player, getPlayer, getChat; actions: waitForTicks; waits | Wait until the player settles: `arrived` (on `target`), `dialogue`/`interface` (input needed), `idle` (no activity on the same tile for 2 ticks; `stuck` when a target was given) or `timeout`. Returns `{ result, ticks, player }`. |
| `async sdk.actions.waitForTradeRequest(timeoutTicks = DEFAULT_WAIT_TICKS)` | script + draft + MCP | composes actions: waitForChat; waits | Wait until someone asks this player to trade; returns the request. |
| `async sdk.actions.checkpoint()` | script + draft + MCP | composes waits | Throws when this SDK's execution was stopped; holds while it is paused. Past CHECKPOINTS_PER_TICK in one tick it waits for the next: a loop whose every step is already done (attack, while fighting) never lets a tick pass, and stops the whole server. |

## sdk.data.*: static knowledge, by where it comes from

**Who: scripts, drafts, plans and the agent MCP.** Static knowledge only; never live state.

`cache`: what the client's cache defines. `db`: generated wiki knowledge (osrsreboxed-db). `server`: the last resort, facts only server content knows, exported to committed JSON; a ceiling that only goes down (`tests/player-sdk-data.test.cjs`). Nothing here is live state. The old `sdk.read.<name>` paths answer for one release with a deprecation warning.

### sdk.data.cache.*

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.data.cache.component(name)` | script + draft + plan + MCP | cache: the id of a component name, as the client's cache lists it (CacheDefinitions) | The cache's id for a component name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.interface(name)` | script + draft + plan + MCP | cache: the id of a interface name, as the client's cache lists it (CacheDefinitions) | The cache's id for a interface name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.inv(name)` | script + draft + plan + MCP | cache: the id of a inv name, as the client's cache lists it (CacheDefinitions) | The cache's id for a inv name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.items` | script + draft + plan + MCP | cache: item ids by their identifier name, from the cache dump | The entry `sdk.data.items` (Data.PlayerSdk.js): also `sdk.data.cache.items`. |
| `sdk.data.cache.loc(name)` | script + draft + plan + MCP | cache: the id of a loc name, as the client's cache lists it (CacheDefinitions) | The cache's id for a loc name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.npc(name)` | script + draft + plan + MCP | cache: the id of a npc name, as the client's cache lists it (CacheDefinitions) | The cache's id for a npc name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.obj(name)` | script + draft + plan + MCP | cache: the id of a obj name, as the client's cache lists it (CacheDefinitions) | The cache's id for a obj name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.objects` | script + draft + plan + MCP | cache: map object ids by their identifier name, from the cache dump | The entry `sdk.data.objects` (Data.PlayerSdk.js): also `sdk.data.cache.objects`. |
| `sdk.data.cache.objectSites(query = {})` | script + draft + plan + MCP | cache: the map and the object catalogue (collision, object index, map icons); a site's quests from LOC_QUESTS and the skills' own gate data (furnaces.json quests), with quest names from the quest registry | Where objects with this name are placed, anywhere in the world, as the wiki's map lists them: `{ name, id, x, y, z }` each (and `distance` with `near`; `quests` on a site the game refuses until those quests are done, such as Doric's anvils, or Cam Torum's Forge before Perilous Moons). `query`: `name` (the object's name, or a RegExp), `near` ({ x, y, z? }) with `radius`, `limit` (default 50). Static placement (a bank booth, an anvil, a range, an altar); it does not say what is there now. Read live from the world's map. An exact `name` that no clickable loc has also finds locs with no option that a player uses items on (the Cauldron of Thunder); a RegExp finds clickable ones. A multiloc with no name of its own (the Restless Ghost's altar) is listed under its variants' names, and a site listed by a look other than its default carries `variant: true`: a player may see another there (the Bush-or-Bank-chest at 3220,3217). |
| `sdk.data.cache.varbit(name)` | script + draft + plan + MCP | cache: the id of a varbit name, as the client's cache lists it (CacheDefinitions) | The cache's id for a varbit name, or null (Data.PlayerSdk.js). |
| `sdk.data.cache.varp(name)` | script + draft + plan + MCP | cache: the id of a varp name, as the client's cache lists it (CacheDefinitions) | The cache's id for a varp name, or null (Data.PlayerSdk.js). |

### sdk.data.db.*

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.data.db.drops(query = {})` | script + draft + plan + MCP | db: the wiki's monster drop tables (npc-drops.json and its shared tables), as a player looks them up | What monsters drop, as the wiki lists it (static: npc-drops.json and its shared tables). `query.npc` (an NPC id or name): that NPC's drops, `[{ id, name, rarity, tertiary?, notes? }]`, likeliest first; a name covers every NPC of that name (a Zombie of each level), each item at its highest chance among them, as an NPC's alternative tables (members' or free-to-play worlds, on or off task) are. `query.item` (an item id or name): who drops it, `[{ npc: { id, name }, rarity }]`, likeliest first. `rarity` is the chance per kill (null when the wiki gives none; "Always" is 1); a shared table's extra rolls are not counted. A tertiary drop (a clue scroll, an ensouled head, a pet) has `tertiary: true` and the wiki's `notes` on when it drops. |
| `sdk.data.db.item` | script + draft + plan + MCP | db: an item's definition as the cache and the wiki give it (bonuses, slot, GE value, ranged ammunition) | The entry `sdk.data.item` (Data.PlayerSdk.js): also `sdk.data.db.item`. |
| `sdk.data.db.itemValue(item)` | script + draft + plan + MCP | db: the cache's item definitions and the Grand Exchange guide prices (what the GE, a price check and the Wiki show) | What an item is worth, as a player looks it up (the Grand Exchange guide price and the high alchemy value, the Wiki's prices): `{ id, name, guide, highAlch }` for one of it, or null for no such item. `item`: an id, or an item record with `id` (from the inventory, the bank or the ground). Multiply by the stack's amount for a stack's worth. |
| `sdk.data.db.shops(query = {})` | script + draft + plan + MCP | db: the game's shop list (shops.json: each shop's keepers and stock), as the wiki lists it | The game's shops, as the wiki lists them: `{ id, name, currency, generalStore, keepers: [{ id, name }], stock: [{ id, name, amount }] }`. `query`: `item` (an item id or name: shops that stock it), `name` (the shop's name, or a RegExp). Where a keeper stands is `npcClusters("shops", [shopName.toLowerCase()])`. The price is the shop's own: read it in the shop interface (its Value option). |

### sdk.data.server.*

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.data.server.agilityCourses()` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the obstacle order and object ids are the Agility plugin's own tables | The Agility courses a lap can be run on, lowest level first: `{ key, name, level, obstacles: [{ index, objects }] }`, `objects` the obstacle's loc ids (alternatives share an index). Courses whose floors go in any order (the Agility Pyramid) or with an NPC or tile obstacle are left out. |
| `sdk.data.server.canWearWithStats` | script + draft + plan + MCP | server: the PvP presets' wear check (a rule over the item requirements), content only the server knows; to move to the cache or the db or be exported (N3) | The entry `sdk.data.canWearWithStats` (Data.PlayerSdk.js): also `sdk.data.server.canWearWithStats`. |
| `sdk.data.server.catalogObjectIds(spec)` | script + draft + plan + MCP | server: the map and the object catalogue (collision, object index, map icons); resolves the skill plugins' object tables (trees, rocks, ranges, furnaces); still reads content, counted in tests/player-sdk-data.test.cjs | The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). |
| `sdk.data.server.combatLevel` | script + draft + plan + MCP | server: the game's combat level formula; to move to the cache or the db or be exported (N3) | The entry `sdk.data.combatLevel` (Data.PlayerSdk.js): also `sdk.data.server.combatLevel`. |
| `sdk.data.server.combatSpell` | script + draft + plan + MCP | server: the combat spell tables of the game; to move to the cache or the db or be exported (N3) | The entry `sdk.data.combatSpell` (Data.PlayerSdk.js): also `sdk.data.server.combatSpell`. |
| `sdk.data.server.combatSpellName` | script + draft + plan + MCP | server: the combat spell tables of the game; to move to the cache or the db or be exported (N3) | The entry `sdk.data.combatSpellName` (Data.PlayerSdk.js): also `sdk.data.server.combatSpellName`. |
| `sdk.data.server.eatDelay` | script + draft + plan + MCP | server: the Food plugin's eating delay rule; to move to the cache or the db or be exported (N3) | The entry `sdk.data.eatDelay` (Data.PlayerSdk.js): also `sdk.data.server.eatDelay`. |
| `sdk.data.server.fireNames()` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the fire object names are the Cooking plugin's own | The names of fire objects food can be cooked on. |
| `sdk.data.server.fishingTool(tool)` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the tool names are the Fishing plugin's own | Whether a fishing tool name is one the fishing skill knows. |
| `sdk.data.server.foodBite` | script + draft + plan + MCP | server: the Food plugin's bite table; to move to the cache or the db or be exported (N3) | The entry `sdk.data.foodBite` (Data.PlayerSdk.js): also `sdk.data.server.foodBite`. |
| `sdk.data.server.isComboFood` | script + draft + plan + MCP | server: the Food plugin's food table; to move to the cache or the db or be exported (N3) | The entry `sdk.data.isComboFood` (Data.PlayerSdk.js): also `sdk.data.server.isComboFood`. |
| `sdk.data.server.isFood` | script + draft + plan + MCP | server: the Food plugin's food table; to move to the cache or the db or be exported (N3) | The entry `sdk.data.isFood` (Data.PlayerSdk.js): also `sdk.data.server.isFood`. |
| `sdk.data.server.logIds()` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the lightable logs are the Firemaking plugin's own | The logs a fire can be lit with, by item id. |
| `sdk.data.server.npcClusterKeys(kind)` | script + draft + plan + MCP | server: the map and the cache (NPC spawns, wreck sites, docks); TSPS owns its NPC spawn table (npc-spawns.json), which the db does not have | The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. |
| `sdk.data.server.npcClusters(kind, keys, from)` | script + draft + plan + MCP | server: the map and the cache (NPC spawns, wreck sites, docks); TSPS owns its NPC spawn table (npc-spawns.json), which the db does not have | The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name) or "options" (any NPC, by what it offers: "bank", "trade", "pickpocket") or "shops" (shopkeepers, by the lower-case name of the shop they open: `read.shops`). `{ key, x, y, z, count, distance }` each, nearest first. An NPC that changes form with a varbit (Thessalia, quest NPCs) is found by every form a player could see, as the client draws it; the fighting kinds ("attackableNames", "combatLevels", "slayerTask") count only the form a fresh account sees (not a quest boss). |
| `sdk.data.server.overheadPrayers` | script + draft + plan + MCP | server: the overhead prayers of the game's prayer handler; to move to the cache or the db or be exported (N3) | The entry `sdk.data.overheadPrayers` (Data.PlayerSdk.js): also `sdk.data.server.overheadPrayers`. |
| `sdk.data.server.potionName` | script + draft + plan + MCP | server: the Potions plugin's dose table; to move to the cache or the db or be exported (N3) | The entry `sdk.data.potionName` (Data.PlayerSdk.js): also `sdk.data.server.potionName`. |
| `sdk.data.server.prayers` | script + draft + plan + MCP | server: the prayer ids of the game's prayer handler; to move to the cache or the db or be exported (N3) | The entry `sdk.data.prayers` (Data.PlayerSdk.js): also `sdk.data.server.prayers`. |
| `sdk.data.server.presetsLoadButton()` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the id lives in the PvP presets content, which only the server knows; exported, not required at runtime | The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). |
| `sdk.data.server.protectingPrayer` | script + draft + plan + MCP | server: the protection prayer for a style, from the prayer handler; to move to the cache or the db or be exported (N3) | The entry `sdk.data.protectingPrayer` (Data.PlayerSdk.js): also `sdk.data.server.protectingPrayer`. |
| `sdk.data.server.protectionPrayers` | script + draft + plan + MCP | server: the protection prayers of the game's prayer handler; to move to the cache or the db or be exported (N3) | The entry `sdk.data.protectionPrayers` (Data.PlayerSdk.js): also `sdk.data.server.protectionPrayers`. |
| `sdk.data.server.sailingDock()` | script + draft + plan + MCP | server: the map and the cache (NPC spawns, wreck sites, docks); the first mooring is the Sailing plugin's content | Where a first boat is moored: The Pandemonium's landing, `{ x, y, z }` (the wiki's map). |
| `sdk.data.server.salvageSites()` | script + draft + plan + MCP | server: the map and the cache (NPC spawns, wreck sites, docks); the wreck spots are the Sailing plugin's content, which the cache does not list | Where shipwrecks can rise at sea, as the wiki's salvaging map shows them: `{ x, y, z, name, level }` for every wreck spot (`level`: the Sailing it takes). Static: it does not say which are raised now; that is seen by sailing near (a raised wreck is a "Shipwreck" loc with an Inspect option). |
| `sdk.data.server.skillMethods(query = {})` | script + draft + plan + MCP | server: the skill plugins' own tables and data (Woodcutting TREES, Mining ROCKS, the fishing spots, cooking, smithing, herblore, bones and the altars and Ectofuntus they are offered at, pickpocketing, Agility courses, spells' runes and the spellbook teleports): the facts a player reads on the wiki; the skill plugins' own tables (trees, rocks, fish, recipes, altars, courses, spells) that neither the cache nor the db has yet | The skill catalogue: every way to train a skill TSPS's skill content defines (trees, rocks, fish, logs, food, bars and anvil products, herbs and potions, bones buried, offered on an altar or worshipped at the Ectofuntus, pickpockets, Agility courses, combat spells and the spellbook teleports with the runes each cast takes and where a teleport lands), with level, XP, tools, inputs, outputs and what to click (SkillMethods.PlayerSdk.js). `{ skill, level }` keeps one skill and what that level allows. |
| `sdk.data.server.slayerTaskMonsters(taskName)` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); derived from TSPS's own NPC spawn table (npc-spawns.json) | The names of the monsters that count for a Slayer task ("birds": chicken, duck...), as the game lists their spawns. |
| `sdk.data.server.slots` | script + draft + plan + MCP | server: the equipment slot numbers of the game; to move to the cache or the db or be exported (N3) | The entry `sdk.data.slots` (Data.PlayerSdk.js): also `sdk.data.server.slots`. |
| `sdk.data.server.smeltingRecipe({ bar, barId } = {})` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the recipes are the Smithing plugin's own table | A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. |
| `sdk.data.server.special` | script + draft + plan + MCP | server: the special attacks of the game's combat content; to move to the cache or the db or be exported (N3) | The entry `sdk.data.special` (Data.PlayerSdk.js): also `sdk.data.server.special`. |
| `sdk.data.server.styles` | script + draft + plan + MCP | server: the three combat style names, a constant of the combat engine; to move to the cache or the db or be exported (N3) | The entry `sdk.data.styles` (Data.PlayerSdk.js): also `sdk.data.server.styles`. |
| `sdk.data.server.tickMs` | script + draft + plan + MCP | server: the engine's tick length, a server constant; to move to the cache or the db or be exported (N3) | The entry `sdk.data.tickMs` (Data.PlayerSdk.js): also `sdk.data.server.tickMs`. |
| `sdk.data.server.wildernessHotspots()` | script + draft + plan + MCP | server: the cache and the wiki-style game tables (static data a client also has); the hotspot list is TSPS's own (plugins/areas/wilderness/hotspots.json), not in the cache or the wiki | The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json): `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order. |

## Unclassified

_Nothing: every method fits a group._

## sdk.admin: server facts and actions (agent MCP only; a script never has it)

**Who: agent MCP only. Never in a saved script or plan.** A prototype that needs admin goes in `execute_code`. When it becomes a script, the admin part moves to a plan setup or parameter, or a game channel.

Only the code the agent MCP runs (`execute_code`, `bot_plan op run`) has `sdk.admin`, on any player. A bot script, a `define_script` draft, a
player's client and the MCP's player tools get a throw. Reads take any player or NPC and answer from the server; actions that change
the game are an account setup (a kit, a spawn) or a hack a player could not do. Everything a bot does in the game goes through `sdk.write.*` clicks.

Each entry says what a script does instead. The client reads below also exist on `sdk.admin` with the **server's** answer for any player (`sdk.admin.hitpoints(other)` is exact; `sdk.read.hitpoints(other)` is what the client shows): `name`, `index`, `npcId`, `online`, `connected`, `location`, `playerNamed`, `self`, `isPlayer`, `nearbyPlayers`, `localPlayers`, `healthRatio`, `overheadPrayers`, `teleporting`, `forceMoving`, `busy`, `dying`, `hitpoints`, `level`, `experience`, `maxLevel`, `runEnergy`, `running`, `runToggled`, `frozen`, `inventory`, `itemAmount`, `inventorySlot`, `inventoryFull`, `equipment`, `spellbook`, `attribute`, `bankAmount`, `bankItems`, `bankBooths`, `generalStoreShop`, `presetsOpen`, `autoRetaliate`, `membersWorld`, `membersArea`, `target`, `attacker`, `interacting`, `inMulti`, `canAttack`, `weaponInterface`, `staffEquipped`, `casting`, `autocastSpell`, `special`, `specialEnergy`, `specialActive`, `specialStyle`, `maxHit`, `strengthBonus`, `attackReach`, `attackDelay`, `attackReadyIn`, `canWear`, `canCast`, `canPray`, `prayerActive`, `prayersOn`, `hasVengeance`, `vengeanceReady`, `teleblocked`, `canTeleport`, `worldTag`, `inWilderness`, `wildernessTile`, `wildernessLevel`, `wildernessLevelAt`, `tileBlocked`, `water`, `projectileClear`, `movementBlocked`, `moving`, `animating`, `onCooldown`, `findObjects`, `objectOnRoute`, `nearestIndexedObject`, `objectExists`, `objectOptions`, `objectsNamed`, `canReachObject`, `canReachEntity`, `routeExists`, `npcsNear`, `measure`, `worldCycle`, `inLevelRange`, `fishingOption`, `cookable`, `canBurn`, `fireTileClear`, `bestTool`, `aboard`, `boatAt`, `questComplete`, `client`, `forceChat`, `setAttribute`, `log`.

### General

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `resolve(handle)` | MCP only | server-only: a player by name or handle is a server list lookup; a client only knows who is in view | The player a handle names: a handle, or an online player's name (a script's own name is its own). | `sdk.read.playerNamed(name)` (in view only) |
| `mayAct(name, handle)` | MCP only | server-only: the guard that keeps a script on its own player (one script = one player's brain) | Throws unless this server may act on the player: one script = one player's brain. | nothing: a script acts only on its own player |

### Players

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `static handleOf(player)` | MCP only | server-only: turns a server player object into a handle: the host's identity plumbing | The handle of a game player (the SDK's own use: the runtime hands scripts handles). | a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk` |
| `static playerOf(handle)` | MCP only | server-only: turns a handle back into the server player object: the host's identity plumbing | The game player behind a handle (the SDK's own use). | a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk` |
| `isBot(handle)` | MCP only | server-only: whether an account is a bot is a server fact a client cannot see | Whether the player is a bot. | a plan parameter (the roster), or chat |
| `instance(handle)` | MCP only | server-only: which private instance a player is in is a server fact; the client only draws the map it was told | A token for the instance the player is in (null in the open world): equal tokens, same instance. | a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk` |
| `realPlayersInWilderness()` | MCP only | server-only: a world-wide list of players is a server list; a client sees only who is in view | Every player a PvP bot may hunt anywhere in the world: people (not bots) with a connected client, in the world, alive and in the Wilderness, in the world's own order. | `sdk.read.nearbyPlayers()` (who is in view) |
| `realPlayers()` | MCP only | server-only: a world-wide list of real players is a server list | Every connected, logged-in player who is not a bot, anywhere in the world. | `sdk.read.nearbyPlayers()` (who is in view) |
| `allPlayers()` | MCP only | server-only: a world-wide list of players is a server list | Every logged-in player in the world, bots too, as handles. | `sdk.read.nearbyPlayers()` (who is in view) |
| `owner(handle)` | MCP only | server-only: who owns a bot is a server attribute | The username of the player a recruited bot belongs to (it follows and fights for them), or null. | a plan parameter |

### Hitpoints, levels and timers

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `hitpointsAfterPendingDamage(handle)` | MCP only | server-only: exact hitpoints including queued hits are server state | The hitpoints the player will have once the hits already on their way land. | `sdk.read.hitpoints(h)` and script-side hitsplat memory |

### Combat

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `recentDamagers(handle)` | MCP only | server-only: the server's damage map is not visible to a client | Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a player who just died, the damage as it stood at the death. | script-side memory of hitsplats it saw |
| `clearSpells(handle)` | MCP only | server-only: clears the server's queued spell state, which a player cannot do | Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. | `sdk.write.autocastOff()` or a click on the spell |
| `cancelSpecial(handle)` | MCP only | server-only: clears the server's special-attack flag without a click | Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). | `sdk.write.specialAttack()` toggles the bar |
| `holdMovement(handle, ticks = 1)` | MCP only | server-only: freezes the server's movement queue; a player cannot | Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between hits, rather than the combat follow pulling it back); 0 ends the hold. | do not move: send no walk click |
| `damagedBy(handle, by)` | MCP only | server-only: the server's damage map is not visible to a client | Whether `by` has dealt the player damage that still counts toward its kill. | script-side memory of hitsplats it saw |
| `resetCombat(handle)` | MCP only | server-only: wipes the server's combat state, which a player cannot | Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). | walk away or `sdk.actions.stopFighting()` where it exists |
| `clearUnderAttack(handle)` | MCP only | server-only: wipes the server's under-attack timer | Bot-only: forgets who attacked the player, so it is no longer "under attack". | walk away |
| `clearDamageMap(handle)` | MCP only | server-only: wipes the server's damage map | Bot-only: forgets the damage the player has taken, so no one has kill credit on it. | script-side memory of what it saw |
| `setCombatFollowing(handle, target)` | MCP only | server-only: sets the server's combat follow target without a click | Bot-only: the player follows `target` to attack it (null: stop). | `sdk.write.attackPlayer(...)` or `sdk.write.attackNpc(...)` |
| `setInteraction(handle, target)` | MCP only | server-only: sets the server's interaction target without a click | Bot-only: the player interacts with (faces) `target`, or no one (null). | `sdk.write.interactNpc(...)` or `sdk.write.interactPlayer(...)` |
| `faceNobody(handle)` | MCP only | server-only: clears the server's facing target | Bot-only: the player stops facing a tile or anyone it was turned to. | walk away |
| `clearInteraction(handle)` | MCP only | server-only: clears the server's interaction target | Bot-only: the player stops interacting with and facing anyone. | walk away |
| `setFollowing(handle, target)` | MCP only | server-only: sets the server's follow target without a click | Bot-only: the player follows `target` (null: stop). | `sdk.write.interactPlayer(...)` (the Follow option) |

### Movement (bot-only: the bots' own movement requests, one route a turn)

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `queueRoute(handle, x, y, options = {})` | MCP only | server-only: pushes a route into the server's movement queue; a client sends a walk click | Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs). The same tile asked again keeps the request. Marks the player's appearance for update. | `sdk.actions.walkTo(...)` (a walk click) |
| `requestMove(handle, x, y, options = {})` | MCP only | server-only: asks the server's navigation for a move directly | Bot-only: as queueRoute, without the appearance update. | `sdk.actions.walkTo(...)` |
| `pendingMove(handle)` | MCP only | server-only: reads the server's pending move request | The bot's pending movement request (its target, its failed path attempts), or null. | `sdk.read.moving(h)` |
| `dispatchMove(handle, request, state)` | MCP only | server-only: executes a server move request directly | Bot-only: walks a pending movement request now, this turn. | `sdk.actions.walkTo(...)` |
| `clearMove(handle)` | MCP only | server-only: drops the server's move request | Bot-only: drops the bot's pending movement request. | `sdk.actions.walkTo(...)` again, or stand still with a click |
| `stopWalking(handle)` | MCP only | server-only: empties the server's movement queue | Bot-only: stops the player where it is (empties its walk queue). | a click on the ground where it stands |
| `resetMovement(handle)` | MCP only | server-only: resets the server's movement queue | Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued tasks (a skilling action), except a forced move under way (a ditch jump), which finishes. | a click on the ground where it stands |

### Account setup (every account change: skills, items, kits, teleports, boosts...)

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `setup(handle, setup)` | MCP only | server-only: changes an account (skills, items, location): a player cannot give itself items | For code the agent MCP runs and the plan's own setup (never a script): changes the player's account with an account setup (skills, items, quests, hitpoints, godmode, location...: the format at the top of accounts/setup/Setup.AccountSetup.js, the agent MCP's bot_plan op run setup). The whole setup is checked first; one that can't be applied whole changes nothing. `handle` is a player handle or an online player's name. Returns `{ ok: true, applied }` (what it did, in words) or `{ ok: false, error }`: it does not throw, so read `ok`. | the plan: a row's `setup` or `plans/default/default-<script>.json` |
| `setNpcHitpoints(npc, hitpoints)` | MCP only | server-only: sets an NPC's hitpoints: a test fixture, not play | Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight. `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or `{ ok: false, error }`. A script plays as a player does and never changes an NPC. | nothing: a player cannot set an NPC's health (a plan's setup can) |

### Events and timers (bot-only: world-level bot code that reacts to the game)

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `on(event, handler)` | MCP only | server-only: subscribes to server events (the host's event bus) | Bot-only: calls `handler(payload)` on each of the game's events by that name: its custom events ("combat:attack-started", "prayer:activated", "food:eaten", "player:dying") and "player:defeated" ({ killer, victim }, once a player has died). Players and NPCs in the payload are handles; the payload is a copy, so the handler only reads it. | a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk` |
| `every(ticks, fn)` | MCP only | server-only: schedules code on the server tick | Bot-only: runs `fn` every `ticks` game ticks, from the next one; returns a function that stops it. | the script's own tick loop |
| `config(key)` | MCP only | server-only: reads the server's plugin configuration | A value of the server's plugin config (world.json "pluginConfig"). | a plan parameter or a game channel (chat, a trade): a fact only the server knows is handed in, never read through `sdk` |
| `ask(event, payload)` | MCP only | server-only: asks another server plugin a question (a custom event) | Asks the server's plugins: emits a custom event with `payload` and returns the payload. | chat, or a plan parameter |

### Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)

| Signature | Who | Why here | Description | In a script, use instead |
|---|---|---|---|---|
| `approachObject(handle, object, options = {})` | MCP only | server-only: walks the server player to an object without clicks | Bot-only: a staged walk toward a far object; false when it is close enough to click. | `sdk.actions.walkTo(...)` then `sdk.write.interactLoc(...)` |
| `approachBlockedObject(handle, object, options = {})` | MCP only | server-only: walks the server player to a blocked object without clicks | Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. | `sdk.actions.walkTo(...)` then `sdk.write.interactLoc(...)` |

## sdk.plan: plan machinery (never in a script)

**Who: plan machinery. Never in a script.** `execute_code` (agent MCP) may call it to prototype; a saved plan, a `define_script` draft and a sandboxed run never do.

Who runs what, where and when: deploying, arming, triggers, the waiting-player prompt, setting players up. Plans are JSON in `plugins/bots/plans`; this machinery (`plugins/player-sdk/plan/`) carries them out, and the agent MCP drives it through the `bot_plan` tool, and its `execute_code` calls it as `sdk.plan.<function>` to prototype orchestration (a new trigger, say). Extending it: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md#extending-sdkplan-adding-a-trigger-or-an-orchestration-function). Full guide: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md).

| Function | Who | Why here | Description |
|---|---|---|---|
| `useHost(given)` | MCP only | binds the BotScripts host once: orchestration plumbing, optional and backward compatible (a plain setter) | The host (BotScripts): { deployBots(args) → { spawned }, removeBot(name), setParams(name, params, replace), entries() → [{ username, source, player }], play(args), unplay(name), setup({ username, setup }), scripts() → Map, runs(name, script) → bool, api }. |
| `configure({ shipped, triggers = [] } = {})` | MCP only | registers the shipped plans and triggers: who plays what, where and when, optional (defaults keep every plan working) | The shipped plans' file and the triggers there are (plugins/bots/plans). |
| `updatedPlan(current, changes = {})` | MCP only | a plan with changes over it (variables merged, trigger replaced): plan editing, optional arguments only | A plan's definition with `changes` over it: variables and trigger merged (null removes one). |
| `list()` | MCP only | every plan and its runs: orchestration state, a read-only listing | Every plan: shipped, saved and, while their bots and players play, the automatic ones. |
| `update(id, changes, { applyToRuns = false } = {})` | MCP only | changes a saved plan (and with applyToRuns its running copies): who plays what, where and when; `applyToRuns` is optional | Changes a saved plan. With `applyToRuns` every running copy of it is brought in line too, live (rows matched by index: bots join, leave, start again or only get new parameters; a copy waiting for its trigger takes the new rows and trigger), and the result says what happened per run in `runs`. Without it the running copies are not changed. |
| `remove(id)` | MCP only | deletes a saved plan and stops its runs: plan lifecycle | Deletes a plan: every copy of it running is stopped first. Every delete (::bot, the Bots window, the panel, the agent MCP) ends here, so here it says so: "bots:plan-removed" { id } (the world-admin panel takes it out of BOT_PLANS_RUN). |
| `deploy(id, { location, variables, players: names, rows, source = "plan", trigger, ask } = {})` | MCP only | runs a plan: who plays what, where and when; every option is optional with a default | Runs a plan: { location, variables, players, rows, source, trigger, ask }. With a trigger (the plan's own unless told otherwise) the run, a copy named castle-wars_1, waits and logs nothing in until it fires; "now" logs its bots in at once. Rows without a location log in at `location`; `players` run the plan's rows instead of new bots (now); `rows` replace its rows for this run (their script parameters as set in ::bots, say). |
| `preview(id, { location, variables, players: names, rows, trigger, ask } = {})` | MCP only | what a run would do, without starting it: plan inspection, same optional arguments as deploy | What running would do, without doing it (`trigger`, `ask` as deploy takes them). |
| `runPlan(given, { location, variables, trigger, ask, source = "run" } = {})` | MCP only | runs an inline plan without saving it: who plays what, where and when; optional arguments only | Runs a plan you give, without saving it (an automatic plan, like a single script's run): `plan` is a plan as `save` takes it (rows, variables, a trigger, a category), `variables`, `location`, `trigger` ("now" or an id) and `ask` as `deploy` takes them. The run is named after the plan's id (`run-<id>-<n>`) and is gone when its bots are; `saveRun` keeps it under a name once it is right. |
| `saveRun(run, { id, name, description, category } = {})` | MCP only | keeps a run as a plan: plan lifecycle, optional name/description/category | Saves a run as a plan under `id` (a name of its own), with its rows as they are now (parameters you changed live included); the trigger and category come from the plan it was a copy of. Its variables are not kept: the rows already hold their values. |
| `setParams(id, { params = {}, rows, bots, replace = false, restart = false } = {})` | MCP only | changes a running script's arguments live: orchestration, optional (`replace`, `restart`) and backward compatible | New script parameters for a run (`castle-wars_1`) or every copy of a plan, live: its bots' scripts start again with them, and the run's rows carry them so the bots a trigger logs in later get them too. `rows` (indexes) limits it to those rows, `bots` (names) to those bots (then the run's rows stay as they are); they merge with the current ones unless `replace`. A script that takes parameters live (`onParams`/`liveParams`) keeps running and is told what changed; others start again (all of them with `restart: true`). The saved plan is not changed. A player the run only plays a script on (not a bot) is reported in `skipped`. |
| `stop(id)` | MCP only | stops a run: plan lifecycle | Stops a running plan (a copy such as castle-wars_1, or every copy of a plan): its bots log out, its players stop, and the bots its trigger logged in leave too. |
| `stopAll()` | MCP only | stops every run: plan lifecycle | Stops every plan that runs, every copy of every plan. |
| `expandSetup({ script, params = {}, setup, players = false })` | MCP only | turns a row's setup into account setups: login-time orchestration, optional fields only | The account setups a row hands out, as a list of plain setups for the host: the script's default plan first (for new bots always; for players only when the row's setup says "default"), then the row's own, each with its `when` parts resolved against the script's parameters (defaults filled in): { when: [{ params: { style: "melee", kit: { not: "none" } }, setup: { ... } }], skills: { ... } } `pvpKit` (a kit id or "random") and `generate` (an account maker, `{ id: "living", persona: "$persona" }`) are rolled per bot by the host. |
| `run({ script, params = {}, count, at, location, players: names, setup, prefix, activity, trigger, ask, brain, source = "run", ...rest })` | MCP only | runs one script on new bots or on players: who plays what, where and when; every argument optional | A single script run: an automatic plan (never saved; it goes when its run does), then run. { script, params, count, at\|location, setup, names, prefix, activity } logs new bots in; { script?, params, players, setup? } sets up and/or runs it on online players (yourself too); { script, trigger, ask, params, count?, at? } waits for a trigger (a trigger's id; see scriptTriggers) and logs bots in as it fires, the plan of that trigger giving the rows (a row for each Pest Control lander, each Last Man Standing mode). Every login, every script started on a player and every account setup is a plan's. |
| `scriptTriggers(script)` | MCP only | the triggers a script can wait for: plan inspection, read-only | The triggers a single script can run with: those of the plans that run it (`rows`: every row of that plan that runs the script, with its place, count and parameters, the variables' defaults filled in; `row` is the first), then every other one. |
| `parameters(id, { variables, rows } = {})` | MCP only | every row's script parameters as a plan sets them: plan inspection, read-only | Every row's script parameters as a plan sets them, next to the plan's own fields: for each row its script, count (or players), place, and each parameter the script declares (and any other the row sets) with its value, its default, and the plan variable it comes from ("$name") if any. `rows` and `variables` as deploy takes them (::bots edits show before they are deployed). |
| `triggerDeps(S)` | MCP only | what a trigger may do through the host: orchestration plumbing, internal | What a trigger may do, through the host. |
| `start(S)` | MCP only | starts the plan keeper and the trigger tick once the world is up: orchestration plumbing | Once the world is up: running plans' kept rows stay full, and each run with a trigger runs it. |
| `brain.grant(player, policy)` | MCP only | orchestration: the plan decides which bots may think with a model, with which persona, tools and limits; the model is asked only by that bot's own saved script (sdk.llm) and acts only through its client groups; optional | sdk.plan.brain.grant(player, { persona, tools, model, limits }): lets a bot's saved script think with a model (sdk.llm). A plan row's `brain` does the same for its bots. |
| `brain.revoke(player)` | MCP only | orchestration: the plan takes a bot's model away; optional | sdk.plan.brain.revoke(player): takes the bot's model away; its script's next ask is refused. |
| `brain.policy(player)` | MCP only | orchestration: the plan reads the policy it gave a bot; optional | sdk.plan.brain.policy(player): the bot's policy, or null. |
| `brain.usage(player)` | MCP only | orchestration: the plan reads what a bot's model has spent (tokens, calls) to keep it within budget; optional | sdk.plan.brain.usage(player?): the tokens and calls a bot (or every granted bot) has used. |
| `brain.useProvider(provider)` | MCP only | orchestration setup: which model (a pluggable provider, or the environment's) answers; the credential is the environment's, never the plan's; optional | sdk.plan.brain.useProvider(provider): which model answers: { name, complete }, "env" for the one the environment names, or null. |
| `brain.provider()` | MCP only | orchestration: the plan reads which provider answers; optional | sdk.plan.brain.provider(): the name of the provider that answers, or null. |

## sdk.llm: a model for a saved script (the plan grants it)

**Who: a saved script, on a bot its plan granted a model (`sdk.plan.brain`).** Absent in a `define_script` draft and in `execute_code`; on a bot with no grant every call answers `refused`. The one group of `sdk` that is not a client's: the model acts only through the bot's own four client groups.

Statuses: `ok`, `refused`, `rejected`, `max_steps`, `rate_limited`, `over_budget`, `timeout`, `error`. The model's tools are `<group>_<method>` of `read`, `queries`, `write` and `actions` (described in `llm-tools.json`); the plan's policy picks them, a script can only narrow them. Guide: [docs/agents/bot-deployment.md](../../docs/agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain).

| Signature | Who | Why here | Description |
|---|---|---|---|
| `sdk.llm.run(goal, { tools, maxSteps, dryRun, context, persona })` | saved scripts on a bot the plan granted | the one non-client group: a saved script on a bot the plan granted lets a model reach a goal through that bot's own client groups only, within the plan's tools, steps and budget; optional, absent in drafts and execute_code | Answers `{ status, text?, steps, ignored, planned? }`. |
| `sdk.llm.ask(question, { context, persona })` | saved scripts on a bot the plan granted | the one non-client group: a saved script asks the granted model one question about what it saw (handed in as data) and gets one line back; no tools; optional | Answers `{ status, text? }`. |
| `sdk.llm.choose(question, options, { context, persona })` | saved scripts on a bot the plan granted | the one non-client group: a saved script asks the granted model to pick one of its own options; an answer outside them is rejected; no tools; optional | Answers `{ status, choice? }`. |
