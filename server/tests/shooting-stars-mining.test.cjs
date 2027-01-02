// Run from server after yarn build. Real object packets, plugins, scheduler and rev 243 cache.
const assert = require("node:assert/strict");
const { before, after, afterEach, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("star-mining");
if (process.platform === "win32") {
  delete process.env.TSPS_WORLD_ADMIN_SOCKET;
  process.env.WORLD_ADMIN_PORT = "0";
}
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const VARBIT = 42; // ServerPackets.ts (const enum)
const Common = require("../plugins/skills/shootingstars/Common.ShootingStars");
const Mining = require("../plugins/skills/shootingstars/Mining.ShootingStars");
const Star = require("../plugins/skills/shootingstars/Star.ShootingStars");
const Board = require("../plugins/skills/shootingstars/Noticeboard.ShootingStars");
const { DATA, world } = Common;
const site = DATA.sites.find(s => s.x === 2705 && s.y === 3333);
const mine = { type: "object_option", id: 41223, x: site.x, y: site.y, clickType: 1 };

before(async () => {
  Board.resetForTests();
  await h.setup([[site.x, site.y]], { definitions: true });
  Board.resetForTests();
});
afterEach(() => {
  if (world.star) Star.remove(world.star);
  const { World } = h.core;
  for (const npc of World.getRemoveNPCQueue().splice(0)) World.getNpcs().remove(npc);
  assert.equal([...World.getNpcs()].some(npc => npc?.getId() === DATA.npcs.headbar), false);
  assert.equal(Mining.sessions.size, 0);
});
after(() => h.teardown());

function fixture(t, { level = 70, equipped = true, discovered = true } = {}) {
  const f = h.actor(t, { at: [2705, 3332, 0], done: [], items: equipped ? [h.core.ItemIdentifiers.DRAGON_PICKAXE] : [] });
  f.player.getSkillManager().setLevel(h.core.Skill.MINING, level);
  const star = Star.land(site, 7, DATA.sites.indexOf(site));
  h.ticks(f, DATA.landingTicks);
  assert.ok(Star.isLanded(star));
  if (discovered) star.discoveredBy = "another";
  return f;
}

async function start(f, count = 1) {
  await f.connection.dispatch(Array(count).fill(mine));
  for (let i = 0; i < 3 && !Mining.sessions.has(f.player); i++) h.tick(f);
  assert.ok(Mining.sessions.has(f.player), "the star owns the click: " + JSON.stringify(f.messages));
}

test("Legends' Guild t6102-6103 sends the site and two swings with one spam line", async t => {
  const f = fixture(t);
  const frames = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", frame => {
    if (frame[0] === VARBIT) frames.push([frame.readUInt16BE(1), frame.readInt32BE(3)]);
    return send(frame);
  });
  await start(f);
  const age = world.tick - world.star.landedTick;
  assert.deepEqual(frames.filter(([id]) => [11886, 15353, 15352, 15354].includes(id)).map(([id]) => id),
    [11886, 15353, 15352, 15354]);
  assert.deepEqual(frames.filter(([id]) => id >= 15352 && id <= 15354), [[15353, 7], [15352, 48], [15354, age]]);
  const swings = () => f.animations.filter(a => a.id === 7140).map(a => a.tick);
  const lines = () => f.messages.filter(m => m.text === "You swing your pick at the star.");
  const began = f.tick;
  assert.deepEqual(swings(), [began]);
  assert.equal(lines().length, 0);
  h.tick(f);
  assert.deepEqual(swings(), [began, began + 1]);
  assert.deepEqual(lines().map(m => [m.tick, m.type]), [[began + 1, h.core.ChatType.SPAM]]);
  assert.equal(f.player.getPacketSender().getVarp(4009), ((age + 1) << 14) + 7216);
});

test("only the two recorded sites send a location", () => {
  const sent = DATA.sites.filter(s => s.lastMinedLocation != null).map(s => [s.x, s.y, s.lastMinedLocation]);
  assert.deepEqual(sent, [[2705, 3333, 48], [3258, 3408, 4]]);
});

test("a second rock takes over the star's swing", async t => {
  const f = fixture(t);
  await start(f);
  h.tick(f);
  await f.connection.dispatch([{ ...mine, id: 11366, y: 3331 }]);
  h.ticks(f, 3);
  assert.ok(f.messages.some(m => m.text === "You swing your pick at the rock."));
  assert.equal(Mining.sessions.has(f.player), false);
});

