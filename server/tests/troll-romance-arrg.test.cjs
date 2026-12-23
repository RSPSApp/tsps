// Run after `yarn build`: node --test tests/troll-romance-arrg.test.cjs
// The fight with Arrg as five rsprox.com recordings send it: the hint arrow on the tick of arrival, the
// sounds of his swings, his rock's flight, and his fall the tick after the last hit
// (0fa27169aa2042b38b4e7adc9fb0ff7b ticks 26548-26662, 6a2e12566b9e46298af1fce846130f3c 4272-4279,
// 8fa6a7185b82467daaa48024ce01b99b 2369-2375, b42dff9d4d424090bf7645134461ba64 2650-2777,
// 78796958eaa94c7f876c99f2734fd7cf 6386-6509). Real packets, whole world ticks, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeHintArrow, encodeProjectiles, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const ARRG = 643;
const ARENA_ENTRY = "2914,3611,0";
const HINT_VARBIT = 14192;
const PROJECTILES = encodeProjectiles([])[0];
const BURTHORPE = [2899, 3555, 0];
let core;

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2914, 3611], [2828, 10095], [2899, 3555]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const where = (mobile) => `${mobile.getLocation().getX()},${mobile.getLocation().getY()},${mobile.getLocation().getZ()}`;
const findArrg = (f) => {
  const npcs = core.World.getNpcs();
  for (let i = 1; i < npcs.capacityReturn(); i++) {
    const npc = npcs.get(i);
    if (npc?.getId() === ARRG && npc.getOwner?.() === f.player) return npc;
  }
  return null;
};

async function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    await core.World.process();
    f.each?.();
  }
}

/** Projectiles in a PROJECTILES packet, by the fields of ClientProtocol's encodeProjectiles. */
function projectiles(packet) {
  const read = (at) => packet.readUInt16BE(at);
  return Array.from({ length: read(3) }, (_, i) => 5 + i * 29).map((at) => ({
    id: read(at), from: [read(at + 2), read(at + 4)], to: [read(at + 9), read(at + 11)], heights: [read(at + 7), read(at + 14)],
    angle: packet[at + 16], progress: read(at + 17), start: read(at + 19), end: read(at + 21),
  }));
}

/** Challenges Arrg through his dialogue; returns on the tick the player lands in the arena. */
async function challenge(t, chance) {
  t.mock.method(Math, "random", () => chance);
  const f = h.actor(t, { stage: 35, at: [2828, 10097, 1], done: ["death_plateau", "troll_stronghold"] });
  const link = f.connection;
  const session = f.player.getSession();
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.player.setAutoRetaliate(false);
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push([f.tick, Buffer.from(packet)]); return send(packet); };
  f.heard = [];
  const sender = f.player.getPacketSender();
  const synth = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.heard.push([f.tick, id]); return synth(id, ...rest); };
  const area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, x, y, ...rest) => { f.heard.push([f.tick, id, x, y]); return area(id, x, y, ...rest); };

  await h.talk(f, h.spawn(f, core.NpcIdentifiers.ARRG, [2828, 10095, 1]));
  for (let i = 0; i < 40 && where(f.player) !== ARENA_ENTRY; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "I am here to kill you!");
    else if (line) await h.continueLine(f);
    else await tick(f);
  }
  assert.equal(where(f.player), ARENA_ENTRY);
  f.arrived = f.tick;
  f.arrg = findArrg(f);
  assert.ok(f.arrg, "Arrg is in the arena");
  return f;
}
const sentOn = (f, packet) => f.packets.filter(([, sent]) => sent.equals(packet)).map(([at]) => at);
const noises = (f, ids) => f.heard.filter(([, id]) => ids.includes(id));

/** Fights with real clicks until the last hit has landed on Arrg; returns that tick. */
async function kill(f) {
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 3);
  f.arrg.setHitpoints(1);
  await f.connection.dispatch([{ type: "npc_option", index: f.arrg.getIndex(), clickType: f.arrg.getDefinition().getActions().indexOf("Attack") + 1 }]);
  for (let i = 0; i < 60 && f.arrg.getHitpoints() > 0; i++) await tick(f);
  assert.equal(f.arrg.getHitpoints(), 0, "the last hit landed");
  return f.tick;
}

