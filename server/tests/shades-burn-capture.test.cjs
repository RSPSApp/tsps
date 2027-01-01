// Run after `yarn build`: node --test tests/shades-burn-capture.test.cjs
// Mort'ton's funeral pyres against rsprox.com ea2716803db74e4eaff10031ee015b01 t263-t284 (rev 243, a normal world):
// what the burner is sent, and when. Real packets, real plugins, cache and map.
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeRunClientScript, encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const Pyres = require("../plugins/minigames/shadesofmortton/Pyres.ShadesOfMortton");

let core, id;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([[3466, 3294], [3467, 3270], [3500, 3268]]);
  core = h.core;
  const C = core.CacheDefinitions;
  id = { obj: (name) => C.getObjId(name), loc: (name) => C.getLocId(name), npc: (name) => C.getNpcId(name) };
});
after(() => h.teardown());

/** Pyres by rotation: the burner's tile, the pyre's, its middle, the stone stand and where the spirit looks. */
const SITES = {
  0: { at: [3506, 3278], pyre: [3507, 3276], middle: [3507, 3277], stand: [3507, 3279], faces: "NORTH" },
  1: { at: [3468, 3295], pyre: [3466, 3294], middle: [3467, 3294], stand: [3469, 3294], faces: "EAST" },
  2: { at: [3499, 3266], pyre: [3500, 3265], middle: [3500, 3266], stand: [3500, 3264], faces: "SOUTH" },
  3: { at: [3505, 3274], pyre: [3504, 3275], middle: [3505, 3275], stand: [3503, 3275], faces: "WEST" },
};
const TILE = [3468, 3295];

function burner(t, at = TILE, stage = 85) {
  Pyres.pyres.clear();
  const f = h.actor(t, { stage, done: ["priest_in_peril"], at: [...at, 0], items: ["logs_pyre", "shade_bones1", "tinderbox"].map((name) => id.obj(name)) });
  const { player } = f;
  for (const skill of [core.Skill.FIREMAKING, core.Skill.PRAYER]) {
    player.getSkillManager().setMaxLevels(skill, 50);
    player.getSkillManager().setCurrentLevel(skill, 50, false);
  }
  const sender = player.getPacketSender(), area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (...args) => { f.calls.push({ tick: f.tick, name: "sendAreaSound", args }); return area(...args); };
  const session = player.getSession(), send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = (packet, ...rest) => { f.packets.push({ tick: f.tick, packet }); return send(packet, ...rest); };
  t.after(() => {
    core.World.getAddNPCQueue().length = 0;
    core.World.getRemoveNPCQueue().length = 0;
    h.ticks(f, 12);
  });
  for (let i = 0; i < 10 && player.busy(); i++) h.tick(f);
  return f;
}
const slotOf = (f, itemId) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
/** The action happens on the packet's own tick: the burner already stands beside the pyre. */
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  h.tick(f);
  return f.tick;
}
const on = (f, item, loc, [x, y]) => send(f, {
  type: "inventory_use_on", slot: slotOf(f, id.obj(item)), itemId: id.obj(item), target: { kind: "loc", id: id.loc(loc), x, y },
});
const click = (f, loc, [x, y]) => send(f, { type: "object_option", id: id.loc(loc), x, y, clickType: 1 });
const since = (list, tick) => list.filter((entry) => entry.tick >= tick);
const line = (f, tick) => since(f.messages, tick).map(({ type, text }) => [type, text]);
const sounds = (f, tick) => since(f.calls, tick).filter((call) => call.name === "sendSoundEffect").map((call) => [call.tick - tick, call.args[0]]);
/** The ticks after `tick` on which the client was sent exactly this packet. */
const sentOn = (f, tick, packet) => since(f.packets, tick).filter((sent) => Buffer.from(sent.packet).equals(packet)).map((sent) => sent.tick - tick);
const tile = (location) => [location.getX(), location.getY()];
const spirits = (queue) => [...queue].filter((npc) => npc.getId() === id.npc("shade_heaven"));
const lootOf = (f) => core.World.getItems().filter((item) => item.getOwner() === f.player.getUsername());