test("two Mine clicks leave one swing line and one pending roll", async t => {
  const f = fixture(t);
  await start(f, 2);
  h.tick(f);
  assert.equal(f.messages.filter(m => m.text === Mining.SWING_MESSAGE).length, 1);
  assert.equal(Mining.sessions.size, 1);
});

for (const [name, interrupt] of Object.entries({
  "a departure before disconnect": p => p.setRemovingNow(),
  "a death": p => p.setHitpoints(0),
  "a step still adjacent": p => p.setLocation(new h.core.Location(2706, 3332, 0)),
  "a teleport back to the same tile": p => p.moveTo(p.getLocation()),
  "a cancelled teleport": p => { p.setTeleporting(true); p.setTeleporting(false); },
  "a teleport in flight": p => p.setTeleporting(true),
  "a completed forced move": p => { p.setForceMovement({}); p.setForceMovement(null); },
  "a released movement block": p => { p.getMovementQueue().setBlockMovement(true).setBlockMovement(false); },
  "an agility lock": p => p.setAttribute("agility.obstacle", true),
  "a lost pickaxe": p => p.getInventory().delete(h.core.ItemIdentifiers.DRAGON_PICKAXE, 1),
  "a drained level": p => p.getSkillManager().setCurrentLevel(h.core.Skill.MINING, 69, false),
  "logout": p => h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }),
  "disconnect": p => h.PM.emitPlayerDisconnect({ player: p, username: p.getUsername(), source: "removed" }),
})) {
  test(name + " cancels before the layer or the roll advances", async t => {
    const f = fixture(t), p = f.player;
    await start(f);
    h.tick(f);
    const star = world.star;
    star.percentTicks = DATA.layerPercentTicks - 1;
    Mining.sessions.get(p).nextAttemptTick = world.tick + 1;
    interrupt(p);
    const busy = p.getPacketSender().getBusyWrites();
    const dialogue = p.getDialogueManager().getCurrent();
    h.tick(f);
    assert.equal(Mining.sessions.has(p), false);
    assert.equal(star.percent, 0);
    assert.equal(p.getInventory().getAmount(h.core.ItemIdentifiers.STARDUST), 0);
    assert.equal(p.getPacketSender().getBusyWrites(), busy);
    assert.equal(p.getDialogueManager().getCurrent(), dialogue);
  });
}

test("the end of the mining leaves a newer animation alone, even one of the same id", async t => {
  const f = fixture(t);
  await start(f);
  h.tick(f);
  f.player.performAnimation(new h.core.Animation(7140));
  const generation = f.player.getAnimationGeneration();
  f.player.getInventory().delete(h.core.ItemIdentifiers.DRAGON_PICKAXE, 1);
  h.tick(f);
  assert.equal(Mining.sessions.has(f.player), false);
  assert.equal(f.player.getAnimationGeneration(), generation);
});

