"use strict";

const { track, takeMessages, takeClient, describe, prayerLit, clientInventory, clientEquipment } = require("./ClientView.PlayerSdk");

const MAIN_MODAL_UID = (161 << 16) | 16; // the game screen's modal
const CHATBOX_MODAL_UID = (162 << 16) | 568; // the chatbox's modal (dialogues)
const TRADE_CONFIRM_GROUP = 334; // Trading.CONFIRM_INTERFACE
const BANK_GROUP = 12; // the bank interface (`bankmain` in the cache)
const { clientWorld } = require("./ClientWorld.PlayerSdk");
const Messages = require("./Messages.PlayerSdk");
const { planRoute } = require("./LongRoutePlanner.PlayerSdk");
const Travel = require("./Travel.PlayerSdk");
const SeaRoutes = require("./SeaRoutes.PlayerSdk");
const { FINE_UNITS_PER_TILE } = SeaRoutes;
const { combatSpellObject, gameData } = require("./Data.PlayerSdk");
const { installClientReads } = require("./Reads.PlayerSdk");

// One travel planner per core: it caches which map squares exist.
const travels = new WeakMap();
const travelFor = (core) => {
  if (!travels.has(core)) travels.set(core, Travel.createTravel(core));
  return travels.get(core);
};

// A way there that fails searches the whole reachable map (about a second on the game thread; "no-route" twice), and
// bots that can't get somewhere ask again and again. So a failure is remembered a while: a "no-route" (even past
// requirements) for everyone at that start tile, a "needs-requirements" for that player.
// ponytail: a fixed 5 minutes; a way opened meanwhile (a door, a level, an item) waits that long to be seen.
const NO_ROUTE_MS = 5 * 60 * 1000;
const noRoutes = new Map();
const remember = (key, result) => {
  if (noRoutes.size > 5000) noRoutes.clear();
  noRoutes.set(key, { until: Date.now() + NO_ROUTE_MS, result });
  return result;
};

// The player SDK's low layer, shaped like rs-sdk's PlayerSDK: state reads limited to what this
// player's client is shown, single clicks sent as the client messages a real client sends, and
// waits counted in game ticks. Reads are synchronous; only waits return promises. A successful
// send* means the click was queued for the player's next turn, not that it had its effect.

const DEFAULT_RADIUS = 15;
const MAX_SCAN_RADIUS = 64;
const DEFAULT_WAIT_TICKS = 50;
const MAX_WAIT_TICKS = 6000;

const cacheDefinitions = () => require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions").CacheDefinitions;

/** Thrown out of a wait when the execution running this SDK was stopped (superseded, cancelled, timed out). */
class ExecutionStopped extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "ExecutionStopped";
    this.kind = kind;
  }
}

/** A RegExp from any realm (code from execute_code runs in its own vm context). */
const isRegExp = (value) => Object.prototype.toString.call(value) === "[object RegExp]";

/** A string matches case-insensitively anywhere in the name (as in rs-sdk); a RegExp as written. */
function toRegex(pattern) {
  if (isRegExp(pattern)) return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
  if (typeof pattern === "string") return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  throw new TypeError(
    `name pattern must be a string or RegExp, got ${pattern === null ? "null" : typeof pattern} (${String(pattern)}). `
    + "To look up by id, filter a get*() list by .id, e.g. sdk.getNearbyLocs().find((l) => l.id === 1234)",
  );
}

/** rs-sdk's choice among name matches: the shortest name wins, then the nearest. */
function pickByName(list, pattern, accept = () => true) {
  const regex = toRegex(pattern);
  let best = null;
  for (const entry of list) {
    if (!entry?.name || !regex.test(entry.name) || !accept(entry)) continue;
    if (!best || entry.name.length < best.name.length
      || (entry.name.length === best.name.length && (entry.distance ?? 0) < (best.distance ?? 0))) best = entry;
  }
  return best;
}

const hasOption = (entry, option) => !option
  || (entry.options ?? []).some((label) => (isRegExp(option) ? toRegex(option).test(label) : String(label).toLowerCase() === String(option).toLowerCase()));

class PlayerSDK {
  #checkpointTick = -1;
  #checkpoints = 0;

  /** Test hook: () => Promise resolved after the next world tick. Unset in a running server. */
  static nextTick = null;

  /**
   * @param {object} options
   * @param {object} options.core the plugin core API (`api.core`)
   * @param {string} options.username the player this SDK drives
   * @param {object} [options.execution] set by a runner: `{ signal, gate }` stops or holds waits
   * @param {Function} [options.emit] the plugin api's emitCustomEvent, for reads other plugins answer
   * @param {object} [options.owner] the player itself, for a server bot's own client (sdk.admin.client)
   * @param {boolean|"any"} [options.allowAnyPlayer] grants sdk.admin: true for the bot-script runtime
   *   (server bots only), "any" for code the agent MCP runs (execute_code, bot_plan op run: any player);
   *   never the MCP's player tools, a client or a sandbox
   */
  constructor({ core, username, execution = null, emit = null, owner = null, allowAnyPlayer = false }) {
    this.core = core;
    this.allowAnyPlayer = allowAnyPlayer;
    this.owner = owner;
    this.emit = emit;
    this.username = username;
    this.execution = execution;
    this.sent = 0;
    this.lastSentTick = -1;
    this.blockedDoors = new Map();
  }

  // ---------------------------------------------------------------------------------------
  // The player
  // ---------------------------------------------------------------------------------------

  /** The live player object (for the runtime and the MCP; scripts read state through the SDK). */
  player() {
    const p = this.owner ?? this.core.World.getPlayerByName(this.username);
    if (!p) throw new Error(`${this.username} is not online`);
    track(p, this.core.World);
    return p;
  }

  /** Static knowledge in three buckets, `sdk.data.cache`, `.db` and `.server` (DataBuckets.PlayerSdk), plus the flat entries it always had. */
  get data() {
    return require("./DataBuckets.PlayerSdk").dataOf();
  }

  /**
   * The agent MCP's admin surface (setup, spawning, acting on any player): `sdk.admin`, for the code
   * the MCP runs and nothing else. Bot scripts have none, and neither has a player's client: a script
   * is `sdk` (what a client sees and does) and nothing more. There is no `sdk.admin`.
   */
  get admin() {
    if (this.allowAnyPlayer !== "any") throw new Error("sdk.admin is for the agent MCP's code; a script uses sdk, which is what a client sees and does (docs/agents/bot-scripts.md)");
    return adminOf(this);
  }

  /**
   * The plan machinery (player-sdk/plan/Plan.PlayerSdk: deploying, arming, triggers, the waiting-player prompt, setting players
   * up), for the code the agent MCP runs (`execute_code`, a `bot_plan` run's code) to prototype orchestration, a new trigger say.
   * Never for a saved script, a saved plan, a `define_script` draft, a sandboxed run or a client: a script is one player's brain;
   * what it does goes in the script, who runs it where and when in a plan (docs/agents/bot-deployment.md). The module is bound to
   * the host once (BotScripts: Plan.useHost), so this is the same machinery the `bot_plan` tool drives.
   */
  get plan() {
    if (this.allowAnyPlayer !== "any") throw new Error("sdk.plan is for the agent MCP's code (execute_code); a script, a define_script draft and a sandboxed run get none: a script plays one player, and deploying, arming, triggers and player setup belong in a plan (docs/agents/bot-deployment.md)");
    return require("./plan/Plan.PlayerSdk");
  }

  /** Whether the player is online. */
  isOnline() {
    if (this.owner) return this.owner.isRegistered?.() === true;
    return !!this.core.World.getPlayerByName(this.username);
  }

  /** The game tick now (the world's process cycle). */
  tick() {
    return this.core.World.getProcessCycle();
  }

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
      nearbyNpcs: this.#withDistance(p, near.npcs),
      nearbyPlayers: this.#withDistance(p, near.players),
      nearbyLocs: this.#withDistance(p, near.objects),
      groundItems: this.#withDistance(p, near.groundItems),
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

  /** The state once the player is in the game: at once, as there is nothing to load. */
  async waitForReady() {
    await this.checkpoint();
    return this.getState();
  }

  /** The state after the next game tick. */
  async waitForStateUpdate() {
    await this.waitForTicks(1);
    return this.getState();
  }

  /** Wait `ticks` game ticks; rs-sdk's form of waitForTicks. */
  async sendWait(ticks = 1) {
    await this.waitForTicks(ticks);
    return { success: true, message: `Waited ${ticks} ticks` };
  }