async function ready(f, { pyre } = SITES[1]) {
  await on(f, "logs_pyre", "temple_pyre", pyre);
  await click(f, "temple_pyre_logs", pyre);
}

test("logs and remains: the spam lines, animation 832 and sounds 1771 and 2581 (t265, t268)", async (t) => {
  const f = burner(t);
  const logs = await on(f, "logs_pyre", "temple_pyre", SITES[1].pyre);
  assert.deepEqual(line(f, logs), [[core.ChatType.SPAM, "You put some logs on the pyre."]]);
  assert.deepEqual(sounds(f, logs), [[0, 1771]]);
  const remains = await click(f, "temple_pyre_logs", SITES[1].pyre);
  assert.deepEqual(line(f, remains), [[core.ChatType.SPAM, "You place the shade's remains on the logs."]]);
  assert.deepEqual(sounds(f, remains), [[0, 2581]]);
  assert.deepEqual(since(f.animations, logs).map((a) => a.id), [832, 832]);
});

for (const [rotation, site] of Object.entries(SITES)) {
  test(`a pyre of rotation ${rotation}: fire at 3 ticks, the spirit at 5, the reward at 7 (t270-t284)`, async (t) => {
    const f = burner(t, site.at, 70);
    f.player.setAttribute("loot-tracker:next-key", 69161);
    await ready(f, site);
    assert.equal(h.stage(f), 75);
    const lit = await click(f, "temple_pyre_bones_logs", site.pyre);
    assert.deepEqual(line(f, lit), [[core.ChatType.SPAM, "You attempt to light the funeral pyre."]]);
    assert.deepEqual(since(f.animations, lit).map((a) => a.id), [733]);
    let rose = null, left = null, paid = null;
    for (let i = 1; i <= 14; i++) {
      h.tick(f);
      if (rose === null && spirits(core.World.getAddNPCQueue()).length) rose = i;
      if (left === null && spirits(core.World.getRemoveNPCQueue()).length) left = i;
      if (paid === null && lootOf(f).length) paid = i;
    }
    assert.deepEqual({ rose, left, paid }, { rose: 5, left: 14, paid: 7 });
    const [spirit] = spirits(core.World.getAddNPCQueue());
    assert.deepEqual(tile(spirit.getLocation()), site.middle);
    assert.equal(spirit.getFace().getDirection(), core.Direction[site.faces]);
    assert.deepEqual(tile(lootOf(f)[0].getPosition()), site.stand);
    const graphics = since(f.calls, lit).filter((call) => call.name === "sendGraphic")
      .map(({ tick, args: [graphic, at] }) => [tick - lit, graphic.id, graphic.delay, graphic.height, ...tile(at)]);
    assert.deepEqual(graphics, [[3, 292, 30, 0, ...site.middle], [7, 188, 0, 96, ...site.stand]]);
    assert.deepEqual(sounds(f, lit), [[3, 2596], [7, 1930]]);
    const sighs = since(f.calls, lit).filter((call) => call.name === "sendAreaSound").map(({ tick, args }) => [tick - lit, args[0], args[1], args[2], args[6]]);
    assert.deepEqual(sighs, [[5, 748, ...site.middle, 5]]);
    assert.deepEqual(since(f.animations, lit).map((a) => [a.tick - lit, a.id]), [[0, 733], [3, 65535]], "the lighting ends as the fire takes");
    assert.deepEqual(sentOn(f, lit, encodeVarp(339, 80)), [3], "the quest goes on with the fire");
    const loot = lootOf(f)[0].getItem();
    assert.deepEqual(sentOn(f, lit, encodeRunClientScript(7195, [id.obj("shade_bones1"), 69161, 3, -1])), [3]);
    assert.deepEqual(sentOn(f, lit, encodeRunClientScript(7196, [id.obj("shade_bones1"), 69161, loot.getId(), loot.getAmount()])), [7]);
    assert.equal(core.MapObjects.get(id.loc("temple_pyre"), new core.Location(...site.pyre, 0), null) != null, true, "the pyre is empty");
    core.ItemOnGroundManager.deregister(lootOf(f)[0]);
    core.World.getItems().splice(core.World.getItems().indexOf(lootOf(f)[0]), 1);
  });
}