test("a walk packet ends mining", async t => {
  const f = fixture(t);
  await start(f);
  await f.connection.dispatch([{ type: "move", worldX: 2706, worldY: 3332, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.equal(Mining.sessions.has(f.player), false);
});

test("discovery needs neither level nor tool and awards the bonus only once", async t => {
  const f = fixture(t, { level: 1, equipped: false, discovered: false });
  await f.connection.dispatch([mine]);
  h.ticks(f, 2);
  assert.equal(Common.bonusDust(f.player), 300);
  assert.equal(f.player.getAttribute(Common.STARS_FOUND_ATTRIBUTE), 1);
  await f.connection.dispatch([mine]);
  h.ticks(f, 2);
  assert.equal(f.player.getAttribute(Common.STARS_FOUND_ATTRIBUTE), 1);
  assert.equal(Mining.sessions.size, 0);
});


test("a stale layer, plane or distant player cannot discover or inspect the star", t => {
  const { player } = fixture(t, { discovered: false });
  const prospect = require("../plugins/skills/shootingstars/Prospect.ShootingStars").prospect;
  const location = { x: site.x, y: site.y, z: 0 };
  for (const action of [Mining.mine, prospect]) {
    assert.equal(action({ player, objectId: 41224, location }), false);
    assert.equal(action({ player, objectId: mine.id, location: { ...location, z: 1 } }), false);
  }
  player.setLocation(new h.core.Location(2705, 3328, 0));
  assert.equal(Mining.mine({ player, objectId: mine.id, location }), false);
  assert.equal(world.star.discoveredBy, null);
  assert.equal(Common.bonusDust(player), 0);
  assert.equal(h.shown({ player }), null);
});

test("Prospect replaces Mine and leaves the statement to the dialogue manager", async t => {
  const f = fixture(t);
  await start(f);
  await f.connection.dispatch([{ ...mine, clickType: 2 }]);
  h.ticks(f, 3);
  assert.equal(Mining.sessions.size, 0);
  assert.match(h.shown(f).text, /This is a size-7 star/);
});

/** The client's own IF_BUTTON1-2 frame for a component. */
const button = (uid, op = 1) => {
  const frame = Buffer.alloc(9, 0xff);
  frame[0] = op === 1 ? 23 : 25;
  frame.writeUInt32BE(uid, 1);
  return frame;
};
const ui = (group, child) => group * 65536 + child;
async function press(f, frame) {
  await f.connection.dispatch(decodeClientPackets(frame));
  f.connection.processTurnPackets();
}
const itemClick = (f, itemId, option) => f.connection.dispatch([{ type: "inventory_action", itemId,
  slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option }]);
const swingCount = f => f.animations.filter(a => a.id === 7140).length;
/** The same session keeps swinging without another click. */
async function minesOn(f) {
  const session = Mining.sessions.get(f.player), before = swingCount(f);
  h.ticks(f, 7);
  assert.ok(session, "the mining was not ended");
  assert.equal(Mining.sessions.get(f.player), session);
  assert.ok(swingCount(f) >= before + 2, "it still rolls");
}

for (const [name, group, child] of [["items kept on death", 4, 5], ["the price checker", 464, 3], ["All Settings", 134, null]]) {
  test(`mining goes on under ${name}, and after it closes`, async t => {
    const f = fixture(t);
    await start(f);
    h.ticks(f, 2);
    await press(f, button(child === null ? ui(116, 32) : ui(387, child)));
    assert.equal(f.player.getInterfaceId(), group);
    await minesOn(f);
    await press(f, Buffer.from([55]));
    assert.equal(f.player.getInterfaceId(), -1);
    await minesOn(f);
  });
}

test("the XP drops setup pauses mining, which restarts when it closes", async t => {
  const f = fixture(t);
  await start(f);
  h.ticks(f, 2);
  await press(f, button(h.core.CacheDefinitions.getComponentId("orbs:xp_drops"), 2));
  assert.equal(f.player.getInterfaceId(), 137);
  const swings = swingCount(f);
  h.ticks(f, 7);
  assert.equal(swingCount(f), swings);
  await press(f, Buffer.from([55]));
  h.ticks(f, 2);
  await minesOn(f);
});

test("a Mining level from the star's own stardust does not end the mining", async t => {
  const f = fixture(t), p = f.player, skills = p.getSkillManager(), { MINING } = h.core.Skill;
  skills.setExperience(MINING, SkillManager.getExperienceForLevel(71) - 1);
  await start(f);
  h.tick(f);
  Mining.sessions.get(p).nextAttemptTick = 0;
  Mining.tick(() => 0.1);
  assert.equal(skills.getMaxLevel(MINING), 71);
  assert.equal(p.getPacketSender().isChatboxInterface(233), true, "the level-up box is open");
  await minesOn(f);
  assert.equal(p.getPacketSender().isChatboxInterface(233), true);
});

test("a level-up box opened on the way to the star does not lose the click", async t => {
  const f = fixture(t), p = f.player, { MINING } = h.core.Skill;
  p.getSkillManager().setExperience(MINING, SkillManager.getExperienceForLevel(71) - 1);
  p.setLocation(new h.core.Location(2705, 3327, 0));
  await f.connection.dispatch([mine]);
  h.tick(f);
  p.getSkillManager().addExperiences(MINING, 1);
  assert.equal(p.getPacketSender().isChatboxInterface(233), true);
  for (let i = 0; i < 12 && !Mining.sessions.has(p); i++) h.tick(f);
  assert.ok(Mining.sessions.has(p));
});

test("the dragon pickaxe's special attack does not end the mining", async t => {
  const f = fixture(t), p = f.player;
  p.getSkillManager().setLevel(h.core.Skill.ATTACK, 60);
  await itemClick(f, h.core.ItemIdentifiers.DRAGON_PICKAXE, "Wield"); // wielding it is what gives the player its special
  h.tick(f);
  await start(f);
  h.ticks(f, 2);
  await press(f, button(h.core.CacheDefinitions.getComponentId("orbs:specbutton")));
  assert.ok(f.animations.some(a => a.id === 7138), "Rock Knocker");
  assert.equal(p.getSkillManager().getCurrentLevel(h.core.Skill.MINING), 73);
  await minesOn(f);
});

for (const [name, act] of Object.entries({
  "a block animation": f => f.player.performAnimation(new h.core.Animation(f.player.getBlockAnim())),
  "a message box": f => Common.mesbox(f.player, "A message"),
  "a click on the miner's own tile": f => f.connection.dispatch([{ type: "move", worldX: 2705, worldY: 3332, modifierFlags: 0, run: false }]),
})) {
  test(`${name} does not end the mining`, async t => {
    const f = fixture(t);
    await start(f);
    h.ticks(f, 2);
    await act(f);
    await minesOn(f);
  });
}

for (const [name, click] of Object.entries({
  "a rock that is no longer there": { ...mine, id: 11364, y: 3331 },
  "an NPC that is gone": { type: "npc_option", index: 9999, clickType: 1 },
})) {
  test(`a click on ${name} does not end the mining`, async t => {
    const f = fixture(t);
    await start(f);
    h.ticks(f, 2);
    await f.connection.dispatch([click]);
    await minesOn(f);
  });
}

test("a talk to a neighbouring NPC replaces the mining", async t => {
  const f = fixture(t), npc = h.spawn(f, h.core.NpcIdentifiers.MAN_5, [2706, 3332, 0]);
  await start(f);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  h.ticks(f, 3);
  assert.equal(Mining.sessions.has(f.player), false);
  assert.ok(h.shown(f), "the talk is open");
});

test("an emote replaces the mining and keeps its own animation", async t => {
  const f = fixture(t);
  await start(f);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "widget_action", groupId: 216, widgetId: (216 << 16) | 2, childId: 2, slot: 2, buttonNum: 1, opId: 1, itemId: -1 }]);
  h.ticks(f, 3);
  assert.equal(Mining.sessions.has(f.player), false);
  assert.equal(f.animations.at(-1).id, 858);
});

