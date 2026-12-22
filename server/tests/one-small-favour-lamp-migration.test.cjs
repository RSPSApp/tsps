// Run after `yarn build`: node --test tests/one-small-favour-lamp-migration.test.cjs
//
// One Small Favour's save migration and the quest's two lamps (review of #7636). The old plugin finished the quest at
// 285 and gave both lamps there; a rubbed lamp was used up. Version 2 of the migration marked every 285 save's lamps
// as both used, so an unrubbed lamp paid nothing. Every save here is a real save shape: the attributes, inventory and
// banks go through PlayerSave and the JSON codec onto a fresh Player, the login is the real login event, and a lamp is
// rubbed by the inventory packet and the XP interface's continue.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const XpReward = require("../plugins/interface/XpReward.plugin");

const HOME = [3222, 3218];
const STAGE = "quest.one_small_favour.stage";
const MULTI = "one-small-favour:multi";
const VERSION = "one-small-favour:save-version";
const LAMPS_USED_SHIFT = 29;
const LAMP = 4447;
const LAMP_XP = 10000;
/** What version 2 of the migration wrote for a finished save: every light, the vane, the camera and both lamps used. */
const V2_FINISHED_MULTI = (0xff << 1) | (0xff << 9) | (1 << 18) | (1 << 20) | (1 << 21) | (1 << 22) | (1 << 25) | (1 << 26)
  | (2 << LAMPS_USED_SHIFT);

let core;
let codec;
let next = 4900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("osflamp" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory() };
}

/**
 * A save as the server stored it: the attributes as written (a key left out is a save made before it existed), the
 * lamps carried and banked. Saved through the real PlayerSave and JSON codec, loaded onto a fresh Player, logged in.
 */
function login(t, { attributes, carried = 0, banked = 0 }) {
  const f = actor(t);
  for (const [key, value] of Object.entries(attributes)) f.p.setAttribute(key, value);
  if (carried) f.inv.adds(LAMP, carried);
  if (banked) f.p.getBank(0).adds(LAMP, banked);
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  for (const [key, value] of Object.entries(attributes)) {
    assert.deepEqual(raw.attributes[key], value, `${key} is in the save as written`);
  }
  for (const key of [VERSION, MULTI]) {
    if (!(key in attributes)) assert.equal(key in raw.attributes, false, `${key} is not in an old save`);
  }
  const g = actor(t);
  codec.hydratePlayerSave(raw).applyToPlayer(g.p);
  g.p.setRegistered(true);
  g.p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  g.p.needsPlacement = false;
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  return g;
}

const lampsUsed = (f) => ((Number(f.p.getAttribute(MULTI)) | 0) >>> LAMPS_USED_SHIFT) & 3;
const attackXp = (f) => f.p.getSkillManager().getExperience(core.Skill.ATTACK);
const slotOf = (f, id) => f.inv.getItems().findIndex((held) => held?.getId() === id);