  /** This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. */
  getPlayer() {
    const p = this.player();
    const { Skill } = this.core;
    const view = track(p, this.core.World); // what the client was sent
    const scene = require("./ClientScene.PlayerSdk").clientScene(this.core, p);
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
      area: this.#area(p),
      busy: this.#activity(p),
      open: this.#waitingOn(p),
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
    return this.#sentItems(clientInventory(this.player(), this.core.World));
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
    return this.#sentItems(clientEquipment(this.player(), this.core.World));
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

  /**
   * The Group Ironman group as its tab draws it (clan type 1): `{ name, leader, size, prestige, lives, members: [{ name, leader,
   * online, world, prestige }] }`, or null outside a group. online/world from the clan channel; a member's prestige star is extra-info
   * bit 28; size, group prestige and Hardcore lives are clan settings 37, 39 and 41 (gim_sidepanel's scripts).
   */
  getGroup() {
    const clan = this.getClan(GIM_CLAN_TYPE);
    if (!clan || !clan.members.length) return null;
    const online = new Map((clan.channel?.users ?? []).map((user) => [user.name.toLowerCase(), user.world]));
    return {
      name: clan.name, leader: clan.owner, size: clan.vars[37] ?? clan.members.length, prestige: clan.vars[39] === 1, lives: clan.vars[41] ?? 0,
      members: clan.members.map((member) => ({
        name: member.name, leader: member.name === clan.owner, online: online.has(member.name.toLowerCase()),
        world: online.get(member.name.toLowerCase()) ?? null, prestige: (member.extraInfo & (1 << 28)) !== 0,
      })),
    };
  }

  /**
   * The account type the client shows (the ironman varbit): "none", "ironman", "ultimate", "hardcore", "group",
   * "group-hardcore" or "group-unranked"; null when the cache does not name the varbit.
   */
  accountMode() {
    const varbit = this.data.cache.varbit("ironman");
    if (varbit == null) return null;
    return ACCOUNT_MODES[this.getVarbit(varbit)] ?? "none";
  }

  /**
   * The quest list and its overviews: `{ name, state, members, difficulty, requirements, startNpc, start }` per quest. `state` is
   * "not_started", "in_progress" or "complete" (the quest's var as sent, against the cache row's states); `requirements`
   * (`skills` by name, `quests` by name, `questPoints`, `combat`) is in `unmetRequirements`' shape; `start` is the overview's
   * "Show on Map" point. `query`: `name` (one quest), `state` (only quests in it).
   */
  questStates(query = {}) {
    return require("./ClientQuests.PlayerSdk").questStates(this.core, track(this.player(), this.core.World).widgets.vars, query);
  }

  /** The quest points the quest tab shows (varp 101). */
  questPoints() {
    return require("./ClientQuests.PlayerSdk").questPoints(track(this.player(), this.core.World).widgets.vars);
  }

  /**
   * The achievement diary tab, per diary tier: `{ diary, name, tier, done, total, complete, claimed, tasks }`. `done` is how many
   * of the tier's tasks are done, as sent (the client is not told which); `tasks` are the journal's texts. `query`: `diary`
   * ("varrock"), `tier` ("easy").
   */
  diaryStates(query = {}) {
    return require("./ClientQuests.PlayerSdk").diaryStates(track(this.player(), this.core.World).widgets.vars, query);
  }

  /**
   * The Group Ironman group storage while it is open (interface shared_bank): its items as the client draws them, from inventory
   * inv_group_temp, `[{ slot, id, name, count }]`; null when it is not open.
   */
  getGroupStorage() {
    const main = this.data.cache.interface("shared_bank");
    const inv = this.data.cache.inv("inv_group_temp");
    if (main == null || inv == null || !this.isInterfaceOpen(main)) return null;
    return this.getWidgetItems(inv).map(({ slot, id, name, amount }) => ({ slot, id, name, count: amount }));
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
    return this.#withDistance(p, clientWorld(this.core, p, radius).npcs);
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
    return this.#withDistance(p, clientWorld(this.core, p, radius).players);
  }

  /** The nearest visible player matching a name or pattern, or null. */
  findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {}) {
    return pickByName(this.getNearbyPlayers({ radius }), pattern);
  }