test("the mining goes on when the pickaxe is dragged to another slot", async t => {
  const f = fixture(t);
  await start(f);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "inventory_move", from: 0, to: 20, widgetId: 3214 }]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInventory().getSlotForItemId(h.core.ItemIdentifiers.DRAGON_PICKAXE), 20);
  await minesOn(f);
});

async function openJournal(f) {
  await f.connection.dispatch([{ type: "widget_action", groupId: 259, widgetId: (259 << 16) | 2,
    childId: 2, slot: 1, buttonNum: 1, opId: 1, itemId: -1 }]);
  f.connection.processTurnPackets();
}

for (const promptFirst of [false, true]) {
  test(`a transient prompt ${promptFirst ? "before" : "after"} the journal in one turn leaves the mining paused, then it restarts`, async t => {
    const f = fixture(t), sender = f.player.getPacketSender();
    await start(f);
    h.tick(f);
    if (!promptFirst) await openJournal(f);
    sender.sendEnterAmountPrompt("Amount");
    sender.abortInputPrompt();
    if (promptFirst) await openJournal(f);
    h.tick(f);
    assert.equal(sender.isBusyModal(), true);
    h.ticks(f, 5);
    assert.equal(f.animations.filter(a => a.id === 7140).length, 2);
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(f, 3);
    assert.equal(Mining.sessions.has(f.player), true);
    assert.equal(f.animations.filter(a => a.id === 7140).length, 3);
  });
}

test("a busy journal pauses, then restarts without repeating the line", async t => {
  const f = fixture(t), sender = f.player.getPacketSender();
  await start(f);
  h.tick(f);
  await openJournal(f);
  h.tick(f);
  assert.equal(sender.isBusyModal(), true);
  const progress = world.star.percentTicks;
  h.ticks(f, 5);
  assert.equal(world.star.percentTicks, progress);
  const count = f.animations.length;
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.equal(sender.isBusyModal(), false);
  h.ticks(f, 2);
  assert.equal(f.animations.length, count + 1);
  assert.equal(f.messages.filter(m => m.text === Mining.SWING_MESSAGE).length, 1);
  assert.equal(Mining.sessions.has(f.player), true);
});

