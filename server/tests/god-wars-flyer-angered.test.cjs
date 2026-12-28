// Run after `yarn build`: node --test tests/god-wars-flyer-angered.test.cjs
// A melee attack on an aviansie is refused, and "the aviansie will become aggressive and start attacking the player if it
// hasn't already" (Wiki, Aviansie), so also one that leaves a wearer of Armadyl's items alone. Every plugin loaded, a
// player who logged in, the client's own Attack click and real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("god-wars-flyer-angered");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const LINE = "The Aviansie is flying too high for you to attack using melee.";
const EYRIE = [2870, 5300, 2]; // the God Wars Dungeon, on flat ground
let core, next = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

async function enter(t) {
  const name = `flyer${next++}`;
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
  });
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of [core.Skill.DEFENCE, core.Skill.HITPOINTS]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  core.RegionManager.loadMapFiles(EYRIE[0], EYRIE[1], true);
  player.moveTo(new core.Location(...EYRIE));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getEquipment().resetItems();
  player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.ARMADYL_PENDANT, 1));
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  const lines = [], send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  return { player, lines, attack: (npc) => connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]) };
}
function aviansie(t, id = core.NpcIdentifiers.AVIANSIE, dx = 3) {
  const npc = core.NPC.create(id, new core.Location(EYRIE[0] + dx, EYRIE[1], EYRIE[2]));
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}

test("an aviansie that leaves the player alone attacks once they try to hit it in melee", async (t) => {
  const c = await enter(t), npc = aviansie(t);
  ticks(8);
  assert.ok(npc.getCombat().getTarget() == null, "it leaves a wearer of Armadyl's pendant alone");
  await c.attack(npc);
  ticks(2);
  assert.ok(c.lines.includes(LINE), c.lines.join(" | "));
  assert.ok(npc.getCombat().getTarget() === c.player, "it goes for the player");
  assert.ok(c.player.getCombat().getTarget() == null, "who isn't fighting it");
});

for (const shot of [false, true]) {
  test(`one that fights another god's monster turns to the player${shot ? ", also when their arrow was the last to hit it" : ""}`, async (t) => {
    const c = await enter(t), npc = aviansie(t), warrior = aviansie(t, core.NpcIdentifiers.SPIRITUAL_WARRIOR, 5);
    for (const fighter of [npc, warrior]) fighter.setHitpoints(5000);
    npc.getCombat().attack(warrior);
    warrior.getCombat().attack(npc);
    ticks(3);
    assert.ok(npc.getCombat().getTarget() === warrior);
    if (shot) npc.getCombat().setUnderAttack(c.player);
    await c.attack(npc);
    ticks(2);
    assert.ok(c.lines.includes(LINE), c.lines.join(" | "));
    assert.ok(npc.getCombat().getTarget() === c.player, "it leaves the monster");
    ticks(8);
    assert.ok(npc.getCombat().getTarget() === c.player, "and stays with the player while the monster fights on");
  });
}

test("one that fights another player goes on with them", async (t) => {
  const c = await enter(t), other = await enter(t), npc = aviansie(t);
  npc.getCombat().attack(other.player);
  ticks(1);
  await c.attack(npc);
  ticks(2);
  assert.ok(c.lines.includes(LINE), c.lines.join(" | "));
  assert.ok(npc.getCombat().getTarget() === other.player);
});