test("pyre_loc is the player's pyre from the logs to the fire (t265-t273; 9e40ac5d t38-t51)", async (t) => {
  for (const [site, number] of [[SITES[1], 4], [SITES[0], 21]]) {
    const f = burner(t, site.at);
    const logs = await on(f, "logs_pyre", "temple_pyre", site.pyre);
    assert.deepEqual(sentOn(f, logs, encodeVarbit(10, number)), [0]);
    await click(f, "temple_pyre_logs", site.pyre);
    const lit = await click(f, "temple_pyre_bones_logs", site.pyre);
    h.ticks(f, 9);
    assert.deepEqual(sentOn(f, lit, encodeVarbit(10, 0)), [3]);
  }
});

test("a burner who dies before the fire keeps the death animation, and the burn still pays", async (t) => {
  const f = burner(t, TILE, 70);
  await ready(f);
  const lit = await click(f, "temple_pyre_bones_logs", SITES[1].pyre);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 4);
  assert.deepEqual(since(f.animations, lit).map((a) => a.id), [733, 836]);
  assert.equal(h.stage(f), 80);
  h.ticks(f, 8);
  assert.equal(Pyres.pyres.size, 0);
});

test("a burner who logs out before the fire has the quest's step", async (t) => {
  const f = burner(t, TILE, 70);
  await ready(f);
  await click(f, "temple_pyre_bones_logs", SITES[1].pyre);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 80);
  assert.equal(Pyres.pyres.size, 0);
});

test("a burner who walks or teleports off before the fire keeps their own animation, and the burn still ends", async (t) => {
  for (const leave of ["walk", "teleport"]) {
    const f = burner(t);
    await ready(f);
    const lit = await click(f, "temple_pyre_bones_logs", SITES[1].pyre);
    if (leave === "walk") await send(f, { type: "move", worldX: TILE[0] + 2, worldY: TILE[1] + 1, modifierFlags: 0, run: false });
    else f.player.moveTo(new core.Location(3222, 3218, 0));
    h.ticks(f, 9);
    assert.notDeepEqual(tile(f.player.getLocation()), TILE);
    assert.deepEqual(since(f.animations, lit).map((a) => a.id), [733], leave);
    assert.ok(f.player.getSkillManager().getExperience(core.Skill.PRAYER) > 0);
    assert.equal(Pyres.pyres.size, 0);
  }
});

test("walking up, the logs go on the tick after the last step (t263-t265)", async (t) => {
  const f = burner(t, [3472, 3296]);
  await on(f, "logs_pyre", "temple_pyre", SITES[1].pyre);
  let arrived = null, acted = null;
  const step = f.player.getMovementQueue().process.bind(f.player.getMovementQueue());
  // As Player.process does: the step first, then the look for an arrival.
  const look = core.TaskManager.processWalkTo;
  t.mock.method(f.player.getMovementQueue(), "process", () => {});
  t.mock.method(core.TaskManager, "processWalkTo", function (key) { step(); return look.call(this, key); });
  for (let i = 0; i < 8 && acted === null; i++) {
    const before = tile(f.player.getLocation());
    h.tick(f);
    if (String(before) !== String(tile(f.player.getLocation()))) arrived = f.tick;
    if (f.messages.some((m) => m.text === "You put some logs on the pyre.")) acted = f.tick;
  }
  assert.ok(arrived);
  assert.equal(acted - arrived, 1);
});

test("Light twice in one tick lights once", async (t) => {
  const f = burner(t);
  await ready(f);
  const light = { type: "object_option", id: id.loc("temple_pyre_bones_logs"), x: SITES[1].pyre[0], y: SITES[1].pyre[1], clickType: 1 };
  await f.connection.dispatch([light, light]);
  h.tick(f);
  const lit = f.tick;
  h.ticks(f, 9);
  assert.deepEqual(sounds(f, lit), [[3, 2596], [7, 1930]]);
});