const COAL = { ...mine, id: 11366, y: 3331 };
/** The server's id for the reset that the client reads as -1. */
const RESET = 65535;
/** Every animation since `from`, as [ticks after it, id]. */
const animationsSince = (f, from) => f.animations.filter(a => a.tick >= from).map(a => [a.tick - from, a.id]);

test("Legends' Guild t6102-6108: no animation reset between the star's swing and the coal rock's", async t => {
  const f = fixture(t);
  t.mock.method(Math, "random", () => 0.99); // no early roll, no dust
  await start(f);
  const began = f.tick; // t6102
  h.ticks(f, 4);
  await f.connection.dispatch([COAL]); // clicked in t6106
  h.ticks(f, 2);
  // Live's first 7139 comes at +5; the server's rocks start a tick later. Nothing may come between the two swings.
  assert.deepEqual(animationsSince(f, began).slice(0, 4).map(([, id]) => id), [7140, 7140, 7140, 7139]);
  assert.ok(f.messages.some(m => m.text === "You swing your pick at the rock."));
});

test("Varrock t4979-4987: Prospect ends the swings without an animation reset, and Mine starts them again", async t => {
  const f = fixture(t);
  await start(f);
  h.tick(f); // t4979, the swing line
  const began = f.tick;
  await f.connection.dispatch([{ ...mine, clickType: 2 }]); // t4980
  h.ticks(f, 2); // t4981
  assert.match(h.shown(f).text, /^This is a size-7 star/);
  h.ticks(f, 5);
  assert.deepEqual(animationsSince(f, began), [[0, 7140]]);
  await f.connection.dispatch([mine]);
  h.ticks(f, 2);
  assert.ok(Mining.sessions.has(f.player));
  assert.equal(f.messages.filter(m => m.text === Mining.SWING_MESSAGE).length, 2);
  assert.equal(f.animations.some(a => a.id === RESET), false);
});

/** The client's INVENTORY_USE_ON for the bronze bar; `target` is { kind: 0 NPC | 1 object, id, x, y }. */
function useBar(f, { kind, id, x, y }, itemId = h.core.ItemIdentifiers.BRONZE_BAR) {
  const short = value => [value >> 8, value & 255];
  const slot = f.player.getInventory().getSlotForItemId(h.core.ItemIdentifiers.BRONZE_BAR);
  const body = [...short(slot), ...short(itemId), kind, ...short(id), ...(x === undefined ? [0] : [1, ...short(x), ...short(y)]), 0];
  return f.connection.dispatch(decodeClientPackets(Buffer.from([241, body.length, ...body])));
}
/** The same use as the native client sends it: OPLOCT and OPNPCT. */
function useBarNative(f, { kind, id, x, y }) {
  const { BRONZE_BAR } = h.core.ItemIdentifiers, slot = f.player.getInventory().getSlotForItemId(BRONZE_BAR);
  const be = v => [v >> 8 & 255, v & 255], le = v => [v & 255, v >> 8 & 255], beAdd = v => [v + 128 & 255, v >> 8 & 255], leAdd = v => [v >> 8 & 255, v + 128 & 255];
  const pack = 149 << 16;
  const bytes = kind === 1
    ? [0x56, ...leAdd(slot), ...beAdd(id), ...le(pack & 65535), ...le(pack >>> 16), 0x80, ...le(x), ...be(y), ...leAdd(BRONZE_BAR)]
    : [0x24, ...leAdd(slot), 0, ...be(pack & 65535), ...be(pack >>> 16), ...le(BRONZE_BAR), ...leAdd(id)];
  const packets = decodeClientPackets(Buffer.from(bytes));
  assert.deepEqual(packets.map(packet => packet.type), [kind === 1 ? "item_on_object" : "item_on_npc"]);
  return f.connection.dispatch(packets);
}
const coal = { kind: 1, id: 11366, x: 2705, y: 3331 };

/** Two miners at one star, each with a bar; the second only mines. */
async function pair(t) {
  const first = fixture(t);
  const second = h.actor(t, { at: [2705, 3332, 0], done: [], items: [h.core.ItemIdentifiers.RUNE_PICKAXE] });
  h.ticks(second, 4);
  second.player.getSkillManager().setLevel(h.core.Skill.MINING, 70);
  first.player.getInventory().adds(h.core.ItemIdentifiers.BRONZE_BAR, 1);
  await start(first);
  await start(second);
  h.ticks(first, 2);
  return [first, second];
}