  /** Map objects with options within `radius` tiles: id, name, position, options. */
  getNearbyLocs({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this.#withDistance(p, clientWorld(this.core, p, radius).objects);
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
    return this.#withDistance(p, clientWorld(this.core, p, radius).groundItems.map((item) => ({ ...item, count: item.amount })));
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

  /** Boats and other world entities the client draws. */
  getWorldEntities() {
    // The boats the client was sent (WORLDENTITY_INFO, REBUILD_WORLDENTITY), the one it stands on first. Its own boat's sails and its
    // role on board are its sailing panel's varbits; another boat's sails and heading are what the client sees: where it points.
    const p = this.player();
    const view = track(p, this.core.World);
    const scene = require("./ClientScene.PlayerSdk");
    const me = scene.clientScene(this.core, p).self;
    const aboard = me ? scene.boatAt(view.scene, me.x, me.y) : null;
    const varbit = (id) => require("./ClientView.PlayerSdk").varbitOf(view.widgets.vars, id, this.core.CacheDefinitions);
    const root = me ? (me.boat ?? me) : null;
    const tileOf = (boat) => ({ x: Math.floor(boat.fineX / 128), y: Math.floor(boat.fineY / 128) });
    const distance = (boat) => (root ? Math.max(Math.abs(tileOf(boat).x - root.x), Math.abs(tileOf(boat).y - root.y)) : 0);
    return [...view.scene.boats.values()]
      .filter((boat) => boat.fineX !== undefined)
      .sort((a, b) => (a === aboard ? -1 : b === aboard ? 1 : distance(a) - distance(b)))
      .map((boat) => {
        const own = boat === aboard;
        const mode = own ? varbit(SAILING_MOVE_MODE_VARBIT) : null;
        return {
          entityIndex: boat.entityIndex, configId: boat.configId, ...tileOf(boat), z: 0,
          sizeX: boat.sizeX, sizeZ: boat.sizeZ, fineX: boat.fineX, fineY: boat.fineY, angle: boat.orientation, heading: boat.orientation,
          moveMode: mode === null ? null : mode === SAILING_MOORED ? 0 : mode, aboard: own,
          owner: own && varbit(SAILING_ROLE_VARBIT) === SAILING_ROLE_CAPTAIN,
        };
      });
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

  /**
   * What the client's Quest Helper panel was told (the "quest-helper" plugin messages, ClientQuestHelper.PlayerSdk.js): the quest
   * list (`catalog`), the newest step (`result`: text, targets, dialogue choices, requirements, the quest's progress) and the last
   * few (`results`), or the `error` the server sent instead. A player who runs Quest Helper sees all of it.
   */
  getQuestHelper() {
    const qh = track(this.player(), this.core.World).questHelper; // the quest-helper plugin messages the client was sent
    if (!qh) return { catalog: null, result: null, results: [], error: null };
    return { catalog: qh.catalog, result: qh.results[qh.results.length - 1] ?? null, results: [...qh.results], error: qh.error };
  }

  /**
   * The snapshot a client's Quest Helper sends with an evaluate request, built from what this client holds: its scene (NPCs, locs and
   * ground items in view), what it carries and wears, its skills, the variables and interface text it was sent, and its position.
   * The same shape the agent MCP's headless snapshot has (Snapshot.QuestHelper.js); the server then puts its own vars, quest
   * states, containers and position over it, as it does for a browser.
   */
  getQuestHelperSnapshot({ radius = 32 } = {}) {
    const view = track(this.player(), this.core.World); // what the client was sent
    const me = this.getPlayer();
    const base = (tile) => ((tile >> 3) - 6) * 8;
    const items = (list) => list.map((item) => ({ id: item.id, quantity: item.amount ?? item.count ?? 1, slot: item.slot }));
    const skills = {};
    for (const skill of this.getSkills()) skills[String(skill.name).toUpperCase()] = { real: skill.baseLevel, boosted: skill.level, xp: skill.experience };
    const widgets = [];
    for (const [id, text] of view.widgets.text) if (typeof text === "string" && text.length && widgets.length < 2000) widgets.push({ id, text });
    for (const [group, open] of view.widgets.opened) if (open?.modal && !widgets.some((widget) => widget.id === group << 16)) widgets.push({ id: group << 16 });
    return {
      hintArrowNpcIndex: -1,
      varps: { ...view.widgets.vars.varps }, varbits: { ...view.widgets.vars.varbits }, varbitDefinitions: {}, questStates: {},
      inventory: items(this.getInventory()), equipment: items(this.getEquipment()),
      localPlayer: { index: me.index, name: me.name, x: me.x, y: me.y, plane: me.z },
      skills,
      npcs: this.getNearbyNpcs({ radius }).map((npc) => ({
        index: npc.index, ecsIndex: npc.index, id: npc.id, transformedId: npc.id, name: npc.name ?? "", x: npc.x, y: npc.y, plane: npc.z,
        animation: npc.animation ?? -1, orientation: 0, combatLevel: npc.combatLevel ?? 0, interactingIndex: npc.interactingIndex ?? -1,
      })),
      objects: this.getNearbyLocs({ radius }).map((loc) => ({ id: loc.id, x: loc.x, y: loc.y, plane: loc.z ?? me.z, type: loc.type ?? 10, orientation: loc.orientation ?? 0 })),
      groundItems: this.getGroundItems({ radius }).map((item) => ({ id: item.id, quantity: item.amount, x: item.x, y: item.y, plane: item.z })),
      widgets,
      baseX: base(me.x), baseY: base(me.y), plane: me.z, tick: this.tick(),
    };
  }

  /** The selected attack style: its combat-tab button (slot) and fight type name. */
  getCombatStyle() {
    const p = this.player();
    const view = track(p, this.core.World);
    const weapon = clientEquipment(p, this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const weaponInterface = (weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null)?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED;
    const fightType = Object.values(weaponInterface.getFightType?.() ?? {})[view.widgets.vars.varps[43] ?? 0] ?? null; // varp 43 is the chosen style
    const name = Object.entries(this.core.FightType ?? {}).find(([, value]) => value === fightType)?.[0] ?? null;
    return { slot: fightType?.getChildId?.() ?? null, name };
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
    const Slayer = require("../skills/slayer/Data.Slayer"); // the cache's slayer tables and the master list: the names a client shows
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
    return require("./ClientView.PlayerSdk").varbitOf(track(this.player(), this.core.World).widgets.vars, id);
  }

  /**
   * The map tile an instance tile copies (what the client's region rebuild tells it: each chunk's
   * template), as { x, y, z }; the tile itself outside an instance. Turned chunks give null.
   */
  getTemplateTile(x = this.#here().x, y = this.#here().y, z = this.#here().z) {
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

  /**
   * The walking route to a tile on this plane, without walking it: `{ result, from, destination,
   * tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate
   * carries `door: true` and the `doors` there; doors are never opened.
   */
  findPath(x, y, { exact = false } = {}) {
    const p = this.player();
    const from = this.#here();
    const destination = { x, y, z: from.z };
    const doors = new Map();
    const doorsAt = (dx, dy, dz) => {
      const key = `${dx},${dy},${dz}`;
      if (!doors.has(key)) doors.set(key, this.isDoorTemporarilyBlocked(dx, dy, dz) ? [] : this.#doorsAt(p, dx, dy, dz));
      return doors.get(key);
    };
    const plan = planRoute({
      from, to: { x, y },
      ...(exact ? { goalReach: 0, exactOnly: true } : {}),
      getFlag: require("./ClientCollision.PlayerSdk").flagsFor(p, this.core), // the client's map: its scene's, the cache's beyond
      isDoor: (dx, dy, dz) => doorsAt(dx, dy, dz).length > 0,
    });
    if (!plan) return { result: "no-route", from, destination, waypoints: [] };
    const waypoints = plan.waypoints.map((point, index, points) => {
      if (!point.door) return point;
      const before = points[index - 1] ?? from;
      return { ...point, doors: [...doorsAt(point.x, point.y, point.z), ...doorsAt(before.x, before.y, before.z)] };
    });
    return { result: "planned", from, destination, tiles: plan.tiles, waypoints };
  }

  /** findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. */
  async sendFindPath(x, y, maxWaypoints = 500) {
    const route = this.findPath(x, y);
    if (route.result !== "planned") return { success: false, waypoints: [], error: `No route to (${x}, ${y})` };
    const last = route.waypoints.at(-1);
    return {
      success: true,
      waypoints: route.waypoints.slice(0, maxWaypoints).map((point) => ({ x: point.x, z: point.y, level: point.z })),
      reachedDestination: !!last && Math.max(Math.abs(last.x - x), Math.abs(last.y - y)) <= 1,
    };
  }

  /**
   * The requirements this player does not meet, as readable reasons (`[]`: it meets them all), checked as planTravel checks a
   * transport's: from what the client was sent (its skill levels, what it carries and wears, the quest list's and the diary
   * tab's variables). `requirement`: `{ skills, items, quests, varbits, varps }`, each in the transports' own format (`skills:
   * "40 Agility; 30 Thieving"`, `items: "1925=1|ROPE=1"`, `quests: "Dragon Slayer I"`, `varbits: "4560>2"`), or friendlier:
   * `skills: { agility: 40 }`, `quests: ["Dragon Slayer I"]`, `items: [{ id: 954, count: 1 }]` (all of them).
   */
  unmetRequirements(requirement = {}) {
    const list = (value, map) => (Array.isArray(value) ? value.map(map) : value && typeof value === "object" ? Object.entries(value).map(map) : [String(value ?? "")]).join(";");
    const req = {
      skills: typeof requirement.skills === "string" ? requirement.skills : list(requirement.skills, ([name, level]) => `${level} ${name}`),
      quests: typeof requirement.quests === "string" ? requirement.quests : list(requirement.quests, (name) => name),
      items: typeof requirement.items === "string" ? requirement.items
        : (requirement.items ?? []).map((item) => `${item.id}=${item.count ?? 1}`).join("&"),
      varbits: [requirement.varbits ?? []].flat().join(";"),
      varps: [requirement.varps ?? []].flat().join(";"),
    };
    return travelFor(this.core).unmet(this.player(), req, Travel.itemGroupsOf());
  }

  /**
   * A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor,
   * joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports
   * (plugins/player-sdk/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests,
   * varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } | { kind:
   * "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only
   * transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport
   * keys (from a leg's `key`) to route around. `maxExpansions` bounds each search (a quick "is it near" check): a search it stops is
   * `{ result: "no-route", reason: "search-limit" }`, not remembered. actions.planRoute is the same plan spread over game ticks. `reach` (0 to 10
   * tiles) ends the route that close to (x, y), as a player stands across a bank booth or a counter from the NPC behind it: a route to a
   * tile no one can stand on (a banker, a booth) is then one search that arrives, not a search of the whole map that never does. Default:
   * within 1 tile; `exact` means 0.
   */
  planTravel(x, y, z, options = {}) {
    return Travel.drive(this.#planning(x, y, z, options));
  }

  /** planTravel as a generator that yields while it searches (every `slice` tiles): actions.planRoute spreads it over ticks. */
  [Travel.PLANNING](x, y, z, options = {}) {
    return this.#planning(x, y, z, options);
  }

  *#planning(x, y, z, { exact = false, avoid = [], teleports = false, maxExpansions, slice, reach = null } = {}) {
    const p = this.player();
    const { transportKey, describe, itemGroupsOf } = Travel;
    const travel = travelFor(this.core);
    const here = this.#here();
    const goal = { x, y, z: z ?? here.z };
    const goalReach = exact ? 0 : Number.isInteger(reach) && reach >= 0 ? Math.min(reach, 10) : null;
    const memo = [here.x, here.y, here.z, goal.x, goal.y, goal.z, exact, [...avoid].sort(), teleports, goalReach ?? ""].join(",");
    const mine = memo + "," + p.getUsername();
    for (const k of [memo, mine]) { const hit = noRoutes.get(k); if (hit && hit.until > Date.now()) return hit.result; }
    const failed = new Set(avoid);
    let limited = false;
    // One search: null when there is none. A caller's own maxExpansions stopping it is noted (unknown, so not remembered); the
    // planner's default bound stopping it is a no-route, as before.
    const search = function* (options) { options = { ...options, reach: goalReach }; const route = travel.planning ? yield* travel.planning(p, goal, { ...options, maxExpansions, slice }) : travel.plan(p, goal, options); if (route?.limited) { limited ||= maxExpansions != null; return null; } return route; };
    const viaTeleport = (options) => (teleports ? this.#viaTeleport(p, search, goal, options) : null);
    const withKeys = (legs) => legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: transportKey(leg.transport) } : leg));
    const walked = (route) => ({ result: "planned", legs: withKeys(route.legs), cost: route.cost });
    // With teleports, a teleport this player can cast here, then the way from where it lands, when that is quicker.
    const planned = function* (route) { return (yield* (viaTeleport({ exact, failed, walking: route && walked(route) }) ?? none())) ?? walked(route); };
    const none = function* () { return null; };
    const miss = (result, key) => (limited ? { result: "no-route", reason: "search-limit" } : remember(key, result));
    // Past requirements first: no way at all then costs one search, not two. Its best route, when this player meets
    // every transport on it, is also their best (their routes are a part of these).
    const unrestricted = yield* search({ exact, failed, ignoreRequirements: true });
    // With teleports the answer depends on this player (its runes, levels, quests, book): remembered for it alone.
    if (!unrestricted) return (yield* (viaTeleport({ exact, failed }) ?? none())) || miss({ result: "no-route" }, teleports ? mine : memo);
    const needs = unrestricted.legs.filter((leg) => leg.kind === "transport" && leg.transport.type !== "map-door")
      .map((leg) => ({ ...describe(leg.transport), unmet: travel.unmet(p, leg.transport, itemGroupsOf()) }))
      .filter((entry) => entry.unmet.length);
    if (!needs.length) return yield* planned(unrestricted);
    const route = yield* search({ exact, failed });
    if (route) return yield* planned(route);
    return (yield* (viaTeleport({ exact, failed }) ?? none())) || miss({ result: "needs-requirements", needs }, mine);
  }

  /**
   * The quickest route that starts with a teleport this player can cast where it stands (runes in its bag or from a worn staff, not a
   * rune pouch; levels, quests, spellbook and
   * the Wilderness level; Travel.teleports()), if it beats `walking`: the teleports landing nearest the goal are planned from where
   * they land. A teleport leg: `{ kind: "teleport", teleport: { type, name, to, ticks }, key }`. null when none helps.
   */
  *#viaTeleport(p, search, goal, { exact, failed, walking = null }) {
    const travel = travelFor(this.core);
    const here = this.#here();
    const wilderness = require("../areas/Wilderness.plugin").wildernessLevelOfTile?.(new this.core.Location(here.x, here.y, here.z)) ?? 0;
    const far = (tile) => Math.max(Math.abs(tile.x - goal.x), Math.abs(tile.y - goal.y)) + (tile.z === goal.z ? 0 : 64);
    const itemGroups = Travel.itemGroupsOf();
    // A worn staff supplies its element's runes, as for any cast (ElementalStaves.staffRunes over the client's own worn weapon): those
    // runes are not needed in the bag. A rune pouch's runes are not counted.
    const weapon = clientEquipment(p, this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const supplied = require("../items/ElementalStaves.plugin").staffRunes(weapon);
    const bagNeeds = (teleport) => !supplied.length || !teleport.items ? teleport : { ...teleport, items: String(teleport.items).split("&&")
      .filter((term) => !supplied.includes(itemGroups[term.split("=")[0]]?.[0])).join("&&") || null };
    const usable = Travel.teleports()
      .filter((teleport) => !failed.has(`teleport:${teleport.name}`) && wilderness <= (teleport.wilderness ?? 20) && far(teleport.to) + 20 < far(here))
      .filter((teleport) => travel.unmet(p, bagNeeds(teleport), itemGroups).length === 0)
      .sort((a, b) => far(a.to) - far(b.to));
    let best = walking;
    const seen = new Set();
    for (const teleport of usable) {
      if (seen.has(teleport.name) || seen.size >= 3) continue;
      seen.add(teleport.name);
      const route = yield* search({ exact, failed, from: teleport.to });
      if (!route) continue;
      const cost = (teleport.ticks ?? 5) + route.cost;
      if (best && best.cost <= cost) continue;
      best = { result: "planned", cost, legs: [
        { kind: "teleport", key: `teleport:${teleport.name}`, teleport: { type: teleport.type, name: teleport.name, to: teleport.to, ticks: teleport.ticks } },
        ...route.legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: Travel.transportKey(leg.transport) } : leg)),
      ] };
    }
    return best && best !== walking ? best : null;
  }

  /**
   * A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull
   * kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js):
   * `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or
   * `{ result: "not-aboard" }`. actions.sailTo steers along it.
   */
  planSail(x, y, { tolerance = 2 } = {}) {
    // The boat the client stands on (its world entity), its hull the boat type's (static deck data), the sea the map's.
    const { BoatManager } = this.core;
    const boat = this.getWorldEntities().find((entity) => entity.aboard);
    if (!boat) return { result: "not-aboard" };
    const from = { x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) };
    const hull = require("./ClientScene.PlayerSdk").deckOf(boat.configId)?.hull;
    return SeaRoutes.planSail((tx, ty) => BoatManager.isSailable(tx, ty, boat.z), from, { x, y }, { hull, tolerance });
  }

