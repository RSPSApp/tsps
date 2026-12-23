// Run after `yarn build`: node --test tests/ancient-fungi-pick.test.cjs
//
// Picking an Ancient Fungi (471) in the Stalker Den and on Fossil Island, as in Leagues V recordings (rsprox 86,
// 572 and 1844: 8 picks; no other recording has one). Real Player, PlayerSession and ClientConnection, every plugin,
// the real spawn rows, map and world ticks; Pick is the client's packet. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const SPAWNS = require("../data/definitions/npc-spawns.json");
const SYNC = require("../data/definitions/npc-spawn-sync.json");

const CAP = 471, ZYGOMITE = 7797;
const DEN = [[1289, 9791], [1291, 9785], [1298, 9782], [1300, 9792], [1311, 9790], [1313, 9778], [1315, 9795], [1318, 9775], [1321, 9780]];
const FOSSIL_ISLAND = [3690, 3831];
const PICK = "anim 3335", PICK_SOUND = "sound 2581";
const CAP_RISE = "cap anim 3329", CAP_GRAPHIC = "cap graphic 1391 delay 1 height 0", GROW_SOUND = "sound 1963";
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  new NpcDefinitionLoader().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [DEN[7], FOSSIL_ISLAND]) for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) core.RegionManager.loadMapFiles(x + dx, y + dy);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** The cap the spawn table puts on a tile. */
function capAt(t, [x, y], log) {
  const row = SPAWNS.find((spawn) => spawn.x === x && spawn.y === y && [CAP, ZYGOMITE].includes(spawn.id));
  const npc = core.NPC.create(row.id, new core.Location(x, y, 0));
  core.World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  const animate = npc.performAnimation.bind(npc), graphic = npc.performGraphic.bind(npc);
  npc.performAnimation = (animation) => { log.push(`cap anim ${animation.getId()}`); return animate(animation); };
  npc.performGraphic = (shown) => { log.push(`cap graphic ${shown.getId()} delay ${shown.getDelay()} height ${shown.getHeight()}`); return graphic(shown); };
  return npc;
}

function actor(t, [x, y], log) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("fungi" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  PlayerSave.applyAttributeDefaults(player);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const animate = player.performAnimation.bind(player), sender = player.getPacketSender();
  player.performAnimation = (animation) => { log.push(`anim ${animation.getId()}`); return animate(animation); };
  const sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { log.push(`sound ${id}`); return sound(id, ...rest); };
  const message = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { if (!/music track/.test(text)) log.push(`message ${text}`); return message(text, ...rest); };
  t.after(() => {
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection };
}

const option = (f, npc, clickType) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);

/** A player beside a cap who has clicked Pick. `next()` runs one world tick and gives what it showed. */
async function pick(t, tile) {
  const log = [];
  const npc = capAt(t, tile, log);
  const f = actor(t, [tile[0], tile[1] + 1], log);
  const step = () => {
    log.length = 0;
    f.connection.processTurnPackets();
    core.World.process();
    return [...log];
  };
  step();
  await option(f, npc, 1);
  return { ...f, npc, step };
}

/** Ticks until the player plays the pick, which the recordings count from. */
function untilPicked(scene) {
  for (let i = 0; i < 4; i++) {
    const shown = scene.step();
    if (shown.includes(PICK)) return shown;
    assert.deepEqual(shown, []);
  }
  return assert.fail("Pick did nothing");
}

for (const [place, tile] of [["the Stalker Den", DEN[7]], ["Fossil Island", FOSSIL_ISLAND]]) {
  test(`${place}: the pick, the cap's rise the next tick, and the zygomite two ticks later`, async (t) => {
    const scene = await pick(t, tile);
    const { npc, player } = scene;
    assert.equal(npc.getId(), CAP);
    assert.deepEqual(untilPicked(scene), [PICK, PICK_SOUND]);
    assert.equal(npc.getId(), CAP);
    assert.deepEqual(scene.step(), [CAP_RISE, CAP_GRAPHIC, GROW_SOUND], "still a cap while it leaps out (rsprox 86 tick 10964)");
    assert.equal(npc.getId(), CAP);
    assert.deepEqual(scene.step(), []);
    assert.equal(npc.getId(), CAP);
    const turned = scene.step();
    assert.equal(npc.getId(), ZYGOMITE, "two ticks after 3329 (tick 10966)");
    assert.ok(!turned.some((entry) => /^cap anim (3329|12340)$/.test(entry)), "with no rise of its own");
    assert.equal(npc.getHitpoints(), 150);
    assert.equal(npc.getCombat().getTarget(), player, "it goes for its picker");
  });
}

test("it can be attacked the tick it turns, and fights within a few ticks", async (t) => {
  const scene = await pick(t, DEN[7]);
  scene.player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 99, false);
  scene.player.getSkillManager().setCurrentLevels(core.Skill.SLAYER, 99, false);
  untilPicked(scene);
  for (let i = 0; i < 3; i++) scene.step();
  assert.equal(scene.npc.getId(), ZYGOMITE);
  const check = { attacker: scene.player, target: scene.npc, allow: null };
  require("../plugins/npcs/DormantNpcs.plugin")._test.onAttack(check);
  assert.equal(check.allow, null, "the recordings show its options on at once");
  await option(scene, scene.npc, 2);
  const shown = [];
  for (let i = 0; i < 6; i++) shown.push(...scene.step());
  assert.ok(shown.includes("cap anim 3326"), `zygomite_attack within 6 ticks of turning: ${shown}`);
  assert.ok(shown.includes("anim 422"), `the player's punch: ${shown}`);
});

test("killed, it comes back as the fungus", async (t) => {
  const scene = await pick(t, DEN[7]);
  untilPicked(scene);
  for (let i = 0; i < 4; i++) scene.step();
  const { npc } = scene;
  assert.equal(npc.getId(), ZYGOMITE);
  const respawn = npc.getDefinition().getRespawn();
  core.World.getPlayers().remove(scene.player);
  // Its death itself: at 0 hitpoints it waits for a fungicide spray (slayer-finisher-late-kill.test.cjs).
  core.TaskManager.submit(new core.NPCDeathTask(npc));
  let back = null;
  for (let i = 0; i < respawn + 20 && !back; i++) {
    scene.step();
    back = [...core.World.getNpcs()].find((other) => other && other !== npc && other.getRealId?.() === CAP) ?? null;
  }
  assert.ok(back, "it respawns");
  t.after(() => core.World.getNpcs().remove(back));
  assert.equal(back.getId(), CAP);
});

test("the Stalker Den spawns nine fungi that stand still, and the Wiki sync leaves the zygomite out", () => {
  const rows = SPAWNS.filter((spawn) => spawn.id === CAP && spawn.y > 9000);
  assert.deepEqual(rows.map((row) => [row.x, row.y]).sort(), [...DEN].sort());
  assert.ok(rows.every((row) => row.name === "Ancient Fungi" && row.wanderRadius === 0 && row.level === 0));
  assert.deepEqual(SPAWNS.filter((spawn) => spawn.id === ZYGOMITE), []);
  assert.equal(SYNC.ids[ZYGOMITE].skip, true);
});