for (const [name, target] of Object.entries({
  "the coal rock beside it": () => coal,
  "a Man beside it": f => ({ kind: 0, id: h.spawn(f, h.core.NpcIdentifiers.MAN_5, [2706, 3332, 0]).getIndex() }),
})) for (const [client, use] of [["browser", useBar], ["native client", useBarNative]]) {
  test(`an item used on ${name} (${client}) ends this player's mining only`, async t => {
    const [first, second] = await pair(t), { player } = first;
    const other = Mining.sessions.get(second.player);
    const xp = () => player.getSkillManager().getExperience(h.core.Skill.MINING);
    await use(first, target(first));
    h.ticks(first, 2);
    assert.ok(first.messages.some(m => m.text === "Nothing interesting happens."), JSON.stringify(first.messages));
    assert.equal(Mining.sessions.has(player), false);
    assert.equal(Mining.sessions.get(second.player), other);
    const before = xp(), swings = swingCount(first);
    h.ticks(first, 12);
    assert.equal(xp(), before);
    assert.equal(swingCount(first), swings);
    assert.equal(first.animations.some(a => a.id === RESET), false);
  });
}

for (const [name, use] of Object.entries({
  "a rock that is no longer there": f => useBar(f, { ...coal, id: 11364 }),
  "an NPC that is gone": f => useBar(f, { kind: 0, id: 9999 }),
  "the star itself": f => useBar(f, { kind: 1, id: mine.id, x: site.x, y: site.y }),
  "the rock, but it is no longer in its slot": f => useBar(f, coal, h.core.ItemIdentifiers.IRON_BAR),
})) {
  test(`an item used on ${name} does not end the mining`, async t => {
    const f = fixture(t);
    f.player.getInventory().adds(h.core.ItemIdentifiers.BRONZE_BAR, 1);
    await start(f);
    h.ticks(f, 2);
    await use(f);
    await minesOn(f);
  });
}

test("an item used on a rock out of reach does not end the mining", async t => {
  const f = fixture(t), { player } = f;
  player.getInventory().adds(h.core.ItemIdentifiers.BRONZE_BAR, 1);
  await start(f);
  h.ticks(f, 2);
  player.getTimers().extendOrRegister(h.core.TimerKey.FREEZE, 20); // no walk there, so the use never runs
  await useBar(f, { ...coal, x: 2708, y: 3333 });
  h.ticks(f, 2);
  assert.ok(f.messages.some(m => m.text === "I can't reach that!"), JSON.stringify(f.messages));
  assert.equal(f.messages.some(m => m.text === "Nothing interesting happens."), false);
  await minesOn(f);
});

test("a use that runs and fails on a full pack ends the mining", async t => {
  const f = fixture(t), full = "You don't have enough inventory space.";
  f.player.getInventory().adds(h.core.ItemIdentifiers.BRONZE_BAR, 1);
  t.mock.method(h.PM, "emitItemOnObject", ({ player }) => {
    player.sendMessage(full);
    return true;
  });
  await start(f);
  h.ticks(f, 2);
  await useBar(f, coal);
  h.ticks(f, 2);
  assert.ok(f.messages.some(m => m.text === full));
  assert.equal(Mining.sessions.has(f.player), false);
});

for (const [name, options, text] of [
  ["a level too low", { level: 69 }, "You need a Mining level of 70 to mine this star."],
  ["no pickaxe", { equipped: false }, "You need a pickaxe to mine this star. You do not have a pickaxe which you have the Mining level to use."],
  ["neither", { level: 1, equipped: false }, "You need a pickaxe to mine this star. You do not have a pickaxe which you have the Mining level to use."],
]) {
  test(`${name}: the refusal is the transcript's message box, and nothing starts`, async t => {
    const f = fixture(t, options);
    const messages = f.messages.length;
    await f.connection.dispatch([mine]);
    h.ticks(f, 2);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["StatementDialogue", text]);
    assert.deepEqual(f.messages.slice(messages).map(m => [m.type, m.text]), [[h.core.ChatType.MESBOX, text]]);
    assert.equal(Mining.sessions.size, 0);
    assert.equal(f.animations.length, 0);
  });
}