  /**
   * Click the loc or NPC a planned transport takes (a planTravel leg's `transport`), from near its
   * origin: `{ kind, name, id, x, y, option, opensFirst? }`, where opensFirst means the click
   * opened a closed loc and the transport's own click is still to come. `{ error }` when nothing
   * near offers it.
   */
  clickTransport(transport) {
    const p = this.player();
    const travel = travelFor(this.core);
    const click = travel.resolveClick(p, transport);
    if (click.error) return { error: click.error };
    this.send(travel.clickPacket(p, click));
    // An "Open trapdoor" multiloc only opens: its descent is a second click (the Edgeville trapdoor 12266,
    // which now opens only from its east side, #7942). The floor check keeps multiloc doors stepping through.
    const [, fromY, fromZ] = transport.from, [, toY, toZ] = transport.to;
    const opensFirst = click.opensFirst || (click.kind === "object" && /^open$/i.test(click.option)
      && travel.family(click.thing.id, transport) && (toZ !== fromZ || Math.abs(toY - fromY) >= 6400));
    return { kind: click.kind, name: click.thing.name, id: click.thing.id, x: click.thing.x, y: click.thing.y, option: click.option,
      ...(opensFirst ? { opensFirst: true } : {}) };
  }

  /** A door `walkTo` gave up on stays out of routes for `ticks` (rs-sdk's temporary door block). */
  blockDoorTemporarily(x, y, z, ticks = 100) {
    this.blockedDoors.set(`${x},${y},${z}`, this.tick() + ticks);
  }

  /** Whether walkTo is avoiding the door on this tile (one that would not open). */
  isDoorTemporarilyBlocked(x, y, z) {
    const until = this.blockedDoors.get(`${x},${y},${z}`);
    return until !== undefined && until > this.tick();
  }

  /** The Grand Exchange as its client sees it: offer slots from their varps, or null outside it. */
  getGEState() {
    const p = this.player();
    const event = { player: p, state: null };
    this.emit?.("grand-exchange:read-state", event);
    return event.state;
  }

  // ---------------------------------------------------------------------------------------
  // Single clicks
  // ---------------------------------------------------------------------------------------

  /**
   * Any player-input client message (see ClientMessage in net/protocol/ClientProtocol.ts), as a
   * real client sends it. Session messages (login, handshake, ping, raw bytes) are refused. It is
   * queued and acted on at the start of the player's turn, as a client's click is: a bot's brain
   * runs before the players' turns, so a click it makes is acted on in the same tick, and its
   * result is seen in the next update, as a client sees it.
   */
  send(message) {
    return this.#dispatch(message);
  }

