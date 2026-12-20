"use strict";

// PlayerSDK methods of the `read` group: State reads.
// Installed on PlayerSDK.prototype by Sdk.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { BANK_GROUP, DEFAULT_RADIUS, MAX_SCAN_RADIUS, Messages, cacheDefinitions, chunk, clientEquipment, clientInventory, clientWorld, hasOption, pickByName, prayerLit, prayerNames, queriesOf, readDialogue, templateTile, toRegex, track, unpackChunk } = require("../../Sdk.PlayerSdk").shared;

class PlayerSDKStateReads {
  // ---------------------------------------------------------------------------------------
  // State reads
  // ---------------------------------------------------------------------------------------


  /**
   * The whole client view in one object, as rs-sdk's getState(). Builds every part, so call the
   * targeted reads (getInventory, findNearbyNpc, ...) in loops that run every tick.
   */
  getState({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    const near = clientWorld(this.core, p, radius);
    const view = track(p, this.core.World);
    return {
      tick: this.tick(),
      inGame: true,
      player: this.getPlayer(),
      skills: this.getSkills(),
      inventory: this.getInventory(),
      equipment: this.getEquipment(),
      nearbyNpcs: this._withDistance(p, near.npcs),
      nearbyPlayers: this._withDistance(p, near.players),
      nearbyLocs: this._withDistance(p, near.objects),
      groundItems: this._withDistance(p, near.groundItems),
      worldEntities: this.getWorldEntities(),
      gameMessages: this.getChat({ types: ["game", "typed"], limit: 50 }),
      dialog: this.getDialog(),
      interfaces: this.getInterfaces(),
      prompt: view.prompt,
      creationMenu: view.creationMenu,
      shop: this.getShop(),
      bank: { isOpen: this.isBankOpen(), items: this.isBankOpen() ? this.getBankItems() : [] },
      trade: this.getTradeState(),
      combatStyle: this.getCombatStyle(),
      prayers: this.getPrayerState(),
      hintArrow: view.hint,
      projectiles: this.getProjectiles(),
      graphics: this.getGraphics(),
      specialEnergy: this.getPlayer().specialEnergy,
      specialActive: this.getPlayer().specialActive,
      isSkulled: this.getPlayer().skulled,
      autoRetaliateEnabled: this.getPlayer().autoRetaliate,
      opFeedback: { sent: this.sent, lastSentTick: this.lastSentTick },
    };
  }

  /** How many ticks old the state is: the ticks since the client was last sent its scene (its last TICK frame). */
  getStateAge() {
    const scene = track(this.player(), this.core.World).scene;
    return scene.tick < 0 ? 0 : Math.max(0, (this.core.World.getProcessCycle?.() ?? scene.tick) - scene.tick);
  }

  /** When the client was last sent its scene (ms since epoch, as rs-sdk's), or now before the first. */
  getStateReceivedAt() {
    const scene = track(this.player(), this.core.World).scene;
    return scene.receivedAt ?? Date.now();
  }

  // rs-sdk's connection checks. There is no connection here: the SDK runs inside the server, so
  // "connected" means the player is logged in.

  /** Whether the player is logged in. */
  isConnected() {
    return this.isOnline();
  }

  /** Whether the player is logged in (rs-sdk: the gateway accepted the credentials). */
  isAuthenticated() {
    return this.isOnline();
  }

  /** "connected" while the player is logged in, "disconnected" after. */
  getConnectionState() {
    return this.isOnline() ? "connected" : "disconnected";
  }

  /** This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. */
  getPlayer() {
    const p = this.player();
    const { Skill } = this.core;
    const view = track(p, this.core.World); // what the client was sent
    const scene = require("../../ClientScene.PlayerSdk").clientScene(this.core, p);
    const me = scene.self;
    const level = (skill) => view.skills.get(skill.getIndex()) ?? { level: 0, max: 0 };
    const attacker = scene.players.concat(scene.npcs).find((entry) => entry !== me && entry.faces === p);
    return {
      name: p.getDisplayName?.() ?? p.getUsername(), index: me.index,
      x: me.x, y: me.y, z: me.z,
      hitpoints: level(Skill.HITPOINTS).level, maxHitpoints: level(Skill.HITPOINTS).max,
      prayerPoints: level(Skill.PRAYER).level, maxPrayerPoints: level(Skill.PRAYER).max,
      combatLevel: me.combat ?? 0,
      runEnergy: view.runEnergy, running: view.running === true, weightKg: view.weightKg ?? 0,
      specialEnergy: view.specialEnergy ?? null, specialActive: view.specialActive === true,
      skulled: (me.skull ?? -1) >= 0, autoRetaliate: (view.widgets.vars.varps[172] ?? 1) === 0,
      inCombat: !!me.bar || !!me.faces || !!attacker,
      targetIndex: me.faces?.getIndex?.() ?? -1,
      attackerIndex: attacker?.index ?? -1,
      animation: me.anim?.id ?? null, // the animation its own update block last played
      area: this._area(p),
      busy: this._activity(p),
      open: this._waitingOn(p),
      movementBlocked: queriesOf(this).movementBlocked(queriesOf(this).self()) === true,
    };
  }

  /** Every skill: level, base level and experience. */
  getSkills() {
    const view = track(this.player(), this.core.World); // what the client was last sent
    return this.core.Skill.values().map((skill) => {
      const sent = view.skills.get(skill.getIndex()) ?? { level: 0, max: 0, xp: 0 };
      return { name: skill.getName(), level: sent.level, baseLevel: sent.max, experience: sent.xp };
    });
  }

  /** One skill by name (case-insensitive), or null. */
  getSkill(name) {
    return this.getSkills().find((skill) => skill.name.toLowerCase() === String(name).toLowerCase()) ?? null;
  }

  /** One skill's experience. */
  getSkillXp(name) {
    return this.getSkill(name)?.experience ?? null;
  }

  /** The inventory: occupied slots with id, name, amount and options. */
  getInventory() {
    return this._sentItems(clientInventory(this.player(), this.core.World));
  }

  /** The item in an inventory slot, or null. */
  getInventoryItem(slot) {
    return this.getInventory().find((item) => item.slot === slot) ?? null;
  }

  /** The first inventory slot matching a name or pattern, or null. */
  findInventoryItem(pattern) {
    const regex = toRegex(pattern);
    return this.getInventory().find((item) => regex.test(item.name)) ?? null;
  }

  /** Total amount of matching items across every inventory slot. */
  countInventoryItems(pattern) {
    const regex = toRegex(pattern);
    return this.getInventory().filter((item) => regex.test(item.name)).reduce((sum, item) => sum + item.count, 0);
  }

  /** What the player wears, by slot. */
  getEquipment() {
    return this._sentItems(clientEquipment(this.player(), this.core.World));
  }

  /** The item worn in a slot, or null. */
  getEquipmentItem(slot) {
    return this.getEquipment().find((item) => item.slot === slot) ?? null;
  }

  /** The worn item matching a name or pattern, or null. */
  findEquipmentItem(pattern) {
    const regex = toRegex(pattern);
    return this.getEquipment().find((item) => regex.test(item.name)) ?? null;
  }

  /** Whether the bank is open. */
  isBankOpen() {
    return this.isInterfaceOpen(BANK_GROUP);
  }

  /** The open bank's items in display order; `slot` is what bank clicks use. Empty when closed. */
  getBankItems() {
    if (!this.isBankOpen()) return [];
    const { Bank } = this.core;
    return (track(this.player(), this.core.World).bank ?? []).map((item, slot) => ({
      slot, tab: 0, id: item.id, displayId: item.id, name: Messages.itemName(this.core, item.id), count: item.amount,
    })).filter((item) => item.id >= 0 && item.count > 0 && Bank);
  }

  /** The item in a bank slot, or null. */
  getBankItem(slot) {
    return this.getBankItems().find((item) => item.slot === slot) ?? null;
  }

  /** The first bank slot matching a name or pattern, or null. */
  findBankItem(pattern) {
    const regex = toRegex(pattern);
    return this.getBankItems().find((item) => regex.test(item.name)) ?? null;
  }

  /**
   * A clan of one type as the clan packets told the client (CLANSETTINGS and CLANCHANNEL, full and delta): 0 your clan, 1 your
   * Group Ironman group (affined), 2 a guest clan. `{ name, owner, members: [{ name, rank, muted, extraInfo }], vars: { id: value },
   * channel: { name, users: [{ name, rank, world }] } | null }`, or null when the client has none of that type.
   */
  getClan(clanType = 0) {
    const clan = track(this.player(), this.core.World).clans?.[clanType];
    const settings = clan?.settings;
    if (!settings && !clan?.channel) return null;
    return {
      name: settings?.name ?? clan.channel?.name ?? null,
      owner: settings?.members[settings.ownerSlot]?.name ?? null,
      members: (settings?.members ?? []).map((member) => ({ ...member })),
      vars: { ...(settings?.vars ?? {}) },
      channel: clan?.channel ? { name: clan.channel.name, users: clan.channel.users.map((user) => ({ ...user })) } : null,
    };
  }

  /** The open shop: name, currency and stock (slot, name, count, price), or null. */
  getShop() {
    const shop = track(this.player(), this.core.World).widgets.shop; // the SHOP_OPEN packet the client was sent
    if (!shop) return null;
    return {
      name: shop.name, currency: Messages.itemName(this.core, shop.currency), currencyItemId: shop.currency,
      items: shop.items.map((entry) => ({ slot: entry.slot, id: entry.id, name: Messages.itemName(this.core, entry.id), count: entry.count, price: entry.price, sellPrice: entry.sellPrice })),
    };
  }

  /** NPCs the player can see within `radius` tiles: index, id, name, position, options, health. */
  getNearbyNpcs({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).npcs);
  }