test("the arrow is over Arrg from the tick of arrival, and his first swing comes two ticks later", async (t) => {
  const f = await challenge(t, 0.9);
  assert.deepEqual(sentOn(f, encodeHintArrow(1, f.arrg.getIndex(), 0, 0)), [f.arrived]);
  assert.deepEqual(sentOn(f, encodeVarbit(HINT_VARBIT, 7)), [f.arrived]);
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 11);
  assert.equal(where(f.arrg), "2912,3611,0");
  assert.deepEqual(noises(f, [2567, 870, 860]), [[f.arrived + 2, 2567], [f.arrived + 6, 2567], [f.arrived + 10, 2567]], "a melee swing's sound, every four ticks");
});

test("a thrown rock is heard at both ends and flies as recorded", async (t) => {
  const f = await challenge(t, 0.1);
  f.each = () => f.player.setHitpoints(99);
  await tick(f, 3);
  const at = f.arrived + 2;
  assert.deepEqual(noises(f, [2567, 870, 860]), [[at, 870, 2912, 3611], [at, 860, 2914, 3611]]);
  const rocks = f.packets.filter(([, packet]) => packet[0] === PROJECTILES).flatMap(([sent, packet]) => projectiles(packet).map((rock) => [sent, rock]));
  assert.deepEqual(rocks, [[at, { id: 276, from: [2912, 3611], to: [2914, 3611], heights: [146, 146], angle: 8, progress: 128, start: 31, end: 48 }]]);
});

test("Arrg falls the tick after the last hit: his cry, his sound and the stage together, then he is gone", async (t) => {
  const f = await challenge(t, 0.9);
  const cries = [];
  const chat = f.arrg.forceChat.bind(f.arrg);
  f.arrg.forceChat = (text) => { cries.push([f.tick, text]); return chat(text); };
  const animations = [];
  const animate = f.arrg.performAnimation.bind(f.arrg);
  f.arrg.performAnimation = (animation) => { if (animation?.getId() === 287) animations.push(f.tick); return animate(animation); };
  const last = await kill(f);
  assert.equal(h.stage(f), 35, "not on the tick of the hit");
  await tick(f);
  assert.equal(h.stage(f), 40);
  assert.deepEqual(cries, [[last + 1, "Arrg!"]]);
  assert.deepEqual(animations, [last + 1]);
  assert.deepEqual(noises(f, [866]), [[last + 1, 866]]);
  assert.equal(findArrg(f), f.arrg, "still falling");
  await tick(f, 6);
  assert.equal(findArrg(f), null);
  assert.equal(sentOn(f, encodeHintArrow(0, 0, 0, 0)).length > 0, true, "the arrow is taken down");
  assert.deepEqual(cries.length, 1);
});

for (const [how, leave] of [
  ["logging out", (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() })],
  ["teleporting", async (f) => { f.player.moveTo(new core.Location(...BURTHORPE)); await tick(f); }],
  ["dying", async (f) => { f.each = null; f.player.setHitpoints(0); f.player.appendDeath(); await tick(f, 12); }],
]) {
  test(`${how} between the last hit and Arrg's fall keeps the win; before the last hit it ends the fight`, async (t) => {
    const f = await challenge(t, 0.9);
    await kill(f);
    await leave(f);
    assert.equal(h.stage(f), 40);
    f.each = null;
    await tick(f, 8);
    assert.equal(h.stage(f), 40);
    assert.equal(findArrg(f), null);

    const g = await challenge(t, 0.9);
    g.each = () => g.player.setHitpoints(99);
    await tick(g, 3);
    await leave(g);
    await tick(g, 2);
    assert.equal(h.stage(g), 35);
    assert.equal(findArrg(g), null, "Arrg goes with the challenger");
    assert.ok(sentOn(g, encodeVarbit(HINT_VARBIT, 0)).length > 0, "and so does the arrow");
  });
}
