// Looking around, moving, and clicking things in the world or inventory.
const { planRoute } = require("../../player-sdk/client/navigation/LongRoutePlanner.PlayerSdk");

/** The inventory widget (149:0) and the widget op of each cache inventory option (Use is op 5). */
const INVENTORY_GROUP_ID = 149;
const INVENTORY_WIDGET_OPS = [2, 3, 4, 6, 7];

/**
 * The widget action a client sends for an inventory submenu entry (IF_BUTTON_SUB): the
 * option's inventory widget op and the entry's 1-based index, as ClientProtocol decodes it.
 */
function inventorySubOp(core, itemId, slot, option, subOption) {
  const definition = core.CacheDefinitions.getItem(itemId);
  const matches = (label) => String(label ?? "").toLowerCase() === String(option).toLowerCase();
  const index = definition?.inventoryActions?.findIndex(matches) ?? -1;
  const widgetOp = INVENTORY_WIDGET_OPS[index];
  if (widgetOp === undefined) throw new Error(`Item ${itemId} has no inventory option ${option}`);
  const entries = definition.subops?.[index] ?? [];
  const sub = entries.findIndex((label) => String(label ?? "").toLowerCase() === subOption.toLowerCase());
  if (sub < 0) throw new Error(`${option} has no submenu entry ${subOption} (has: ${entries.filter(Boolean).join(", ")})`);
  return {
    type: "widget_action", widgetId: INVENTORY_GROUP_ID << 16, groupId: INVENTORY_GROUP_ID, childId: 0,
    buttonNum: widgetOp, subOpId: sub + 1, slot, itemId,
  };
}

/**
 * With the bank open its side panel covers the inventory tab. Return the panel's own click for an option it shows:
 * Eat/Drink (op 9 on its inventory, Bank.consumeFromSide) or Wield/Wear/Equip (its worn view, Bank.equipFromSide).
 */
function bankPanelOption(core, p, slot, itemId, option) {
  const { Bank } = core;
  if (!Bank?.isOpen?.(p)) return null;
  const actions = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  const index = actions.findIndex((label) => String(label ?? "").toLowerCase() === String(option).toLowerCase());
  if (index < 0) return null;
  const label = actions[index];
  if (index === 0 && /^(eat|drink)$/i.test(label ?? "")) {
    const hideId = core.CacheDefinitions.getVarbitId?.("bank_hidesideops");
    if (hideId != null && p.getPacketSender?.()?.getVarbit?.(hideId) === 1) return null;
    return {
      type: "widget_action", widgetId: (Bank.SIDE_INTERFACE_ID << 16) | Bank.SIDE_ITEMS_CHILD,
      groupId: Bank.SIDE_INTERFACE_ID, childId: Bank.SIDE_ITEMS_CHILD, slot, itemId, buttonNum: Bank.SIDE_ITEM_OP, option: label,
    };
  }
  if (/^(wield|wear|equip)$/i.test(label ?? "")) {
    return {
      type: "widget_action", widgetId: (Bank.SIDE_INTERFACE_ID << 16) | Bank.SIDE_WORN_CHILD,
      groupId: Bank.SIDE_INTERFACE_ID, childId: Bank.SIDE_WORN_CHILD, slot, itemId, buttonNum: 1, option: label,
    };
  }
  return null;
}

/** A free-to-play world's client shows a members item as a "Members object": it can only be used, dropped or examined. */
function isMembersObject(core, definition) {
  return definition.isMembers === true && core.WorldDefinition?.isMembersWorld?.() === false;
}

/**
 * An inventory item's right-click menu as the client lays it out: the cache's options 1-3, Use, its options 4-5 (the 5th is
 * Drop unless the item names another), Examine. On a free-to-play world a members item keeps only Drop, and not even that
 * when the item has no Drop of its own (a rune pouch's Destroy): the server finds no such option and ignores the click.
 * `subOptions` are an option's submenu entries (a glory's Rub). Null when the cache has no definition.
 */
function inventoryMenu(core, itemId) {
  const definition = core.CacheDefinitions?.getItem(itemId);
  if (!definition) return null;
  const membersObject = isMembersObject(core, definition);
  const cached = definition.inventoryActions ?? [];
  const drop = cached.find((label) => String(label).toLowerCase() === "drop");
  const actions = membersObject ? [null, null, null, null, drop] : cached;
  const own = (from, to) => actions.slice(from, to)
    .map((label, offset) => ({ label: typeof label === "string" ? label.trim() : "", index: from + offset }))
    .filter(({ label }) => label);
  const entries = [...own(0, 3), { label: "Use" }, ...own(3, 5), { label: "Examine" }];
  const subOptions = {};
  for (const { label, index } of entries) {
    const sub = index === undefined || membersObject ? [] : (definition.subops?.[index] ?? []).filter(Boolean);
    if (sub.length) subOptions[label] = sub;
  }
  return { options: entries.map(({ label }) => label), ...(Object.keys(subOptions).length ? { subOptions } : {}) };
}