test("mining goes on under an amount prompt and leaves its answer alone", async t => {
  const f = fixture(t), p = f.player;
  await start(f);
  const answer = () => {};
  p.setEnteredAmountAction(answer);
  p.getPacketSender().sendEnterAmountPrompt("Quantity");
  await minesOn(f);
  assert.equal(p.getEnteredAmountAction(), answer);
});

const cap = 2_147_483_647;
for (const [name, amount, bonus, extra] of [
  ["a capped dust stack", cap, 0, 0],
  ["one space for double discovery dust", cap - 1, 300, 0],
  ["a points modifier exceeding stack capacity", cap - 2, 300, 1],
]) {
  test(`${name} stops mining without a partial award`, async t => {
    const f = fixture(t), p = f.player, inv = p.getInventory();
    await start(f);
    h.tick(f);
    inv.adds(h.core.ItemIdentifiers.STARDUST, amount);
    Common.setBonusDust(p, bonus);
    const xp = p.getSkillManager().getExperience(h.core.Skill.MINING);
    const progress = world.star.percentTicks;
    const emit = Common.api.emitCustomEvent.bind(Common.api);
    const events = [];
    t.mock.method(Common.api, "emitCustomEvent", (name, payload) => {
      if (name === "minigame:points") payload.points += extra;
      events.push(name);
      return emit(name, payload);
    });
    Mining.sessions.get(p).nextAttemptTick = 0;
    Mining.tick(() => 0.1);
    assert.equal(Mining.sessions.has(p), false);
    assert.equal(events.includes("minigame:points"), extra > 0);
    if (!extra) assert.equal(world.star.percentTicks, progress);
    assert.equal(inv.getAmount(h.core.ItemIdentifiers.STARDUST), amount);
    assert.equal(Common.bonusDust(p), bonus);
    assert.equal(p.getSkillManager().getExperience(h.core.Skill.MINING), xp);
    for (const event of ["mining:count-ore", "mining:success", "shooting-stars:mined"]) {
      assert.equal(events.includes(event), false);
    }
  });
}

test("a full pack accepts the last two dust, then stops at the cap", async t => {
  const f = fixture(t), p = f.player, inv = p.getInventory();
  inv.adds(h.core.ItemIdentifiers.STARDUST, cap - 2);
  inv.adds(h.core.ItemIdentifiers.BRONZE_PICKAXE, inv.getFreeSlots());
  assert.ok(inv.isFull());
  Common.setBonusDust(p, 300);
  await start(f);
  h.tick(f);
  Mining.sessions.get(p).nextAttemptTick = 0;
  Mining.tick(() => 0.1);
  assert.equal(inv.getAmount(h.core.ItemIdentifiers.STARDUST), cap);
  assert.equal(Common.bonusDust(p), 299);
  Mining.tick(() => 0.1);
  assert.equal(Mining.sessions.has(p), false);
});

test("a cancelled approach cannot discover a star", async t => {
  const f = fixture(t, { discovered: false });
  f.player.setLocation(new h.core.Location(2698, 3332, 0));
  await f.connection.dispatch([mine]);
  h.tick(f);
  assert.ok(f.player.getMovementQueue().size() > 0);
  await f.connection.dispatch([{ type: "move", worldX: 2698, worldY: 3332, modifierFlags: 0, run: false }]);
  h.ticks(f, 12);
  assert.equal(world.star.discoveredBy, null);
  assert.equal(Common.bonusDust(f.player), 0);
});

test("a paused miner and an active miner share one clock, then only the paused miner remains", async t => {
  const first = fixture(t);
  const second = h.actor(t, { at: [2705, 3332, 0], done: [], items: [h.core.ItemIdentifiers.RUNE_PICKAXE] });
  h.ticks(second, 4);
  second.player.getSkillManager().setLevel(h.core.Skill.MINING, 70);
  await start(first);
  await start(second);
  first.player.getPacketSender().setBusyModal(true);
  const progress = world.star.percent;
  h.ticks(first, DATA.layerPercentTicks);
  assert.equal(world.star.percent, progress + 1);
  second.player.moveTo(second.player.getLocation());
  h.ticks(first, DATA.layerPercentTicks);
  assert.equal(world.star.percent, progress + 1);
  assert.equal(Mining.sessions.has(first.player), true);
  assert.equal(Mining.sessions.has(second.player), false);
});