  /**
   * One frame to the client's Quest Helper channel, as its panel sends it: `{ type: "catalog" | "select" | "evaluate" | "close" |
   * "chunk", protocol: 1, session, ... }` (QuestHelperRuntime.receive). A frame over the plugin packet's size goes as chunks
   * (actions.questHelper does that).
   */
  sendQuestHelper(frame) {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) throw new Error("questHelper needs a frame object");
    return this.#dispatch({ type: "plugin_message", channel: "quest-helper", data: frame });
  }

  #dispatch(message) {
    if (!message || typeof message.type !== "string") throw new Error("send needs a client message with a type");
    if (SESSION_MESSAGES.has(message.type)) throw new Error(`${message.type} is a session message, not player input`);
    // A client's message is bytes: every number in it is a whole number a packet field can carry. One no client could
    // send (a fraction, NaN, past 32 bits) is refused here; the handlers check the rest, as they do a client's.
    const unsendable = wireless(message);
    if (unsendable) throw new Error(`${message.type}: ${unsendable} is not a value a client's packet can carry`);
    const p = this.player();
    // A server bot gets a client input queue the first time the SDK drives it.
    if (p.isPlayerBot?.() === true) this.core.attachBotInput?.(p);
    if (!this.core.dispatchClientMessages(p, [message])) {
      throw new Error(`${this.username} cannot take input (no connection or bot input)`);
    }
    this.sent += 1;
    this.lastSentTick = this.tick();
    return { success: true, sent: message };
  }

  /** Click a tile to walk there (run: force running on or off for this walk). */
  sendWalk(x, y, run) {
    return this.send(Messages.walk(x, y, run));
  }

  /** Click an option (label or 1-based number) on a map object. */
  sendInteractLoc(x, y, id, option = 1) {
    if (typeof option === "string") {
      // A client sends an option it shows on the object: the form it draws, from the variables it was sent.
      const vars = require("./Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
      const shown = (this.core.ObjectDefinition.forPlayer(id, vars)?.getInteractions?.() ?? []).filter(Boolean);
      if (shown.length && !shown.some((label) => label.toLowerCase() === option.toLowerCase())) {
        throw new Error(`The object shows no "${option}" option; options: ${shown.join(", ")}`);
      }
    }
    return this.send(Messages.objectOption(id, x, y, option));
  }

  /** Click an option (label or 1-based number) on an NPC by its index. */
  sendInteractNpc(index, option = 1) {
    const npc = require("./ClientScene.PlayerSdk").clientScene(this.core, this.player()).npcs.find((entry) => entry.index === index); // what the client shows
    if (!npc) throw new Error(`No NPC at index ${index} in view`);
    if (this.#widgets().hideNpcOps) throw new Error("The client shows no NPC options now (a cutscene or a scripted scene hides them)");
    if (typeof option === "number") {
      if (option >= 1 && option <= 5 && !require("./Scene.PlayerSdk").opShown(npc.enabledOps, option - 1)) {
        throw new Error(`The NPC shows no option ${option} now (its enabled options hide it)`);
      }
      return this.send({ type: "npc_option", index, clickType: option });
    }
    const vars = require("./Doors.PlayerSdk").clientVars(this.player(), this.core.World, this.core.CacheDefinitions);
    const definition = require("./ClientWorld.PlayerSdk").npcDefinitionFor(this.core, npc.typeId, vars);
    return this.send(Messages.npcOption(this.core, npc, option, definition));
  }

  /** Click Talk-to on an NPC by index. */
  sendTalkToNpc(index) {
    return this.sendInteractNpc(index, "Talk-to");
  }

  /** Click Attack, Trade with, Follow (or a 1-based slot) on another player by index. */
  sendInteractPlayer(index, option = "Attack") {
    return this.send(Messages.playerOption(index, option));
  }

  /** Click Take (or another option) on a ground item. */
  sendPickup(x, y, itemId, option = "Take") {
    if (this.#widgets().hideObjOps) throw new Error("The client shows no ground item options now (a cutscene or a scripted scene hides them)");
    return this.send(Messages.groundItemOption(itemId, x, y, option));
  }

  /** Click an inventory option (Eat, Wield, Bury, ...; default the first) on the item in `slot`. */
  sendUseItem(slot, option = 1) {
    return this.send(Messages.inventoryOption(this.player(), slot, option));
  }

  /** An inventory option's submenu entry (Rub → a teleport destination). */
  sendUseItemSubOption(slot, option, subOption) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.inventorySubOption(this.core, item.getId(), slot, option, subOption));
  }

  /** Click the worn item in equipment `slot` (Remove). */
  sendUseEquipmentItem(slot) {
    return this.send(Messages.unequip(this.player(), slot));
  }

  /** Click Drop on an inventory slot. */
  sendDropItem(slot) {
    return this.send(Messages.dropItem(this.player(), slot));
  }

  /** Use an inventory slot on another. */
  sendUseItemOnItem(slot, targetSlot) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "inventory", slot: targetSlot }));
  }

  /** Use an inventory slot on a map object. */
  sendUseItemOnLoc(slot, x, y, id) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "loc", id, x, y }));
  }

  /** Use an inventory slot on an NPC. */
  sendUseItemOnNpc(slot, index) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "npc", index }));
  }

  /** Use an inventory slot on a player. */
  sendUseItemOnPlayer(slot, index) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "player", index }));
  }

  /** Use an inventory slot on a ground item. */
  sendUseItemOnGroundItem(slot, x, y, itemId) {
    return this.send(Messages.useItemOn(this.player(), slot, { kind: "ground", id: itemId, x, y }));
  }

  /** Make `amount` (1-28) of a production menu item, by its index or a name pattern. */
  sendMakeItem(item, amount = Messages.CREATION_MENU_MAX_QUANTITY) {
    const menu = this.getCreationMenu();
    if (!menu) throw new Error("No production menu is open");
    const entry = typeof item === "number" ? menu.items[item] : pickByName(menu.items, item);
    if (!entry) throw new Error(`The menu has no ${item}; it offers ${menu.items.map((i) => i.name).join(", ")}`);
    return this.send(Messages.creationMenuPick(entry.index, amount));
  }

  /** "Click here to continue" on the open dialogue. */
  sendContinueDialog() {
    return this.send(Messages.continueDialogue(this.player()));
  }

  /** Pick option `index` (0-based) of the open options dialogue; 0 continues a plain dialogue. */
  sendClickDialog(index = 0) {
    const dialog = this.getDialog();
    if (dialog?.kind === "options") return this.send(Messages.chooseDialogueOption(this.core, this.player(), index));
    return this.sendContinueDialog();
  }

  /** Pick the open dialogue's option whose text matches (exact first, then partial). */
  clickDialogByText(pattern) {
    const dialog = this.getDialog();
    if (dialog?.kind !== "options") throw new Error(dialog ? "This dialogue has no options" : "No dialogue is open");
    const regex = toRegex(pattern);
    const index = dialog.options.findIndex((option) => regex.test(option));
    if (index < 0) throw new Error(`No option matching ${pattern}; options: ${dialog.options.join(" | ")}`);
    return this.send(Messages.chooseDialogueOption(this.core, this.player(), index));
  }

  /** Click a component (packed group << 16 | child) with an option number. */
  sendClickComponent(widgetId, buttonNum = 1) {
    return this.send(Messages.clickComponent(widgetId, buttonNum));
  }

  /** Click a component's option on one of its slots (a bank or reward-chest item). */
  sendClickComponentWithOption(widgetId, buttonNum, slot = -1, itemId = -1) {
    return this.send(Messages.clickComponent(widgetId, buttonNum, { slot, itemId }));
  }

  /** Click a component by the option label its menu shows ("Withdraw-10", "Confirm"). */
  sendClickInterfaceOption(widgetId, option, slot, itemId) {
    return this.send(Messages.clickComponent(widgetId, 1, { option, ...(slot === undefined ? {} : { slot, itemId }) }));
  }

  /** rs-sdk's alias of sendClickInterfaceOption. */
  clickInterfaceOption(widgetId, option, slot, itemId) {
    return this.sendClickInterfaceOption(widgetId, option, slot, itemId);
  }

  /** Close the open interface or dialogue (Escape). */
  sendCloseModal() {
    return this.send(Messages.closeModal());
  }

  /** Close the shop. */
  sendCloseShop() {
    return this.sendCloseModal();
  }

  /** Answer the open enter-amount prompt. */
  sendCountDialog(amount) {
    return this.send(Messages.enterAmount(amount));
  }

  /** Answer the open text prompt (a name, a search). */
  sendTextDialog(value) {
    return this.send(Messages.enterText(value));
  }

  /** One Buy click on shop stock `slot`: 1, 5, 10 or 50. */
  sendShopBuy(slot, amount = 1) {
    const entry = this.getShop()?.items.find((item) => item.slot === slot);
    if (!entry) throw new Error(this.getShop() ? `The shop has no stock slot ${slot}` : "No shop is open");
    return this.send(Messages.shopBuy(this.core, slot, entry.id, amount));
  }

  /** One Sell click on inventory `slot`: 1, 5, 10 or 50. */
  sendShopSell(slot, amount = 1) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.shopSell(this.core, slot, item.getId(), amount));
  }

  /** Withdraw from a bank slot (amount: 1, 5, 10, a number, or all). */
  sendBankWithdraw(bankSlot, amount = 1) {
    const entry = this.getBankItem(bankSlot);
    if (!entry) throw new Error(this.isBankOpen() ? `The bank has nothing in slot ${bankSlot}` : "The bank is not open");
    const label = amount === "all" || amount === -1 ? "All" : [1, 5, 10].includes(amount) ? amount : "X";
    // One message: the click. Withdraw-X then opens the amount prompt; typing the answer is the next write (an action sends it).
    return this.send(Messages.bankWithdraw(this.core, bankSlot, entry.displayId, label));
  }

  /** Deposit an inventory slot into the bank. */
  sendBankDeposit(slot, amount = 1) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = Messages.inventoryItem(this.player(), slot);
    const label = amount === "all" || amount === -1 ? "All" : [1, 5, 10].includes(amount) ? amount : "X";
    return this.send(Messages.bankDeposit(this.core, slot, item.getId(), label)); // Deposit-X: the typed amount is the next write (an action)
  }

  /** Wear or Wield an inventory slot from the open bank's side panel (its worn view): the bank stays open. */
  sendBankWear(slot) {
    if (!this.isBankOpen()) throw new Error("The bank is not open");
    const item = this.getInventory().find((entry) => entry.slot === slot);
    if (!item) throw new Error(`The inventory has nothing in slot ${slot}`);
    const option = (this.core.CacheDefinitions.getItem(item.id)?.inventoryActions ?? []).find((o) => /^(wield|wear|equip)$/i.test(o ?? ""));
    if (!option) throw new Error(`${item.name} cannot be worn`);
    return this.send(Messages.bankWear(this.core, slot, item.id, option));
  }

  /** Click Deposit inventory in the bank. */
  sendBankDepositInventory() {
    return this.send(Messages.bankDepositInventory(this.core));
  }

  /** Click Trade with on a player by index. */
  sendTradeRequest(index) {
    return this.sendInteractPlayer(index, "Trade with");
  }

  /** Offer the item in inventory `slot` on the open trade screen. */
  sendOfferItem(slot, quantity = 1) {
    const item = Messages.inventoryItem(this.player(), slot);
    return this.send(Messages.tradeAction("offer", slot, quantity, item.getId()));
  }

  /** Take back the item in offer `slot`. */
  sendRetractItem(slot, quantity = 1) {
    return this.send(Messages.tradeAction("remove", slot, quantity));
  }

  /** Whether the client shows the trade confirmation screen (interface 334) rather than the offer screen (335): what it was sent to mount. */
  /** The client's widget state as it was sent (the mirror). */
  #widgets() {
    return track(this.player(), this.core.World).widgets;
  }

  #tradeConfirmShown() {
    return track(this.player(), this.core.World).widgets.trade?.stage === "confirm" || track(this.player(), this.core.World).widgets.mounts.has(TRADE_CONFIRM_GROUP);
  }

  /** Accept the trade screen that is open (the first screen or the confirmation). */
  sendAcceptTrade() {
    const confirm = this.#tradeConfirmShown();
    return this.send(Messages.tradeAction(confirm ? "confirm_accept" : "accept"));
  }

  /** Click Decline on the trade screen. */
  sendDeclineTrade() {
    const confirm = this.#tradeConfirmShown();
    return this.send(Messages.tradeAction(confirm ? "confirm_decline" : "decline"));
  }

  /** Combat style by its slot on the combat tab (0-3). */
  sendSetCombatStyle(slot) {
    return this.send(Messages.combatStyle(slot));
  }

  /** Click the special attack bar (`offhand` for the offhand weapon's bar). */
  sendSpecialAttack(offhand = false) {
    return this.send(Messages.specialAttack(offhand));
  }

  /** Click a prayer by name ("Protect from Melee", "Piety") or id; it toggles. */
  sendTogglePrayer(prayer) {
    return this.send(Messages.togglePrayer(this.core, this.player(), prayer));
  }

  /** Turn autocast off through the combat tab's autocast selector (one click). */
  sendAutocastOff() {
    return this.send(Messages.autocastOff());
  }

  /** Switch running on or off. */
  sendSetRun(on) {
    return this.send(Messages.setRun(on));
  }

  /** Switch auto retaliate on or off. */
  sendSetAutoRetaliate(on) {
    return this.send(Messages.setAutoRetaliate(on));
  }

  /** Cast a spell (by name) on an NPC by index. */
  sendSpellOnNpc(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "npc", index }));
  }

  /** Cast a spell (by name) on a player by index. */
  sendSpellOnPlayer(index, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "player", index }));
  }

  /** Cast a spell (by name) on an inventory slot (alchemy, enchanting). */
  sendSpellOnItem(slot, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "inventory", slot }));
  }

  /** Cast a spell (by name) on a map object. */
  sendSpellOnLoc(x, y, id, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "loc", id, x, y }));
  }

  /** Cast a spell (by name) on a ground item (Telekinetic Grab). */
  sendSpellOnGroundItem(x, y, itemId, spell) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, { kind: "ground", id: itemId, x, y }));
  }

  /** Cast with no target (teleports, self-casts) or on `{ kind, ... }` as castSpell takes it. */
  sendSpellOnTarget(spell, target) {
    return this.send(Messages.castSpell(this.core, this.player(), spell, target));
  }

  /** Switching side tabs happens in the client alone; nothing reaches the server. Kept for rs-sdk parity. */
  sendSetTab(tab) {
    return { success: true, sent: null, message: `Side tab ${tab} is client-side only; nothing to send` };
  }

  /** Type a search into the Grand Exchange's item search prompt. */
  sendGESearch(query) {
    return this.sendTextDialog(query);
  }

  /** Submit a character design (gender 0/1, 7 kit ids, 5 colours). */
  sendAcceptCharacterDesign({ gender, kits, colors }) {
    return this.send({ type: "appearance", gender, kits, colors });
  }

  /** Randomize the character design screen's choices. */
  sendRandomizeCharacterDesign() {
    const random = (max) => Math.floor(Math.random() * max);
    const gender = random(2);
    const kits = gender === 0 ? [random(9), 10 + random(8), 18 + random(8), 26 + random(6), 33 + random(2), 36 + random(5), 42 + random(2)]
      : [45 + random(10), -1, 56 + random(5), 61 + random(5), 67 + random(2), 70 + random(8), 79 + random(2)];
    return this.sendAcceptCharacterDesign({ gender, kits, colors: [random(12), random(16), random(16), random(6), random(8)] });
  }

  /** Click an option on a world entity (a ship) by index. */
  sendWorldEntityOption(index, clickType = 1) {
    return this.send(Messages.worldEntityOption(index, clickType));
  }

  /** Steer a boat at the helm: one of the 16 compass headings (0-15). */
  sendSetHeading(heading) {
    return this.send(Messages.setHeading(heading));
  }

  /** Perform an emote by its index in the emote tab. */
  sendEmote(index, loop = false) {
    return this.send(Messages.emote(index, loop));
  }


  /** A held movement key (direction dx, dy for `duration` ms, `active` while a key is down). Not a walk: the server hands it to whatever mode listens for it (a boat's helm), and ignores it elsewhere. */
  sendMovementInput(seq, dx, dy, rotation = 0, duration = 600, active = true, running = false) {
    return this.send(Messages.movementInput(seq, dx, dy, rotation, duration, active, running));
  }

  /** Drag an inventory item onto another slot (they swap places). */
  sendMoveInventoryItem(from, to, widgetId) {
    return this.send(Messages.inventoryMove(from, to, widgetId));
  }

  /** Drag a bank item to another slot, swapping or inserting (and into a tab). */
  sendMoveBankItem(from, to, mode = "swap", tab) {
    return this.send(Messages.bankMove(from, to, mode, tab));
  }

  /** Click Deposit worn items in the bank. */
  sendBankDepositEquipment() {
    return this.send(Messages.bankDepositEquipment());
  }

  /** Set the chat filters: public, private and trade chat modes (0 on, 1 friends, 2 off, 3 hide...). */
  sendChatFilter(publicMode, privateMode, tradeMode) {
    return this.send(Messages.chatFilter(publicMode, privateMode, tradeMode));
  }

  /** Say something in the clan chat channel the player is in. */
  sendClanChat(text, clanType = 0) {
    return this.send(Messages.clanChat(text, clanType));
  }

  /** Kick, ban or mute a member of the clan channel (the player needs the rank). */
  sendClanChannelAction(action, name, value = 0) {
    return this.send(Messages.clanChannelAction(action, name, value));
  }

  /** A friends chat or friends list click: `{ action: "join" | "leave" | "kick" | "add_friend" | "remove_friend" | "set_friend_rank" | "add_ignore" | "remove_ignore", name?, rank? }`. */
  sendFriendsChatAction(action) {
    return this.send(Messages.friendsChatAction(action));
  }

  /** Report a player for breaking a rule (optionally muting them for the reporter). */
  sendReportAbuse(name, ruleId, mute = false) {
    return this.send(Messages.reportAbuse(name, ruleId, mute));
  }

  /** Open or close an interface group by id (a client plugin or hotkey opening a tab or modal). */
  sendWidgetOpenClose(action, groupId, modal) {
    return this.send(Messages.widgetOpenClose(action, groupId, modal));
  }

  /** Drag an item from one widget slot to another (a bank tab, an inventory slot, an equipment slot). */
  sendWidgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId = -1) {
    return this.send(Messages.widgetDrag(sourceWidgetId, sourceSlot, sourceItemId, targetWidgetId, targetSlot, targetItemId));
  }

  /** Click Examine on an NPC by its type id. */
  sendExamineNpc(id) {
    return this.send(Messages.examineNpc(id));
  }

  /** Click Examine on a map object by its id. */
  sendExamineObject(id) {
    return this.send(Messages.examineObject(id));
  }

  /** Cancel what the player is doing: stop walking, following, fighting and facing (a click on its own tile). */
  sendInteractionStop() {
    return this.send(Messages.interactionStop());
  }

  /** Turn the character: to a camera rotation (0-2047) or towards a tile. */
  sendFace(target = {}) {
    return this.send(Messages.face(target));
  }

  /** A raw interface trigger: a click on a child (and item) of a widget with the given option number (1-10). */
  sendLocalTrigger(widgetId, childIndex, itemId = -1, opcodeParam = 1, argsData) {
    return this.send(Messages.localTrigger(widgetId, childIndex, itemId, opcodeParam, argsData));
  }

  /** Public chat. Long text is split into lines the chatbox takes (80 characters). */
  say(text) {
    const chunks = chunk(String(text), 80);
    // A line that is not a command never turns into one when it is split: the server reads each chat line on its own, tags
    // stripped, and runs one that starts with "::" with the account's rights. Nothing of such a line is sent.
    if (!Messages.typesCommand(text) && chunks.some((part) => Messages.typesCommand(part))) {
      throw new Error("say: split into chat lines, this text would send one the server runs as a command ('::'); nothing was sent");
    }
    for (const part of chunks) this.send(Messages.say(part));
    return { success: true, chunks: chunks.length };
  }

  /** Say something in public chat. */
  sendSay(text) {
    return this.say(text);
  }

  /** A private message to any online player. */
  dm(name, text) {
    const chunks = chunk(String(text), 80);
    for (const part of chunks) this.send(Messages.privateMessage(name, part));
    return { success: true, chunks: chunks.length };
  }

  /** Send a private message to a player. */
  sendPrivateMessage(name, text) {
    return this.dm(name, text);
  }

  /** Click the logout button (refused in combat, as for a player). */
  logout() {
    return this.send({ type: "logout" });
  }

  // ---------------------------------------------------------------------------------------
  // Waits (game ticks)
  // ---------------------------------------------------------------------------------------

  /** Wait `ticks` game ticks. */
  async waitForTicks(ticks = 1) {
    const target = this.tick() + Math.max(0, Math.min(ticks, MAX_WAIT_TICKS));
    while (this.tick() < target) await this.#pause();
    await this.checkpoint();
  }

  /**
   * Wait until `predicate(sdk)` is truthy, checked once per tick; returns its value. Throws
   * after `timeoutTicks`.
   */
  async waitForCondition(predicate, timeoutTicks = DEFAULT_WAIT_TICKS) {
    const deadline = this.tick() + Math.min(timeoutTicks, MAX_WAIT_TICKS);
    for (;;) {
      await this.checkpoint();
      const value = await predicate(this);
      if (value) return value;
      if (this.tick() >= deadline) throw new Error(`Condition not met within ${timeoutTicks} ticks`);
      await this.waitForTicks(1);
    }
  }

  /** Wait for the next tick on which anything in this player's view changed. */
  async waitForStateChange(timeoutTicks = DEFAULT_WAIT_TICKS) {
    const fingerprint = () => JSON.stringify([this.getPlayer(), this.getInventory(), this.getDialog(), track(this.player(), this.core.World).eventSerial]);
    const before = fingerprint();
    return this.waitForCondition(() => fingerprint() !== before, timeoutTicks);
  }

  /** Wait for a chat message: `{ from, matching, types, timeoutTicks }`. */
  async waitForChat({ from, matching, types, timeoutTicks = DEFAULT_WAIT_TICKS } = {}) {
    const after = track(this.player(), this.core.World).chatSerial;
    const regex = matching ? toRegex(matching) : null;
    return this.waitForCondition(() => this.getChat({ from, types, limit: Infinity })
      .find((entry) => entry.serial > after && (!regex || regex.test(entry.text))), timeoutTicks);
  }

  /**
   * Wait until the player settles: `arrived` (on `target`), `dialogue`/`interface` (input
   * needed), `idle` (no activity on the same tile for 2 ticks; `stuck` when a target was given)
   * or `timeout`. Returns `{ result, ticks, player }`.
   */
  async waitForSettle(maxTicks = DEFAULT_WAIT_TICKS, target = null) {
    const at = () => {
      return this.#here();
    };
    let last = at();
    let idle = 0;
    // "I can't reach that!" in the chatbox ends the wait: the click will not happen, though the server's walk-to-interact
    // keeps the player busy for up to 30 ticks after it (a player reads it and clicks something else).
    const since = track(this.player(), this.core.World).chatSerial;
    for (let ticks = 1; ticks <= maxTicks; ticks++) {
      await this.waitForTicks(1);
      if (cannotReach(this.getChat({ types: ["game"], limit: 10 }), since)) return { result: "cant_reach", ticks, player: this.getPlayer() };
      const p = this.player();
      const here = at();
      // No tile of its own yet: the client's stream restarted (a viewer began watching) and its first player update is
      // still to come, as after a login. Not idle and not arrived: wait for it.
      if (!here) continue;
      if (target && here.x === target.x && here.y === target.y) return { result: "arrived", ticks, player: this.getPlayer() };
      const open = this.#waitingOn(p);
      if (open) return { result: open, ticks, player: this.getPlayer() };
      const moved = !last || here.x !== last.x || here.y !== last.y || here.z !== last.z;
      idle = moved || this.#activity(p).length ? 0 : idle + 1;
      last = here;
      if (idle >= STILL_TICKS) return { result: target ? "stuck" : "idle", ticks, player: this.getPlayer() };
    }
    return { result: "timeout", ticks: maxTicks, player: this.getPlayer() };
  }

  /** Wait until someone asks this player to trade; returns the request. */
  async waitForTradeRequest(timeoutTicks = DEFAULT_WAIT_TICKS) {
    return this.waitForChat({ types: ["request"], matching: /trade/i, timeoutTicks });
  }

  /**
   * Throws when this SDK's execution was stopped; holds while it is paused. Past CHECKPOINTS_PER_TICK in one tick it waits for
   * the next: a loop whose every step is already done (attack, while fighting) never lets a tick pass, and stops the whole server.
   */
  async checkpoint() {
    const execution = this.execution;
    if (!execution) return;
    if (execution.signal?.aborted) throw execution.signal.reason ?? new ExecutionStopped("cancelled", "Stopped");
    while (execution.gate) {
      await execution.gate;
      if (execution.signal?.aborted) throw execution.signal.reason ?? new ExecutionStopped("cancelled", "Stopped");
    }
    const now = this.tick();
    if (this.#checkpointTick !== now) { this.#checkpointTick = now; this.#checkpoints = 0; }
    if (++this.#checkpoints > CHECKPOINTS_PER_TICK) await this.waitForTicks(1);
  }

  // ---------------------------------------------------------------------------------------
  // For the agent MCP's per-call reporting
  // ---------------------------------------------------------------------------------------

  /** Game messages since the last call, each once (the MCP's per-call view). */
  takeMessages() {
    return takeMessages(this.player(), this.core.World);
  }

  /** Client updates since the last call (the MCP's per-call view). */
  takeClient() {
    return takeClient(this.player(), this.core.World);
  }

  // ---------------------------------------------------------------------------------------

  #sentItems(slots) {
    return slots
      .map((item, slot) => item && item.id >= 0 && item.amount > 0
        ? { slot, id: item.id, name: Messages.itemName(this.core, item.id), count: item.amount, amount: item.amount }
        : null)
      .filter(Boolean);
  }

  #items(container) {
    return container.getItems()
      .map((item, slot) => item && item.getId() >= 0 && item.getAmount() > 0
        ? { slot, id: item.getId(), name: Messages.itemName(this.core, item.getId()), count: item.getAmount(), amount: item.getAmount() }
        : null)
      .filter(Boolean);
  }

  #withDistance(p, list) {
    const here = require("./ClientScene.PlayerSdk").clientScene(this.core, p).self; // where the client is
    return list.map((entry) => ({
      ...entry, distance: Math.max(Math.abs(entry.x - here.x), Math.abs(entry.y - here.y)),
    })).sort((a, b) => a.distance - b.distance);
  }

  /** The tile the client stands on: its own entry in the client scene. */
  #here() {
    return require("./ClientScene.PlayerSdk").ownTile(this.player());
  }

  #area(p) {
    // The area is the map's (static area definitions at the tile the client stands on); the client knows it is in an instance from its region.
    const me = require("./ClientScene.PlayerSdk").clientScene(this.core, p).self;
    const current = this.core.AreaManager.get(new this.core.Location(me.x, me.y, me.z));
    return current ? { name: current.getName(), plugin: current.pluginName ?? null, private: false } : null;
  }

  // What the player is in the middle of; empty means idle.
  #activity(p) {
    const busy = [];
    const { World } = this.core;
    const view = track(p, World);
    const scene = require("./ClientScene.PlayerSdk").clientScene(this.core, p);
    const steps = scene.steps ?? [];
    const last = steps[steps.length - 1], before = steps[steps.length - 2];
    // What a client sees: its own steps, a forced move, a fight (a bar or someone faced), an animation playing.
    if ((last && before && (last.x !== before.x || last.y !== before.y))) busy.push("moving");
    if (scene.self.forced) busy.push("force moving");
    if (scene.self.bar || scene.self.faces) busy.push("combat");
    if (World.getProcessCycle() - view.animatedAt <= ANIMATION_TICKS) busy.push("animating");
    return busy;
  }

  // An open dialogue or interface needs input before anything else happens: what the client has mounted.
  #waitingOn(p) {
    const mounts = [...track(p, this.core.World).widgets.mounts.values()];
    if (mounts.some((mount) => mount.targetUid === CHATBOX_MODAL_UID)) return "dialogue";
    return mounts.some((mount) => mount.targetUid === MAIN_MODAL_UID) || track(p, this.core.World).prompt ? "interface" : null;
  }

  // Closed doors and gates on a tile (in one of its walls or across it), as route waypoints list them.
  #doorsAt(p, x, y, z) {
    const { MapObjects, ObjectDefinition, RegionManager } = this.core;
    RegionManager.getClipping(x, y, z, null); // loads the region's map objects
    const found = [];
    for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []) {
      const at = object.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) continue;
      const definition = ObjectDefinition.forPlayer(object.getId(), require("./Doors.PlayerSdk").clientVars(p, this.core.World, this.core.CacheDefinitions));
      const name = definition?.getName?.() ?? "";
      const option = require("./Doors.PlayerSdk").passName(definition?.getInteractions?.());
      if (/door|gate/i.test(name) && option) found.push({ id: object.getId(), name, option, x, y, z });
    }
    return found;
  }

  // One poll interval: a twelfth of a tick, so a wait wakes within the tick it ends on. A test
  // that steps the world itself (tests/helpers/scenario.cjs) sets PlayerSDK.nextTick instead, so
  // every wait wakes once per stepped tick.
  #pause() {
    if (PlayerSDK.nextTick) return PlayerSDK.nextTick();
    const pollMs = Math.max(1, Math.floor(this.core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE / 12));
    return new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