/** Throws for an option the item's menu lacks: the server drops such a click without a word. */
function checkInventoryOption(core, itemId, option) {
  const menu = inventoryMenu(core, itemId);
  if (!menu) return;
  const definition = core.ItemDefinition.forId(itemId);
  const name = definition.getName();
  const wanted = String(option).toLowerCase();
  if (wanted === "use") throw new Error(`Use picks up ${name} to use on something: use use_item.`);
  if (menu.options.some((entry) => entry.toLowerCase() === wanted)) return;
  // The server equips an item with an equipment slot by any of these, whatever its cache options say.
  if (/^(wield|wear|equip|hold)$/.test(wanted) && definition.getEquipmentType?.()?.getSlot?.() >= 0
    && !isMembersObject(core, core.CacheDefinitions.getItem(itemId))) return;
  throw new Error(`${name} has no "${option}" option; options: ${menu.options.join(", ")}`);
}

module.exports = function registerWorldTools(ctx) {
  const {
    core, tool, z, player, find, send, items, tile, settle, status, sleepTicks, takeMessages, takeClient, area,
    nearby, nearest, npcClick, inventorySlot, MAX_WAIT_TICKS, movementBlocked,
  } = ctx;
  const { World, Skill, BoatManager, BOAT_VIEW_DISTANCE, RegionManager, MapObjects, ObjectDefinition } = core;
  // A single click is only sent; what it did shows ticks later, so these tools wait for it as interact does.
  const WAITS = "Then waits until the player is idle or a dialogue, input box or interface opens, and returns result, the player's status fields and new game messages.";
  const maxTicks = z.number().int().min(1).max(MAX_WAIT_TICKS).default(20);
  const clickAndSettle = async (username, message, ticks) => ({
    ...send(find(username), message),
    ...(await settle(username, ticks)),
  });

  /** Read-only mirror of WorldEntitySync's visibility/root-range/plane filter. */
  const worldEntities = (p) => {
    const root = BoatManager.rootLocation(p);
    const aboard = BoatManager.getBoatAboard(p);
    const distance = (boat) =>
      Math.max(Math.abs(boat.tileX - root.getX()), Math.abs(boat.tileY - root.getY()));
    return BoatManager.all()
      .filter((boat) => boat === aboard
        || (boat.level === root.getZ() && distance(boat) <= BOAT_VIEW_DISTANCE
          && BoatManager.canSeeBoat(p, boat)))
      .sort((a, b) => (a === aboard ? -1 : b === aboard ? 1 : distance(a) - distance(b)))
      .map((boat) => ({
        entityIndex: boat.entityIndex,
        configId: boat.configId,
        x: boat.tileX,
        y: boat.tileY,
        z: boat.level,
        sizeX: boat.sizeX,
        sizeZ: boat.sizeZ,
        fineX: boat.fineX,
        fineY: boat.fineY,
        angle: boat.angle,
        heading: boat.heading,
        moveMode: boat.moveMode,
        aboard: boat === aboard,
        owner: boat.ownerPlayerId === p.getIndex(),
      }));
  };

  tool("list_players", "Online players and where they are.", {}, () =>
    World.getPlayers().stream().filter(Boolean).map((p) => ({
      index: p.getIndex(), username: p.getUsername(), bot: !!p.isPlayerBot?.(), ...tile(p.getLocation()),
    })));

  tool(
    "observe",
    "Snapshot of a player: position, area, visible world entities (boats/ships), stats, inventory (each item with its right-click `options`, top to bottom, and `subOptions` for an option with a submenu), equipment, nearby NPCs/objects/ground items, game messages and client updates (varbits, varps, interface opens/closes/hides) since the last call. Pass varbits/varps to read their current values, and widgets (packed group << 16 | child) to read the last text sent to each widget.",
    {
      player, radius: z.number().int().min(1).max(32).default(15),
      varbits: z.array(z.number().int().min(0)).max(50).default([]),
      varps: z.array(z.number().int().min(0)).max(50).default([]),
      widgets: z.array(z.number().int().min(0)).max(100).default([]),
    },
    ({ player: username, radius, varbits, varps, widgets }) => {
      const p = find(username);
      const sender = p.getPacketSender();
      const skills = p.getSkillManager();
      return {
        worldTick: World.getProcessCycle(),
        ...tile(p.getLocation()),
        area: area(p),
        worldEntities: worldEntities(p),
        hitpoints: p.getHitpoints(),
        movementBlocked: movementBlocked?.(p) === true,
        runEnergy: p.getRunEnergy(),
        runEnergyUnits: p.getRunEnergyUnits?.(),
        weightKg: p.getWeightKg?.(),
        ...(varbits.length ? { varbitValues: Object.fromEntries(varbits.map((id) => [id, sender.getVarbit(id)])) } : {}),
        ...(varps.length ? { varpValues: Object.fromEntries(varps.map((id) => [id, sender.getVarp(id)])) } : {}),
        ...(widgets.length ? {
          widgetTexts: Object.fromEntries(widgets.map((id) => [
            id, p.getFrameUpdater().interfaceTextMap.get(id)?.currentState ?? null,
          ])),
        } : {}),
        skills: Object.fromEntries(Skill.values().map((skill) => [skill.getName(), {
          level: skills.getCurrentLevel(skill), max: skills.getMaxLevel(skill), xp: skills.getExperience(skill),
        }])),
        inventory: items(p.getInventory()).map((entry) => ({ ...entry, ...inventoryMenu(core, entry.id) })),
        equipment: items(p.getEquipment()),
        ...nearby(p, radius),
        messages: takeMessages(p),
        client: takeClient(p),
      };
    }
  );

  tool(
    "plan_route",
    "Read-only same-plane walking plan using the existing long-distance collision planner. Returns waypoints and closed door/gate candidates; follow with walk_to and normal object interactions. Door locks, quest requirements, ladders and transports are not solved. Main world only; destination within 319 tiles.",
    { player, x: z.number().int().min(0).max(16383), y: z.number().int().min(0).max(16383),
      exact: z.boolean().default(false).describe("Require the exact stand tile; prevents stopping nearby across a wall") },
    ({ player: username, x, y, exact }) => {
      const p = find(username);
      if (p.getPrivateArea?.()) throw new Error("Plan main-world routes outside private areas.");
      const from = tile(p.getLocation());
      if (Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) > 319) {
        throw new Error("Choose an intermediate destination within 319 tiles.");
      }
      // The map as this player's client has it: without what is hidden from them, and with what only they are shown.
      const { ObjectManager, Location } = core;
      const hidden = ObjectManager?.hiddenMapObjectsFor(p) ?? [];
      const owned = ObjectManager?.ownedObjectsShownTo(p) ?? [];
      const isHidden = (object) => hidden.some((gone) => gone.getId() === object.getId() && gone.getType() === object.getType()
        && gone.getLocation().equals(object.getLocation()));
      const layer = hidden.length || owned.length ? RegionManager.playerObjectLayer(p, null) : null;
      const getFlag = (x, y, z) => {
        const at = layer && new Location(x, y, z);
        return at && layer.hasClip(at) ? layer.getClip(at) : RegionManager.getClipping(x, y, z, null);
      };
      const doors = new Map();
      const doorsAt = (x, y, z) => {
        const key = `${x},${y},${z}`;
        if (!doors.has(key)) {
          // Load collision before reading map objects in this region.
          RegionManager.getClipping(x, y, z, null);
          // Match scene: hide shared locs first, then let personal locs replace the same tile and shape.
          const visible = new Map();
          for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []) {
            const at = tile(object.getLocation());
            if (at.x === x && at.y === y && at.z === z && !isHidden(object)) visible.set(object.getType(), object);
          }
          for (const object of owned) {
            const at = tile(object.getLocation());
            if (at.x === x && at.y === y && at.z === z) visible.set(object.getType(), object);
          }
          const candidates = [];
          for (const object of visible.values()) {
            const at = tile(object.getLocation());
            const definition = ObjectDefinition.forPlayer(object.getId(), p);
            const name = definition?.getName?.() ?? "";
            const option = definition?.getInteractions?.()?.find((value) => /^(open|release|pay-toll\(\d+gp\))$/i.test(value ?? ""));
            if (/door|gate/i.test(name) && option) candidates.push({ id: object.getId(), name, option, ...at });
          }
          doors.set(key, candidates);
        }
        return doors.get(key);
      };
      const plan = planRoute({
        from, to: { x, y },
        ...(exact ? { goalReach: 0, exactOnly: true } : {}),
        getFlag,
        isDoor: (x, y, z) => doorsAt(x, y, z).length > 0,
      });
      if (!plan) return { result: "no-route", from, destination: { x, y, z: from.z }, waypoints: [] };
      const waypoints = plan.waypoints.map((point, index, points) => {
        if (!point.door) return point;
        const before = points[index - 1] ?? from;
        return { ...point, doors: [...doorsAt(point.x, point.y, point.z), ...doorsAt(before.x, before.y, before.z)] };
      });
      return { result: "planned", from, destination: { x, y, z: from.z }, tiles: plan.tiles, waypoints };
    }
  );

  tool(
    "walk_to",
    "Walk to a world tile (like a minimap click) and wait until the player arrives or gets stuck. run=true forces running. Returns result (arrived/stuck/timeout), position, hitpoints and new game messages.",
    {
      player, x: z.number().int(), y: z.number().int(), run: z.boolean().default(false),
      maxTicks: z.number().int().min(1).max(MAX_WAIT_TICKS).default(MAX_WAIT_TICKS),
    },
    async ({ player: username, x, y, run, maxTicks }) => {
      send(find(username), { type: "move", worldX: x, worldY: y, modifierFlags: 0, ...(run ? { run: true } : {}) });
      return settle(username, maxTicks, { x, y });
    }
  );

  tool(
    "interact",
    "Click an option on the nearest NPC, object or ground item with this name, then wait until the player is idle (done walking, fighting and skilling) or a dialogue, input box or interface opens. E.g. target \"Guard\" option \"Attack\", \"Tree\"/\"Chop down\", \"Bones\"/\"Take\". Returns what was clicked, result (idle/dialogue/input/interface/timeout), position, hitpoints, busy reasons and new game messages.",
    {
      player, target: z.string().min(1), option: z.string().min(1),
      radius: z.number().int().min(1).max(32).default(15),
      maxTicks: z.number().int().min(1).max(MAX_WAIT_TICKS).default(20),
    },
    async ({ player: username, target, option, radius, maxTicks }) => {
      const p = find(username);
      const pick = nearest(p, target, option, radius);
      const { kind, thing } = pick;
      if (kind === "npc") send(p, npcClick(p, World.getNpcs().get(thing.index), option));
      else if (kind === "object") {
        const action = thing.options.find((o) => o.toLowerCase() === option.toLowerCase());
        send(p, { type: "object_option", id: thing.id, x: thing.x, y: thing.y, action });
      } else send(p, { type: "ground_item_action", itemId: thing.id, x: thing.x, y: thing.y, option });
      return { clicked: { kind, name: thing.name, x: thing.x, y: thing.y }, ...(await settle(username, maxTicks)) };
    }
  );

  tool(
    "npc_option",
    `Click a menu option (e.g. Talk-to, Attack, Pickpocket) on an NPC by its index from observe. ${WAITS}`,
    { player, index: z.number().int(), option: z.string(), maxTicks },
    ({ player: username, index, option, maxTicks }) => {
      const p = find(username);
      const npc = World.getNpcs().get(index);
      if (!npc) throw new Error(`No NPC at index ${index}`);
      return clickAndSettle(username, npcClick(p, npc, option), maxTicks);
    }
  );

  tool(
    "object_option",
    `Click a menu option (e.g. Chop down, Open, Climb-up) on an object at a tile. ${WAITS}`,
    { player, id: z.number().int(), x: z.number().int(), y: z.number().int(), option: z.string(), maxTicks },
    ({ player: username, id, x, y, option, maxTicks }) =>
      clickAndSettle(username, { type: "object_option", id, x, y, action: option }, maxTicks)
  );

  tool(
    "ground_item_option",
    `Click a menu option (default Take) on a ground item. ${WAITS}`,
    { player, itemId: z.number().int(), x: z.number().int(), y: z.number().int(), option: z.string().default("Take"), maxTicks },
    ({ player: username, itemId, x, y, option, maxTicks }) =>
      clickAndSettle(username, { type: "ground_item_action", itemId, x, y, option }, maxTicks)
  );

  tool(
    "inventory_option",
    "Click a menu option (e.g. Eat, Wield, Drop, Bury) on an inventory item, chosen by item name or slot: one of the item's `options` in observe's inventory (Use is use_item). "
      + "With the bank open, Eat/Drink and Wield/Wear use the bank side panel's own clicks. "
      + "With subOption, click that entry of the option's submenu (e.g. option Rub, subOption Air Altar), "
      + `sent as the client's sub-op widget packet. ${WAITS}`,
    {
      player, option: z.string(),
      item: z.string().optional().describe("Item name, e.g. Shrimps; the first matching slot is used"),
      slot: z.number().int().min(0).max(27).optional(),
      subOption: z.string().optional().describe("Submenu entry under option, by its cache label"),
      maxTicks,
    },
    ({ player: username, item: name, slot, option, subOption, maxTicks }) => {
      const p = find(username);
      if (name !== undefined) slot = inventorySlot(p, name);
      if (slot === undefined) throw new Error("item or slot is required");
      const item = p.getInventory().getItems()[slot];
      if (!item || item.getId() < 0) throw new Error(`Inventory slot ${slot} is empty`);
      checkInventoryOption(core, item.getId(), option);
      const message = subOption !== undefined ? inventorySubOp(core, item.getId(), slot, option, subOption)
        : bankPanelOption(core, p, slot, item.getId(), option)
          ?? { type: "inventory_action", slot, itemId: item.getId(), widgetId: 3214, option };
      return clickAndSettle(username, message, maxTicks);
    }
  );

  tool(
    "use_item",
    "Use an inventory item on something, then wait until the player is idle or a dialogue, input box or interface opens. By name: item \"Tinderbox\" with targetItem \"Logs\" (another inventory item) or target \"Fire\" (nearest NPC, object or ground item). Raw form: slot plus on=inventory/npc/loc/ground/player with targetSlot or id (+ x, y).",
    {
      player,
      item: z.string().optional().describe("Inventory item name to use"),
      slot: z.number().int().min(0).max(27).optional(),
      targetItem: z.string().optional().describe("Another inventory item, by name"),
      target: z.string().optional().describe("Nearest NPC, object or ground item, by name"),
      on: z.enum(["inventory", "npc", "loc", "ground", "player"]).optional(),
      targetSlot: z.number().int().optional(),
      id: z.number().int().optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      maxTicks: z.number().int().min(1).max(MAX_WAIT_TICKS).default(20),
    },
    async ({ player: username, item: name, slot, targetItem, target: targetName, on, targetSlot, id, x, y, maxTicks }) => {
      const p = find(username);
      if (name !== undefined) slot = inventorySlot(p, name);
      if (slot === undefined) throw new Error("item or slot is required");
      const inventory = p.getInventory().getItems();
      const item = inventory[slot];
      if (!item || item.getId() < 0) throw new Error(`Inventory slot ${slot} is empty`);
      const level = p.getLocation().getZ();
      let target;
      if (targetItem !== undefined) {
        const other = inventorySlot(p, targetItem, slot);
        target = { kind: "inventory", slot: other, itemId: inventory[other].getId() };
      } else if (targetName !== undefined) {
        const { kind, thing } = nearest(p, targetName, undefined, 15);
        target = kind === "npc" ? { kind: "npc", id: thing.index }
          : { kind: kind === "object" ? "loc" : "ground", id: thing.id, x: thing.x, y: thing.y, level };
      } else if (on === "inventory") {
        const other = inventory[targetSlot];
        if (!other || other.getId() < 0) throw new Error(`Inventory slot ${targetSlot} is empty`);
        target = { kind: "inventory", slot: targetSlot, itemId: other.getId() };
      } else if (on) {
        if (id === undefined) throw new Error("id is required");
        target = { kind: on, id, x, y, level };
      } else throw new Error("Give targetItem, target, or on");
      send(p, { type: "inventory_use_on", slot, itemId: item.getId(), target });
      return settle(username, maxTicks);
    }
  );

  tool(
    "close_interface",
    "Close the open interface or dialogue (bank, shop, ...), like pressing Esc.",
    { player },
    ({ player: username }) => send(find(username), { type: "interface_close" })
  );

  tool(
    "chat",
    "Say something in public chat. Text starting with :: runs a command (e.g. ::tele 3222 3218, ::item 1351) if the player has the rights.",
    { player, text: z.string().min(1).max(200) },
    ({ player: username, text }) => send(find(username), { type: "chat", text, messageType: "public" })
  );

  tool(
    "send_packet",
    "Escape hatch: send any decoded client message (see ClientMessage in net/protocol/ClientProtocol.ts), e.g. {\"type\":\"dialogue_continue\",\"widgetId\":15138821,\"childIndex\":-1}.",
    { player, message: z.object({ type: z.string() }).passthrough() },
    ({ player: username, message }) => send(find(username), message)
  );

  tool(
    "wait_ticks",
    "Wait some game ticks (0.6s each), then return position, hitpoints, busy reasons, any open dialogue, input box or interface and new game messages.",
    { player, ticks: z.number().int().min(1).max(MAX_WAIT_TICKS).default(3) },
    async ({ player: username, ticks }) => {
      find(username);
      await sleepTicks(ticks);
      return status(find(username));
    }
  );
};

module.exports.inventorySubOp = inventorySubOp;