test("a server stop that is called off leaves the mining and the star's clock going", async t => {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const f = fixture(t), p = f.player;
  const xp = () => p.getSkillManager().getExperience(h.core.Skill.MINING), before = xp();
  await start(f);
  h.ticks(f, 2);
  const star = world.star, tick = world.tick, session = Mining.sessions.get(p);
  const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  const logged = t.mock.method(console, "error", () => {});
  await Server.gracefulShutdown("test");
  logged.mock.restore();
  refused.mock.restore();
  assert.equal(refused.mock.callCount(), 1);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(Mining.sessions.get(p), session);
  await minesOn(f);
  assert.equal(world.star, star);
  assert.equal(world.tick, tick + 7);
  assert.equal(xp() - before, p.getInventory().getAmount(h.core.ItemIdentifiers.STARDUST) * DATA.mining.xp);
});

test("the star stands still during the save, a called-off stop keeps one world clock, teardown removes the star and its miner", async t => {
  const f = fixture(t);
  await start(f);
  const star = world.star, npc = star.headbarNpc;
  const shutdown = h.PM.serverShutdownHooks.find(hook => hook.pluginName === "ShootingStars");
  const startup = h.PM.serverStartupHooks.find(hook => hook.pluginName === "ShootingStars");
  assert.ok(shutdown && startup);
  const saving = t.mock.method(h.core.Server, "isShuttingDown", () => true);
  shutdown.handler({});
  const tick = world.tick;
  h.tick(f);
  assert.equal(world.tick, tick);
  assert.equal(Mining.sessions.has(f.player), true);
  saving.mock.restore();
  shutdown.handler({ stopCalledOff: true });
  startup.handler({});
  h.tick(f);
  assert.equal(world.tick, tick + 1);
  assert.equal(world.star, star);
  assert.equal(Mining.sessions.has(f.player), true);
  shutdown.handler({});
  assert.equal(Mining.sessions.size, 0);
  h.tick(f);
  assert.equal(world.tick, tick + 1);
  assert.equal(world.star, null);
  assert.equal(star.object, null);
  assert.equal(star.headbarNpc, null);
  assert.ok(!npc.isRegistered() || h.core.World.getRemoveNPCQueue().includes(npc));
  startup.handler({});
  h.tick(f);
  assert.equal(world.tick, tick + 2);
  assert.equal(world.star, null);
});

test("an item that may not be used, clicked on the rock beside the star, does not end the mining", async t => {
  const f = fixture(t), { MAGIC_LOGS } = h.core.ItemIdentifiers;
  const { refuseItem } = require("../plugins/modes/FreeToPlay.plugin.js"), emit = h.PM.emitCanUseItem;
  // A free-to-play world's answer for a members' item (FreeToPlay.plugin.js, blockItemUse).
  t.mock.method(h.PM, "emitCanUseItem", function (player, itemId, ...rest) {
    if (itemId !== MAGIC_LOGS) return emit.call(this, player, itemId, ...rest);
    refuseItem(player);
    return false;
  });
  f.player.getInventory().adds(MAGIC_LOGS, 1);
  await start(f);
  h.ticks(f, 2);
  const slot = f.player.getInventory().getSlotForItemId(MAGIC_LOGS), short = value => [value >> 8, value & 255];
  const body = [...short(slot), ...short(MAGIC_LOGS), 1, ...short(coal.id), 1, ...short(coal.x), ...short(coal.y), 0];
  await f.connection.dispatch(decodeClientPackets(Buffer.from([241, body.length, ...body])));
  h.tick(f);
  assert.ok(f.messages.some(m => m.text === "To use this item please login to a members' server."), "refused");
  await minesOn(f);
});

test("Varrock t4999-5003: a walk away from the star sends no animation reset", async t => {
  const f = fixture(t);
  t.mock.method(Math, "random", () => 0.99);
  await start(f);
  h.ticks(f, 4);
  const from = f.tick;
  await f.connection.dispatch([{ type: "move", worldX: 2707, worldY: 3331, modifierFlags: 0, run: false }]); // t5001
  h.ticks(f, 4);
  assert.equal(Mining.sessions.has(f.player), false);
  assert.deepEqual(animationsSince(f, from + 1).filter(([, id]) => id === RESET), []);
});