// Skilling plugins replay their animation every 4-5 ticks, so one this recent means still at it.
const ANIMATION_TICKS = 5;
// Checkpoints one run may pass in a tick: well above what a turn of clicks needs, low enough that a stuck loop costs no tick.
const CHECKPOINTS_PER_TICK = 30;
// Ticks without movement or activity before a player counts as idle.
const STILL_TICKS = 2;
// Clan type 1 is the Group Ironman group (affined); the ironman varbit's values, as the account tab and gim_sidepanel read them.
const GIM_CLAN_TYPE = 1;
const ACCOUNT_MODES = Object.freeze(["none", "ironman", "ultimate", "hardcore", "group", "group-hardcore", "group-unranked"]);
// The game's answer to a click the player cannot walk to (MovementQueue, Combat): a chat line the client shows.
const CANT_REACH = /^I can't reach that!?$/;
const cannotReach = (chat, since) => chat.some((entry) => entry.serial > since && CANT_REACH.test(entry.text ?? ""));
const SESSION_MESSAGES = new Set([
  "login", "login_forget", "handshake", "hello", "ping", "raw",
  "character_select", "character_create", "character_delete",
]);

/** The first value in a message no packet field could carry (`"amount = 1.5"`), or null. Fields are at most 32 bits. */
function wireless(value, at = "") {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff ? null : `${at || "a number"} = ${value}`;
  }
  if (typeof value === "bigint") return `${at || "a number"} = ${value}`;
  if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      const found = wireless(inner, at ? `${at}.${key}` : key);
      if (found) return found;
    }
  }
  return null;
}