  /** The visible NPC with this index, or null. */
  getNearbyNpc(index) {
    return this.getNearbyNpcs({ radius: MAX_SCAN_RADIUS }).find((npc) => npc.index === index) ?? null;
  }

  /** The best name match (shortest name, then nearest); `option` keeps only NPCs offering it. */
  findNearbyNpc(pattern, { radius = DEFAULT_RADIUS, option } = {}) {
    return pickByName(this.getNearbyNpcs({ radius }), pattern, (npc) => hasOption(npc, option));
  }

  /** Other players the player can see within `radius` tiles. */
  getNearbyPlayers({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).players);
  }

  /** The nearest visible player matching a name or pattern, or null. */
  findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {}) {
    return pickByName(this.getNearbyPlayers({ radius }), pattern);
  }

  /** Map objects with options within `radius` tiles: id, name, position, options. */
  getNearbyLocs({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).objects);
  }

  /** The map object with this id on this tile, or null. */
  getNearbyLoc(x, y, id) {
    return this.getNearbyLocs({ radius: MAX_SCAN_RADIUS }).find((loc) => loc.x === x && loc.y === y && (id === undefined || loc.id === id)) ?? null;
  }

  /** A loc by name; `withOption` (rs-sdk's name) or `option` keeps only locs offering it. */
  findNearbyLoc(pattern, { radius = DEFAULT_RADIUS, withOption, option } = {}) {
    return pickByName(this.getNearbyLocs({ radius }), pattern, (loc) => hasOption(loc, withOption ?? option));
  }

  /** Items on the ground within `radius` tiles that this player can see. */
  getGroundItems({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).groundItems.map((item) => ({ ...item, count: item.amount })));
  }

  /** The nearest ground item matching a name or pattern, or null. */
  findGroundItem(pattern, { radius = DEFAULT_RADIUS } = {}) {
    return pickByName(this.getGroundItems({ radius }), pattern);
  }

  /** rs-sdk's wider scans: the same reads with a larger radius (at most 64 tiles). */
  scanNearbyLocs(radius = 32) {
    return Promise.resolve(this.getNearbyLocs({ radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** Ground items within a wider radius than getGroundItems' default. */
  scanGroundItems(radius = 32) {
    return Promise.resolve(this.getGroundItems({ radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** The nearest map object matching a name or pattern within a wider radius. */
  scanFindNearbyLoc(pattern, radius = 32) {
    return Promise.resolve(this.findNearbyLoc(pattern, { radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** The nearest ground item matching a name or pattern within a wider radius. */
  scanFindGroundItem(pattern, radius = 32) {
    return Promise.resolve(this.findGroundItem(pattern, { radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** The open chatbox dialogue: kind, speaker, text and options, or null. */
  getDialog() {
    return readDialogue(this.core, this.player());
  }

  /** The open input prompt (`{ kind: "amount" | "text", title }`) or null. */
  getPrompt() {
    return track(this.player(), this.core.World).prompt;
  }

  /** The open production (make-X) menu: `{ title, items: [{ index, id, name }] }`, or null. */
  getCreationMenu() {
    const menu = track(this.player(), this.core.World).creationMenu; // the CREATION menu the client was sent
    if (!menu || !this.isInterfaceOpen(270)) return null;
    return {
      title: menu.title ?? "",
      items: menu.items.map((id, index) => ({ index, id, name: menu.labels[index] ?? Messages.itemName(this.core, id) })),
    };
  }

  /** What the trade screens show: state, partner, both offers. */
  getTradeState() {
    const trade = track(this.player(), this.core.World).widgets.trade; // the TRADE_OPEN / TRADE_UPDATE packet the client was sent
    const offer = (party) => (party?.offers ?? []).map((item) => ({ slot: item.slot, id: item.id, name: Messages.itemName(this.core, item.id), count: item.amount, amount: item.amount }));
    if (!trade) return { state: "NONE", isOpen: false, partner: null, myOffer: [], theirOffer: [] };
    const { self, other } = trade;
    const confirm = trade.stage === "confirm";
    const state = confirm ? (self.confirmAccepted ? "ACCEPTED_CONFIRM_SCREEN" : "CONFIRM_SCREEN") : (self.accepted ? "ACCEPTED_TRADE_SCREEN" : "TRADE_SCREEN");
    return { state, isOpen: true, partner: other.name || null, myOffer: offer(self), theirOffer: offer(other) };
  }

  /** Prayer points and the prayers switched on, by name. */
  getPrayerState() {
    const p = this.player();
    return {
      points: track(p, this.core.World).skills.get(this.core.Skill.PRAYER.getIndex())?.level ?? 0,
      active: this.getActivePrayers(),
      quickPrayers: track(p, this.core.World).quickPrayers,
    };
  }

  /** The names of the prayers that are on. */
  getActivePrayers() {
    const view = track(this.player(), this.core.World);
    return prayerNames(this.core).filter(({ id }) => prayerLit(view, this.core, id)).map(({ name }) => name);
  }

  /** Whether a prayer (name or id) is on. */
  isPrayerActive(prayer) {
    return prayerLit(track(this.player(), this.core.World), this.core, Messages.prayerId(this.core, prayer));
  }

  /** Every interface mounted right now, as the packets told the client: `{ groupId, target, targetUid, type }`, target as "group:child". */
  getInterfaces() {
    const { widgets } = track(this.player(), this.core.World);
    const mounted = [...widgets.mounts].map(([groupId, { targetUid, type }]) => ({
      groupId, target: `${targetUid >>> 16}:${targetUid & 0xffff}`, targetUid, type,
    }));
    const opened = [...widgets.opened].map(([groupId]) => ({ groupId, target: "root", targetUid: -1, type: 0 }));
    return [...mounted, ...opened];
  }

  /** Whether an interface group is open. */
  isInterfaceOpen(groupId) {
    const { widgets } = track(this.player(), this.core.World);
    return widgets.mounts.has(groupId) || widgets.opened.has(groupId);
  }

  /** The last text sent to a widget (packed group << 16 | child), or null. */
  getWidgetText(widgetId) {
    return track(this.player(), this.core.World).widgets.text.get(widgetId) ?? null;
  }

  /** The option labels sent for a widget (packed uid), or null. */
  getWidgetActions(widgetId) {
    return track(this.player(), this.core.World).widgets.actions.get(widgetId) ?? null;
  }

  /** What the client was told about a widget's look: colour, model, position, angle, animation, flags, heads. Empty fields are null. */
  getWidgetState(widgetId) {
    const { widgets } = track(this.player(), this.core.World);
    const get = (map) => map.get(widgetId) ?? null;
    return {
      colour: get(widgets.colour), model: get(widgets.model), position: get(widgets.position), angle: get(widgets.angle),
      rotateSpeed: get(widgets.rotateSpeed), animation: get(widgets.animation), flags: get(widgets.flags), npcHead: get(widgets.npcHead),
      playerHead: widgets.playerHead.has(widgetId),
    };
  }

  /** The client scripts the server ran lately: `{ tick, scriptId, args, when }`, newest last. */
  getWidgetScripts() {
    return track(this.player(), this.core.World).widgets.scripts.map((script) => ({ ...script }));
  }

  /** An interface's name in the cache (`bank`), by group id; null when the cache has none. */
  interfaceName(groupId) {
    return cacheDefinitions().getInterfaceName(groupId);
  }

  /** The interface's static layout from the cache: every named component, `{ id, uid, name }`. */
  interfaceComponents(groupId) {
    return [...cacheDefinitions().getInterfaceComponents(groupId)].map(([id, name]) => ({ id, uid: (groupId << 16) | id, name }));
  }

  /** `interface:component` for a packed widget uid (`bank:items`), from the cache, or null. */
  componentName(widgetId) {
    return cacheDefinitions().getComponentName(widgetId);
  }

  /** The packed widget uid of `interface:component`, from the cache, or null. */
  componentId(name) {
    return cacheDefinitions().getComponentId(name);
  }

  /** Items shown in a widget (a reward chest, a party list, a shop) or in a numbered inventory. */
  getWidgetItems(widgetIdOrInventoryId) {
    const view = track(this.player(), this.core.World);
    const items = view.widgetItems.get(widgetIdOrInventoryId) ?? view.inventories.get(widgetIdOrInventoryId)?.items ?? [];
    return items.map((item) => ({ ...item, name: Messages.itemName(this.core, item.id) }));
  }

  /** Whether a widget (group << 16 | child) is hidden. */
  isWidgetHidden(widgetId) {
    return track(this.player(), this.core.World).hidden.get(widgetId) === true;
  }

  /**
   * The Slayer task as the client's task overlay and Rewards interface show it, from the Slayer varps and varbits the client was
   * sent (slayer_target, slayer_count, slayer_count_original, slayer_target_bossid, slayer_area, slayer_master, slayer_points,
   * slayer_tasks_completed, slayer_wilderness_tasks_completed), the task named from the cache's slayer_task table, the area from its
   * slayer_area table and the master from the Slayer plugin's master list (the name a player sees): `{ task, taskId, bossId, area,
   * remaining, assigned, master, masterId, points, streak }`. `task` is the lower-case task name ("birds", a boss's own name on a boss
   * task), null when it has none; `taskId` is slayer_target as sent (98 on any boss task) and `bossId` slayer_target_bossid on a boss
   * task; `area` is the overlay's Area line (a Konar task), null when there is none. `streak` is the one the overlay shows: the
   * Wilderness streak on a Krystilia task (cache script helper_slayer_streak: slayer_master 7), the standard streak otherwise.
   */
  getSlayerTask() {
    const varp = (name) => { const id = this.data.cache.varp(name); return id == null ? 0 : this.getVarp(id); };
    const varbit = (name) => { const id = this.data.cache.varbit(name); return id == null ? 0 : this.getVarbit(id); };
    const Slayer = require("../../../skills/slayer/Data.Slayer"); // the cache's slayer tables and the master list: the names a client shows
    const data = Slayer.get();
    const remaining = varp("slayer_count");
    const target = varp("slayer_target");
    let task = remaining > 0 ? data.taskById.get(target) ?? null : null;
    const bossId = task && task.id === Slayer.BOSS_TASK_ID ? varbit("slayer_target_bossid") : null;
    if (bossId != null) task = data.bosses.get(bossId) ?? task;
    const areaId = task ? varp("slayer_area") : 0;
    const area = areaId > 0 ? [...data.areas.values()].find((row) => row.id === areaId) ?? null : null;
    const masterId = varbit("slayer_master");
    const master = data.masters.get(masterId) ?? null;
    const KRYSTILIA = 7; // the cache's helper_slayer_streak tests slayer_master = 7
    return {
      task: task?.name ? String(task.name).toLowerCase() : null, taskId: task ? target : null, bossId,
      area: area ? (area.name || area.text || null) : null,
      remaining: task ? remaining : 0, assigned: task ? varp("slayer_count_original") : 0,
      master: master?.names?.[0] ?? null, masterId: master?.id ?? null,
      points: varbit("slayer_points"), streak: varbit(masterId === KRYSTILIA ? "slayer_wilderness_tasks_completed" : "slayer_tasks_completed"),
    };
  }

  /** A varp's value, as the client was told it. */
  getVarp(id) {
    return track(this.player(), this.core.World).widgets.vars.varps[id] ?? 0;
  }

  /** A varbit's value, as the client was told it. */
  getVarbit(id) {
    return require("../../ClientView.PlayerSdk").varbitOf(track(this.player(), this.core.World).widgets.vars, id);
  }

  /**
   * The map tile an instance tile copies (what the client's region rebuild tells it: each chunk's
   * template), as { x, y, z }; the tile itself outside an instance. Turned chunks give null.
   */
  getTemplateTile(x = this._here().x, y = this._here().y, z = this._here().z) {
    return templateTile(track(this.player(), this.core.World).scene, x, y, z);
  }

  /** The tile of the player's instance that copies a map tile (getTemplateTile's other way), or null. */
  getInstanceTile(x, y, z = 0) {
    // The client's region rebuild (REBUILD_REGION) names the template chunk each zone of its scene copies.
    const region = track(this.player(), this.core.World).scene.region;
    if (!region?.instance) return { x, y, z };
    for (let plane = 0; plane < 4; plane++) {
      for (let cx = 0; cx < 13; cx++) {
        for (let cy = 0; cy < 13; cy++) {
          const chunk = unpackChunk(region.instance[plane][cx][cy]);
          if (!chunk || chunk.rotation !== 0 || chunk.plane !== z) continue;
          if (chunk.chunkX !== Math.floor(x / 8) || chunk.chunkY !== Math.floor(y / 8)) continue;
          return { x: (region.regionX - 6 + cx) * 8 + (x & 7), y: (region.regionY - 6 + cy) * 8 + (y & 7), z: plane };
        }
      }
    }
    return null;
  }

  /** The hint arrow the client shows, or null. */
  getHintArrow() {
    return track(this.player(), this.core.World).hint;
  }

  /** Projectiles sent to this client, newest last; `sinceTick` keeps the recent ones. */
  getProjectiles({ sinceTick = this.tick() - 10 } = {}) {
    return track(this.player(), this.core.World).projectiles.filter((entry) => entry.tick >= sinceTick);
  }

  /** Spot graphics on tiles (a boss's ground attack), newest last. */
  getGraphics({ sinceTick = this.tick() - 10 } = {}) {
    return track(this.player(), this.core.World).graphics.filter((entry) => entry.tick >= sinceTick);
  }

  /** Everything else the client was told, in order: `{ serial, tick, method, args }`. */
  getClientEvents({ method, sinceSerial = 0, limit = 100 } = {}) {
    const events = track(this.player(), this.core.World).events
      .filter((entry) => entry.serial > sinceSerial && (!method || entry.method === method));
    return events.slice(-limit);
  }

  /**
   * Chat and game messages, oldest first: `{ serial, tick, type, from, text }`. `types` filters
   * (game, typed, public, private, request, special); `limit` keeps the newest.
   */
  getChat({ types, from, limit = 100 } = {}) {
    const view = track(this.player(), this.core.World);
    let chat = view.chat;
    if (types) chat = chat.filter((entry) => types.includes(entry.type));
    if (from) {
      const regex = toRegex(from);
      chat = chat.filter((entry) => entry.from && regex.test(entry.from));
    }
    return chat.slice(-limit);
  }

  /** Messages this SDK has not returned from getNewChat before. */
  getNewChat(options = {}) {
    const view = track(this.player(), this.core.World);
    const fresh = this.getChat({ ...options, limit: Infinity }).filter((entry) => entry.serial > (this.chatSeen ?? 0));
    this.chatSeen = view.chatSerial;
    return fresh;
  }

  /** Recent chat from one player. */
  getChatFrom(name, limit = 100) {
    return this.getChat({ from: name, limit });
  }

  /** The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. */
  getGEState() {
    const p = this.player();
    const event = { player: p, state: null };
    this.emit?.("grand-exchange:read-state", event);
    return event.state;
  }
}

module.exports = PlayerSDKStateReads;
