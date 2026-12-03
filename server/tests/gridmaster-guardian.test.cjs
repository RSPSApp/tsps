// The Guardian horn as a Grid Master perk (the rest of the relic: league-relics-guardian.test.cjs).
// Run after `yarn build`: node --test tests/gridmaster-guardian.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const DATA = require("../plugins/modes/data/league-guardian.json");

let core;
let Guardian;
let Minion;
let itemActions;
let tasks = [];
let multi = false;
let shots = [];
let blocked = () => false;
const prompts = [];
const spawned = [];
const removed = [];
const refusals = { thrall: null };

/** A target's defence rolls by style: the stance picked is the lowest. */
let defence = { melee: 100, ranged: 100, magic: 10 };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const real = PluginManager.getCoreApi();
  const fakes = {
    TaskManager: { submit: (task) => tasks.push(task) },
    CombatFactory: { canAttackPermission: () => real.CanAttackResponse.CAN_ATTACK, canAttackSecondaryTarget: (player, primary, npc) => !npc.protected },
    AccuracyFormulasDpsCalc: { defenseMeleeRoll: () => defence.melee, defenseRangedRoll: () => defence.ranged, defenseMagicRoll: () => defence.magic },
    CombatRange: { overlapsEntities: () => false, rangedDestination: () => null },
    Sounds: { playAreaSound() {} },
    RegionManager: { blocked: (tile) => blocked(tile) },
    DialogueChainBuilder: class { add(entry) { this.entry = entry; return this; } },
    StatementDialogue: class { constructor(index, text) { this.text = text; } },
    Projectile: { createProjectile: (...args) => { const shot = { args, withAngle: () => shot, withProgress: () => shot, sendProjectile: () => shots.push(args) }; return shot; } },
  };
  // A fake may stand in only for something plugins really get: one made up here once hid a crash.
  for (const name of Object.keys(fakes)) assert.ok(real[name], `core.${name} is not part of the plugin API`);
  core = { ...real, ...fakes };
  const api = {
    core,
    getAreaManager: () => ({ inMulti: () => multi }),
    persistAttribute() {},
    onItemAction: (name, actions) => { if (name === DATA.horn) itemActions = actions; },
    onItemOnItem() {}, onCustomEvent() {}, onPlayerLogout() {}, onPlayerLogin() {}, onPlayerDealtDamage() {},
    emitCustomEvent: (name, payload) => {
      if (name === "gridmaster:relics") payload.keys = payload.player.perks;
      if (name === "magic:can-resurrect-thrall") payload.refusal = refusals.thrall;
      if (name === "league:can-summon-guardian") require("../plugins/bosses/vorkath/Area.Vorkath").refuseGuardian(payload);
    },
    sendMultiChatboxPrompt: (player, title, ...flat) => prompts.push({ title, flat }),
    spawnNpc: (options) => { const npc = fakeNpc(options.id, options.x, options.y); spawned.push(npc); return npc; },
    removeNpc: (npc) => { removed.push(npc); npc.registered = false; },
  };
  const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  Common.init(api);
  Minion = require("../plugins/modes/leaguerelics/Minion.LeagueRelics");
  Minion(api);
  Guardian = require("../plugins/modes/leaguerelics/Guardian.LeagueRelics");
  Guardian(api);
});

beforeEach(() => {
  tasks = [];
  shots = [];
  prompts.length = spawned.length = removed.length = 0;
  multi = false;
  blocked = () => false;
  refusals.thrall = null;
  defence = { melee: 100, ranged: 100, magic: 10 };
  Guardian.guardians.clear();
});

function fakeNpc(id, x = 3000, y = 3000) {
  const hits = [];
  const npc = {
    id, hits, animations: [], graphics: [], registered: true, location: new Location(x, y, 0),
    isNpc: () => true, isPlayer: () => false, isRegistered: () => npc.registered, isUntargetable: () => false,
    getHitpoints: () => 100, getLocation: () => npc.location, getDefinition: () => ({ getName: () => "Goblin" }),
    setNpcTransformationId: (next) => { npc.id = next; },
    setPet() {}, setUntargetable() {}, setFollowing() {}, getFollowing: () => null, getAttribute: () => null, setAttribute() {},
    getInteractingMobile: () => null, setMobileInteraction() {}, calculateDistance: () => 1,
    getMovementQueue: () => ({ reset() {}, setPursuitCheckpoint() {} }),
    performAnimation: (animation) => npc.animations.push(animation.getId()),
    performGraphic: (graphic) => npc.graphics.push(graphic.getId()),
    getCombat: () => ({
      getHitQueue: () => ({ addPendingDamage: (added) => hits.push(...added) }),
      addDamage() {}, getLastAttack: () => ({ reset() {} }),
    }),
  };
  return npc;
}

function fakePlayer(perks = ["guardian"]) {
  // Raging Echoes' tier 8, its second choice, when the character has the relic.
  const attributes = new Map([[Guardian.AREA_ATTRIBUTE, 1], [Guardian.AUTO_ATTRIBUTE, 1], ["league:relics", {}]]);
  const player = {
    perks, messages: [], target: null, nearby: [], horn: true, location: new Location(2999, 3000, 0),
    isPlayer: () => true, isRegistered: () => true, getLocation: () => player.location,
    animations: [], graphics: [], varbits: [], boxes: [],
    performAnimation: (animation) => player.animations.push(animation.getId()),
    performGraphic: (graphic) => player.graphics.push(graphic.getId()),
    getPacketSender: () => ({ sendVarbit: (id, value) => player.varbits.push([id, value]) }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.boxes.push(chain.entry.text) }),
    getPrivateArea: () => null,
    outterTiles: () => [new Location(player.location.getX() - 1, player.location.getY(), 0), new Location(player.location.getX() + 1, player.location.getY(), 0)],
    sendMessage: (message) => player.messages.push(message),
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getCombat: () => ({ getTarget: () => player.target, getAttacker: () => null }),
    getLocalNpcs: () => player.nearby,
    getInventory: () => ({ contains: (id) => player.horn && id === DATA.hornId }),
    getEquipment: () => ({ contains: () => false }),
  };
  return player;
}

const npcId = (style) => core.CacheDefinitions.getNpcId(DATA.styles[style].npc);
const seq = (name) => core.CacheDefinitions.getSeqId(name);
/** Runs every queued task (the guardian's next tick queues itself again). */
const gameTick = () => { const due = tasks; tasks = []; for (const task of due) task.execute(); };
/** One guardian tick without waiting on the task queue. */
const step = (player, times = 1) => { for (let i = 0; i < times; i++) Guardian.tick(player, Guardian.guardians.get(player)); };

test("a Grid Master character with the perk summons it with Grid Master's recorded line; one without it cannot", () => {
  assert.equal(itemActions.Summon({ player: fakePlayer([]) }), false);
  const player = fakePlayer();
  itemActions.Summon({ player });
  assert.equal(spawned.length, 1);
  assert.deepEqual(player.messages, [DATA.gridSummoned]);
});