let prayerNameCache = null;
/** Every prayer id PrayerHandler names, as "Protect from Melee"-style names. */
function prayerNames(core) {
  if (prayerNameCache) return prayerNameCache;
  const names = [];
  for (const [key, value] of Object.entries(core.PrayerHandler)) {
    if (!/^[A-Z][A-Z_]+$/.test(key) || !Number.isInteger(value) || value < 0 || value > 63) continue;
    if (/VARBIT|FIRST|COUNT|ATTRIBUTE/.test(key)) continue;
    const name = key.toLowerCase().split("_").map((word, index) => (index > 0 && ["from", "of"].includes(word) ? word : word[0].toUpperCase() + word.slice(1))).join(" ");
    names.push({ id: value, key, name });
  }
  prayerNameCache = names;
  return names;
}

function chunk(text, size) {
  const out = [];
  let rest = text.trim();
  while (rest.length > size) {
    let cut = rest.lastIndexOf(" ", size);
    if (cut <= 0) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// The dialogue the client shows in its chatbox, read from what it was sent: the mounted chatbox group, its widget texts, the NPC or
// player head, the item on the box, and the option list (client script 58: title, "a|b|c").
const OPTIONS_GROUP = 219, PLAYER_GROUP = 217, STATEMENT_GROUP = 229, ITEM_GROUP = 193, DOUBLE_ITEM_GROUP = 11, OPTIONS_SCRIPT = 58;
function readDialogue(core, p) {
  const view = track(p, core.World);
  const { widgets } = view;
  let group = 0;
  for (const [groupId, mount] of widgets.mounts) if (mount.targetUid === CHATBOX_MODAL_UID) group = groupId;
  if (!group) return null;
  const uid = (child) => (group << 16) | child;
  const text = (child) => widgets.text.get(uid(child)) ?? "";
  const itemName = (child) => {
    const item = view.widgetItems.get(uid(child))?.[0];
    return item ? core.ItemDefinition.forId(item.id)?.getName?.() ?? `item ${item.id}` : "";
  };
  if (group === OPTIONS_GROUP) {
    const script = [...widgets.scripts].reverse().find((entry) => entry.scriptId === OPTIONS_SCRIPT);
    const [title, options] = script?.args ?? [];
    return { kind: "options", title: title && title !== "Select an Option" ? title : undefined, options: String(options ?? "").split("|").filter(Boolean) };
  }
  if (widgets.npcHead.has(uid(2))) {
    const speaker = core.NpcDefinition.forId(widgets.npcHead.get(uid(2)))?.getName()?.replace(/_/g, " ");
    return { kind: "npc", speaker, text: text(6) };
  }
  if (group === PLAYER_GROUP) return { kind: "player", speaker: text(4), text: text(6) };
  if (group === STATEMENT_GROUP) return { kind: "statement", text: text(3) };
  if (group === ITEM_GROUP) return { kind: "item", item: itemName(1), text: text(2) };
  if (group === DOUBLE_ITEM_GROUP) return { kind: "item", item: `${itemName(1)} and ${itemName(3)}`, text: text(2) };
  return { kind: "other" };
}

/**
 * The map tile an instance tile copies (an instance is chunks of the map placed elsewhere): the tile itself outside
 * an instance, null on a rotated chunk.
 */
function templateTile(scene, x, y, z) {
  const region = scene.region;
  if (!region?.instance) return { x, y, z };
  const chunk = unpackChunk(region.instance[z]?.[(x >> 3) - (region.regionX - 6)]?.[(y >> 3) - (region.regionY - 6)]);
  if (!chunk || chunk.rotation !== 0) return null;
  return { x: chunk.chunkX * 8 + (x & 7), y: chunk.chunkY * 8 + (y & 7), z: chunk.plane };
}

/** A palette entry of a region rebuild (TemplatedInstanceArea.packTemplateChunk), or null for an empty zone. */
function unpackChunk(packed) {
  if (packed === undefined || packed < 0) return null;
  return { plane: (packed >> 24) & 3, chunkX: (packed >> 14) & 0x3ff, chunkY: (packed >> 3) & 0x7ff, rotation: (packed >> 1) & 3 };
}

// The sailing panel's varbits a client reads about its own boat (sailing's SailingContent VARBIT): the sails, and its role aboard.
const SAILING_MOVE_MODE_VARBIT = 19175;
const SAILING_MOORED = 4;
const SAILING_ROLE_VARBIT = 19233;
const SAILING_ROLE_CAPTAIN = 10;

/** What sdk.client.read and sdk.client.queries delegate to: always the client's own view ("self"), for a script and for the agent MCP alike. */
function queriesOf(sdk) {
  if (!sdk.queryEngine) {
    const { ClientQueries } = require("./Queries.PlayerSdk");
    sdk.queryEngine = new ClientQueries(sdk.core, sdk.username, sdk.owner, { actor: "self" });
  }
  return sdk.queryEngine;
}

/** The server-side engine behind sdk.admin (the agent MCP only): reads and changes any player. */
function adminOf(sdk) {
  if (!sdk.adminEngine) {
    const { ClientQueries } = require("./Queries.PlayerSdk");
    sdk.adminEngine = new ClientQueries(sdk.core, sdk.username, sdk.owner, { actor: "any" });
  }
  return sdk.adminEngine;
}

// The client-visible reads (Reads.PlayerSdk.CLIENT_READS) are methods of sdk itself.
installClientReads(PlayerSDK.prototype, queriesOf);
require("./Groups.PlayerSdk").installGroups(PlayerSDK.prototype);

module.exports = {
  queriesOf, PlayerSDK, templateTile, ExecutionStopped, toRegex, isRegExp, pickByName, readDialogue, prayerNames, describe, cannotReach,
  DEFAULT_RADIUS, MAX_SCAN_RADIUS, DEFAULT_WAIT_TICKS,
};