function xpSlot(skill) {
  for (let slot = 0; slot < 24; slot++) if (XpReward._test.skillForSlot(slot) === skill) return slot;
  assert.fail("no xpreward slot for the skill");
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

/** Rub by the inventory packet, then Attack on the XP interface. */
async function rub(f) {
  const slot = slotOf(f, LAMP);
  assert.ok(slot >= 0, "a lamp is carried");
  await send(f, { type: "inventory_action", slot, itemId: LAMP, widgetId: 3214, option: "Rub" });
  await send(f, { type: "dialogue_continue", widgetId: 240 << 16, childIndex: xpSlot(core.Skill.ATTACK) });
  f.p.getDialogueManager().reset();
  f.p.getPacketSender().sendInterfaceRemoval();
}

test("an old save finished with both lamps unrubbed keeps 285 and the lamps pay 20,000 XP", async (t) => {
  const f = login(t, { attributes: { [STAGE]: 285 }, carried: 2 });
  assert.equal(f.p.getAttribute(STAGE), 285, "still complete for King's Ransom and Swan Song");
  assert.equal(lampsUsed(f), 0, "neither lamp counts as used");
  const start = attackXp(f);
  await rub(f);
  await rub(f);
  assert.equal(attackXp(f) - start, 2 * LAMP_XP);
  assert.equal(f.inv.getAmount(LAMP), 0, "both used up");
  assert.equal(lampsUsed(f), 2);
  assert.equal(f.p.getAttribute(STAGE), 285);
});

test("an old save with one lamp rubbed and the other banked gets the banked one's 10,000 XP only", async (t) => {
  const f = login(t, { attributes: { [STAGE]: 285 }, banked: 1 });
  assert.equal(lampsUsed(f), 1, "the rubbed lamp is used, the banked one isn't");
  f.p.getBank(0).delete(LAMP, 1);
  f.inv.adds(LAMP, 1);
  const start = attackXp(f);
  await rub(f);
  assert.equal(attackXp(f) - start, LAMP_XP);
  assert.equal(lampsUsed(f), 2);
});

test("an old save that rubbed both lamps gets nothing more, and a stray third lamp still pays nothing", async (t) => {
  const f = login(t, { attributes: { [STAGE]: 285 } });
  assert.equal(lampsUsed(f), 2, "both used: the save owns no lamp");
  const g = login(t, { attributes: { [STAGE]: 285 }, carried: 3 });
  assert.equal(lampsUsed(g), 0, "two lamps at most count as unrubbed");
  const start = attackXp(g);
  await rub(g); await rub(g); await rub(g);
  assert.equal(attackXp(g) - start, 2 * LAMP_XP, "the quest's two lamps only");
  assert.equal(g.inv.getAmount(LAMP), 1);
});

test("a save version 2 already moved with its lamps marked used gets the lamps it still owns back", async (t) => {
  const f = login(t, { attributes: { [STAGE]: 285, [VERSION]: 2, [MULTI]: V2_FINISHED_MULTI }, carried: 1, banked: 1 });
  assert.equal(f.p.getAttribute(VERSION), 3);
  assert.equal(lampsUsed(f), 0);
  assert.equal(f.p.getAttribute(MULTI) & ~(3 << LAMPS_USED_SHIFT), V2_FINISHED_MULTI & ~(3 << LAMPS_USED_SHIFT),
    "the other bits stay");
  const start = attackXp(f);
  await rub(f);
  assert.equal(attackXp(f) - start, LAMP_XP);
  assert.equal(lampsUsed(f), 1);
});

test("a version 2 save that rubbed both lamps, or is still playing, is left as it is", async (t) => {
  const done = login(t, { attributes: { [STAGE]: 285, [VERSION]: 2, [MULTI]: V2_FINISHED_MULTI } });
  assert.equal(lampsUsed(done), 2);
  assert.equal(done.p.getAttribute(VERSION), 3);
  const atFinish = (1 << LAMPS_USED_SHIFT) | (1 << 26);
  const rewarded = login(t, { attributes: { [STAGE]: 280, [VERSION]: 2, [MULTI]: atFinish }, carried: 1 });
  assert.equal(rewarded.p.getAttribute(MULTI), atFinish, "280 with one lamp used stays");
  const playing = login(t, { attributes: { [STAGE]: 120, [VERSION]: 2, [MULTI]: 0b110 } });
  assert.equal(playing.p.getAttribute(MULTI), 0b110);
  assert.equal(playing.p.getAttribute(STAGE), 120, "a live stage is not taken for an old one");
});

test("a save already on version 3 is never repaired again: a lamp picked up after both were used stays worthless", async (t) => {
  const f = login(t, { attributes: { [STAGE]: 285, [VERSION]: 3, [MULTI]: V2_FINISHED_MULTI }, carried: 1 });
  assert.equal(lampsUsed(f), 2);
  const start = attackXp(f);
  await rub(f);
  assert.equal(attackXp(f) - start, 0);
  assert.equal(f.inv.getAmount(LAMP), 1);
});
