// Run after `yarn build`: node --test tests/master-clue-mage.test.cjs
// The Brassican Mage of a master dig as normal-world recordings show it (rsprox 1034, 3929, 3931); its line "Die deliciously!"
// is in 1768, a Leagues world, as the maintainers read it. Real packets, every plugin loaded, the mage's own combat turn.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

// A clue of rsprox 3931: "02 degrees 09 minutes south, 06 degrees 58 minutes west".
const DIG = [2217, 3092, 0];
const LINES = ["Vegetate!", "Grow up or leave.", "Rest in cabbage!", "Die deliciously!"];
// North-east of Slepe: free tiles in sight that no path leads to.
const CUT_OFF_DIG = [3769, 3383, 0];
const EMOTES = (216 << 16) | 2;
const THROW = 385, CABBAGE = 772, THROW_SOUND = 2708, PUFF_SOUND = 1930, PROJECTILES = 84;
let core, I, C, Runtime, Mage, master, hard, key, step;

before(async () => {
  await h.setup([[DIG[0], DIG[1]]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  C = core.CacheDefinitions;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Mage = require("../plugins/treasuretrails/trails/Mage.TreasureTrails");
  ({ master, hard } = Object.fromEntries(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName));
  key = Runtime.metaKey(master);
  step = Runtime.data(master).steps.find((entry) => entry.family === "coordinate" && entry.location.x === DIG[0] && entry.location.y === DIG[1]);
});
after(() => h.teardown());

function actor(t, { target = step, state = {}, completed = 1, tier = master } = {}) {
  const f = h.actor(t, { at: [target.location.x, target.location.y, target.location.z] });
  f.player.getInventory().setItem(0, new core.Item(tier === master ? I.CLUE_SCROLL_MASTER_ : target.itemId, 1).setMetaValue(Runtime.metaKey(tier),
    { version: 1, token: "mage", revision: 0, completed, length: 6, row: tier === master ? step.row : target.row, ...state }));
  f.player.getInventory().setItem(1, new core.Item(I.SPADE, 1));
  for (const skill of core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 99).setCurrentLevel(skill, 99, false);
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendAreaSound", "sendProjectile", "sendEntityHint", "clearHintArrow", "sendVarbit", "sendConfig", "sendGraphic"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ name, args }); return original(...args); };
  }
  h.ticks(f, 5);
  f.sent.length = 0;
  return f;
}
const apart = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
/** One tick with the mage's own turn and the player's hit queue, which the harness leaves out. */
function turn(f, npc) {
  npc.setNeedsPlacement(false);
  f.player.setNeedsPlacement(false);
  h.tick(f);
  npc.process();
  f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
}
const dig = (f) => h.dispatch(f, { type: "inventory_action", slot: 1, itemId: I.SPADE, widgetId: 3214, option: "Dig" });
const mages = () => core.World.getNpcs().filter?.((npc) => npc?.getId() === core.NpcIdentifiers.BRASSICAN_MAGE) ??
  [...core.World.getNpcs()].filter((npc) => npc?.getId() === core.NpcIdentifiers.BRASSICAN_MAGE);
const mage = (f) => mages().find((npc) => npc.getOwner?.() === f.player);
const state = (f) => f.player.getInventory().getItems()[0].getMetaValue(key);
const named = (f, name) => f.sent.filter((entry) => entry.name === name);

/** One dig, with what the mage called out. */
async function summon(f) {
  const shouts = [];
  const chat = core.NPC.prototype.forceChat;
  core.NPC.prototype.forceChat = function (text) { shouts.push(text); return chat.call(this, text); };
  try { await dig(f); } finally { core.NPC.prototype.forceChat = chat; }
  const npc = mage(f);
  assert.ok(npc, "the dig summons the mage");
  f.t.after(() => core.World.getNpcs().remove(npc));
  return { npc, shouts };
}

test("a master dig's mage calls out a line and comes with no puff and no arrow (1034 tick 3764, 3929 tick 1153)", async (t) => {
  const heard = new Set();
  for (let i = 0; i < 80 && heard.size < LINES.length; i++) {
    const f = actor(t);
    const { npc, shouts } = await summon(f);
    assert.equal(shouts.length, 1);
    assert.ok(LINES.includes(shouts[0]), shouts[0]);
    heard.add(shouts[0]);
    const varp = C.getVarpId("cluehelper_npc_id");
    assert.deepEqual(named(f, "sendConfig").filter(({ args }) => args[0] === varp).map(({ args }) => args[1]), [(npc.getId() << 16) | npc.getIndex()]);
    assert.deepEqual(named(f, "sendGraphic"), []);
    assert.deepEqual(named(f, "sendAreaSound").filter(({ args }) => args[0] === PUFF_SOUND), []);
    assert.deepEqual([...named(f, "sendEntityHint"), ...named(f, "clearHintArrow")], []);
    assert.deepEqual(named(f, "sendVarbit").filter(({ args }) => args[0] === C.getVarbitId("current_hint_arrow")), []);

    // Its death leaves the varp and gives the dig its clue.
    f.sent.length = 0;
    npc.setHitpoints(0);
    h.PM.emitNpcDeath({ npc, killer: f.player });
    assert.equal(state(f).defeated, true);
    assert.deepEqual(named(f, "sendConfig").filter(({ args }) => args[0] === varp), []);
    await dig(f);
    assert.equal(state(f).completed, 2);
  }
  assert.deepEqual([...heard].sort(), [...LINES].sort());
});

test("the strange device's mage is the same one (1034 tick 3764, 3929 tick 1153)", async (t) => {
  const target = Runtime.data(master).steps.find((entry) => entry.family === "hotcold" && entry.encounter?.npcIds.includes(core.NpcIdentifiers.BRASSICAN_MAGE));
  core.RegionManager.loadMapFiles(target.location.x, target.location.y);
  const jorral = Runtime.data(master).steps.find((entry) => entry.key === "cluehelper_cryptic_master_jorral");
  const f = actor(t, { target, state: { row: jorral.row, hotcold: target.row } });
  const { shouts } = await summon(f);
  assert.ok(LINES.includes(shouts[0]), shouts[0]);
  assert.deepEqual([...named(f, "sendGraphic"), ...named(f, "sendEntityHint")], []);
});

test("it throws a cabbage every 3 ticks; block and hitsplat follow the cabbage's flight (1034 ticks 3662-3744)", async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  const method = core.CombatFactory.getMethod(npc);
  assert.equal(method.attackSpeed(npc), 3);
  assert.equal(method.attackDistance(npc), 10);
  const throws = [];
  npc.performAnimation = (animation) => throws.push(animation.getId());
  // [tiles away, landing cycle, ticks to the hitsplat], as recorded.
  for (const [tiles, cycle, ticks] of [[1, 51, 1], [2, 56, 1], [3, 61, 2], [4, 66, 2], [5, 71, 2], [8, 86, 2], [10, 96, 3]]) {
    npc.setLocation(new core.Location(DIG[0] + tiles, DIG[1], 0));
    f.sent.length = 0; throws.length = 0;
    const blocks = [];
    const animate = f.player.performAnimation;
    f.player.performAnimation = (animation) => blocks.push([animation.getId(), animation.getDelay()]);
    method.start(npc, f.player);
    const [hit] = method.hits(npc, f.player);
    f.player.performAnimation = animate;
    assert.deepEqual(throws, [THROW]);
    const [shot] = named(f, "sendProjectile");
    assert.ok(shot, "the cabbage is sent");
    assert.ok(shot.args.flat().includes(CABBAGE), JSON.stringify(shot.args.filter((arg) => typeof arg === "number")));
    assert.ok(shot.args.includes(cycle), `${tiles} tiles: lands at ${cycle}`);
    assert.deepEqual(blocks, [[f.player.getBlockAnim(), cycle]]);
    assert.equal(hit.getDelay(), ticks, `${tiles} tiles`);
    const sound = named(f, "sendAreaSound").filter(({ args }) => args[0] === THROW_SOUND);
    assert.deepEqual(sound.map(({ args }) => args.slice(1, 4)), [[DIG[0] + tiles, DIG[1], 0]]);
    assert.ok(hit.getTotalDamage() <= 16);
  }
});

test("the client gets the recorded cabbage and empty graphic (1034 ticks 3662-3744)", async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  const frames = [], graphics = [];
  session.sendClientPacket = (packet) => { frames.push(Buffer.from(packet)); return send(packet); };
  const graphic = npc.performGraphic.bind(npc);
  npc.performGraphic = (value) => { graphics.push([value.getId(), value.getHeight()]); return graphic(value); };
  for (const tiles of [2, 5, 10]) {
    npc.setLocation(new core.Location(DIG[0] + tiles, DIG[1], 0));
    frames.length = graphics.length = 0;
    core.CombatFactory.getMethod(npc).start(npc, f.player);
    const shots = frames.filter((frame) => frame[0] === PROJECTILES).map((frame) => frame.subarray(5));
    assert.equal(shots.length, 1);
    const [shot] = shots;
    assert.deepEqual({ id: shot.readUInt16BE(0), from: shot.readUInt16BE(7), to: shot.readUInt16BE(14), angle: shot[16],
      progress: shot.readUInt16BE(17), launch: shot.readUInt16BE(19), lands: shot.readUInt16BE(21) },
    { id: CABBAGE, from: 163, to: 146, angle: 15, progress: 11, launch: 41, lands: 46 + 5 * tiles });
    assert.deepEqual(graphics, [[-1, 96]]);
  }
});

test("Protect from Magic does not stop it (Wiki; no public recording)", async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  assert.equal(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
  const damage = [];
  for (let i = 0; i < 200; i++) {
    f.player.setHitpoints(99);
    turn(f, npc);
    if (f.player.getHitpoints() < 99) damage.push(99 - f.player.getHitpoints());
  }
  assert.equal(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
  assert.ok(damage.length > 0, "cabbages still hurt");
  assert.ok(Math.max(...damage) <= 16);
});

test("it appears up to 5 tiles away on a free tile that sees the player", async (t) => {
  const f = actor(t);
  const region = core.RegionManager;
  const at = f.player.getLocation(), seen = new Set();
  for (let i = 0; i < 400; i++) {
    const tile = Mage.spawnTile(f.player, region);
    const away = apart(tile, at);
    assert.ok(away >= 1 && away <= 5, `${away}`);
    assert.equal(region.blocked(tile, null), false);
    assert.equal(region.canProjectileAttackReturn(tile, at, 1, null), true);
    seen.add(away);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5]);
  assert.equal(Mage.spawnTile(f.player, { blocked: () => true }), null, "none free: beside the player as before");
  assert.equal(Mage.spawnTile(f.player, { blocked: () => false, canMovestart: () => false }), null, "nor any the player can walk to");
  const { npc } = await summon(f);
  assert.ok(apart(npc.getLocation(), at) <= 5, "and a dig uses it");
});

test("it appears only where the player can walk to (the strange device's spot 3769, 3383)", async (t) => {
  const [x, y] = CUT_OFF_DIG, region = core.RegionManager;
  region.loadMapFiles(x, y);
  const target = Runtime.data(master).steps.find((entry) => entry.family === "hotcold" && entry.location.x === x && entry.location.y === y);
  const jorral = Runtime.data(master).steps.find((entry) => entry.key === "cluehelper_cryptic_master_jorral");
  const f = actor(t, { target, state: { row: jorral.row, hotcold: target.row } });
  const at = f.player.getLocation().clone();
  // The game's own route finder, as a click uses it.
  const walks = (tile) => core.PathFinder.calculateRouteToAny(f.player, [tile]) > 0;
  let cutOff = 0, reachable = 0;
  for (let dx = -5; dx <= 5; dx++) for (let dy = -5; dy <= 5; dy++) {
    const tile = new core.Location(x + dx, y + dy, 0);
    if (tile.equals(at) || region.blocked(tile, null) || !region.canProjectileAttackReturn(tile, at, 1, null)) continue;
    if (walks(tile)) reachable++; else cutOff++;
  }
  assert.ok(cutOff > 0 && reachable > 0, `${cutOff} of ${cutOff + reachable} free tiles in sight have no way there`);
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const tile = Mage.spawnTile(f.player, region, () => i / 200);
    assert.ok(walks(tile), `${tile.getX()}, ${tile.getY()}`);
    seen.add(`${tile.getX()},${tile.getY()}`);
  }
  assert.equal(seen.size, reachable, "and every one of those can be picked");
  for (let i = 0; i < 30; i++) {
    const { npc } = await summon(f);
    const spot = npc.getLocation().clone();
    f.player.getCombat().reset();
    f.player.setLocation(at.clone());
    assert.ok(walks(spot), `dig ${i}: ${spot.getX()}, ${spot.getY()}`);
    f.player.getMovementQueue().reset();
    npc.getCombat().reset(); // the next dig replaces it
  }
});

const walkTo = (f, tiles) => f.player.setLocation(new core.Location(DIG[0] + tiles, DIG[1], 0));

test("it stays with the player 14 tiles from the dig and is gone the tick after 15 or more (1034 tick 3744, 3929 tick 1142)", async (t) => {
  for (const [far, gone] of [[14, false], [15, true], [16, true]]) {
    const f = actor(t);
    const { npc } = await summon(f);
    walkTo(f, far);
    assert.equal(npc.isRegistered(), true);
    h.tick(f);
    assert.equal(npc.isRegistered(), !gone, `${far} tiles`);
    if (!gone) continue;
    const varp = C.getVarpId("cluehelper_npc_id");
    assert.equal(named(f, "sendConfig").filter(({ args }) => args[0] === varp).length, 1, "the varp stays");
    walkTo(f, 0);
    const next = (await summon(f)).npc;
    assert.notEqual(next, npc);
    h.ticks(f, 5);
    assert.equal(next.isRegistered(), true, "the first one's watch does not send the second away");
  }
});

test("another floor sends it away too", async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  f.player.setLocation(new core.Location(DIG[0], DIG[1], 1));
  h.tick(f);
  assert.equal(npc.isRegistered(), false);
});

/** A cabbage thrown from ten tiles (3 ticks), then the player steps over the limit. Returns the splats of the next 6 ticks. */
async function leaveWithCabbage(t, act = () => {}, step = 1) {
  const f = actor(t);
  const { npc } = await summon(f);
  h.ticks(f, 1);
  walkTo(f, 15 - step);
  h.tick(f);
  assert.equal(npc.isRegistered(), true);
  f.player.getCombat().getHitQueue().clearIncoming();
  npc.setLocation(new core.Location(DIG[0] + 5 - step, DIG[1], 0));
  npc.setNeedsPlacement(false);
  f.sent.length = 0;
  npc.process();
  assert.equal(named(f, "sendProjectile").length, 1, "its own turn throws");
  const start = f.tick, splats = [];
  const add = f.player.addTickHit.bind(f.player);
  f.player.addTickHit = (damage) => { splats.push(f.tick - start); return add(damage); };
  walkTo(f, 15);
  for (let i = 0; i < 6; i++) {
    h.tick(f);
    if (i === 0) { assert.equal(npc.isRegistered(), false); act(f); }
    f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
  return { f, npc, splats };
}

test("a cabbage in the air when it leaves still lands once, on its tick (3929 tick 1142)", async (t) => {
  const { f, npc, splats } = await leaveWithCabbage(t);
  assert.deepEqual(splats, [3]);
  assert.notEqual(f.player.getCombat().getTarget(), npc, "no retaliation against an NPC that is gone");
});

// Player and mage by tick as recorded, from the tile dug on; the tick it is gone, and whether it throws then.
for (const [name, dug, mageAt, path, throws, splats] of [
  ["1034 ticks 3741-3747", [2799, 3670], [2804, 3676], [[2807, 3682], [2807, 3684], [2807, 3686]], 1, [3]],
  ["3929 ticks 1139-1142", [1488, 3881], [1491, 3877], [[1501, 3872], [1502, 3872], [1504, 3872]], 0, []],
]) test(`the recorded walk away: ${name}`, async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  h.tick(f);
  const place = (mobile, [x, y]) => mobile.setLocation(new core.Location(DIG[0] + x - dug[0], DIG[1] + y - dug[1], 0));
  for (const tile of path) {
    assert.equal(npc.isRegistered(), true, `still there before ${tile}`);
    place(f.player, tile);
    if (tile === path.at(-1)) break;
    h.tick(f);
  }
  npc.setNeedsPlacement(false);
  place(npc, mageAt);
  f.player.getCombat().getHitQueue().clearIncoming();
  f.sent.length = 0;
  const landed = [], add = f.player.addTickHit.bind(f.player);
  const start = f.tick + 1;
  f.player.addTickHit = (damage) => { landed.push(f.tick - start); return add(damage); };
  for (let i = 0; i < 6; i++) {
    h.tick(f);
    assert.equal(npc.isRegistered(), false, "gone the tick after 16 tiles");
    f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
  assert.equal(named(f, "sendProjectile").length, throws);
  assert.deepEqual(landed, splats);
});

test("a teleport, a death or a logout before the landing drops it", async (t) => {
  for (const [name, act] of Object.entries({
    teleport: (f) => f.player.moveTo(new core.Location(DIG[0] + 200, DIG[1], 0)),
    death: (f) => f.player.getCombat().getHitQueue().clearIncoming(),
    logout: (f) => core.World.getPlayers().remove(f.player),
  })) assert.deepEqual((await leaveWithCabbage(t, act)).splats, [], name);
  assert.deepEqual((await leaveWithCabbage(t, undefined, 10)).splats, [], "teleported over the limit");
});

test("a mage that lost its target is summoned again; two digs at once summon one", async (t) => {
  const f = actor(t);
  const first = (await summon(f)).npc;
  await dig(f);
  assert.equal(mage(f), first, "still fighting: the same one");
  first.getCombat().reset();
  assert.notEqual(first.getCombat().getTarget(), f.player);
  await dig(f);
  assert.equal(first.isRegistered(), false);
  const second = mage(f);
  assert.ok(second && second !== first);
  t.after(() => core.World.getNpcs().remove(second));

  const g = actor(t);
  const packet = { type: "inventory_action", slot: 1, itemId: I.SPADE, widgetId: 3214, option: "Dig" };
  await g.connection.dispatch([packet, packet]);
  h.ticks(g, 3);
  const all = mages().filter((npc) => npc.getOwner?.() === g.player);
  for (const npc of all) t.after(() => core.World.getNpcs().remove(npc));
  assert.equal(all.length, 1);
});

test("in its own combat turns it keeps throwing every 3 ticks and its hits show on the player", async (t) => {
  const f = actor(t);
  const { npc } = await summon(f);
  f.player.setNeedsPlacement(false);
  const thrown = [], hits = [], appeared = f.tick;
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { if (animation.getId() === THROW) thrown.push(f.tick); return animate(animation); };
  const combat = f.player.getCombat();
  let hitpoints = f.player.getHitpoints();
  for (let i = 0; i < 90; i++) {
    h.tick(f);
    npc.process();
    combat.getHitQueue().process(core.World.getProcessCycle());
    if (f.player.getHitpoints() < hitpoints) hits.push(hitpoints - f.player.getHitpoints());
    f.player.setHitpoints(99);
    hitpoints = 99;
  }
  assert.equal(thrown[0] - appeared, 1, "first throw the tick after it appears (1034 tick 3765, 3929 tick 1154)");
  assert.ok(thrown.length >= 25, `throws: ${thrown.length}`);
  assert.deepEqual([...new Set(thrown.slice(1).map((tick, index) => tick - thrown[index]))], [3]);
  assert.ok(hits.length > 0, "some land");
  assert.ok(Math.max(...hits) <= 16, `${hits}`);
});

test("left alone it is gone with its player, and the next dig summons another", async (t) => {
  const f = actor(t);
  const first = (await summon(f)).npc;
  await dig(f);
  assert.equal(mages().filter((npc) => npc.getOwner?.() === f.player).length, 1, "no second one while it lives");
  h.PM.emitPlayerDeath({ player: f.player });
  h.tick(f);
  assert.equal(first.isRegistered(), false);
  const second = (await summon(f)).npc;
  assert.notEqual(second, first);
});

/** Kills `npc` as the player's last hit does; its death ends some ticks later. */
function kill(f, npc) {
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  assert.equal(npc.isRegistered(), true, "still dying");
}
const owned = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
/** Indexes, not the NPCs: a failed comparison of those prints the whole world and runs out of memory. */
const indexes = (f, id) => owned(f).filter((npc) => npc.getId() === id).map((npc) => npc.getIndex());

/** Repeats what brought the fight `wait` ticks after the kill, until the death ends: no second NPC, and the kill counts. */
async function againWhileDying(f, npc, again, wait, tier) {
  kill(f, npc);
  h.ticks(f, wait);
  assert.equal(npc.isRegistered(), true, `dying after ${wait} ticks`);
  await again();
  assert.deepEqual(indexes(f, npc.getId()), [npc.getIndex()], `${wait} ticks after the kill`);
  // The world takes it out at the end of its death; the harness leaves that queue alone.
  const queue = core.World.getRemoveNPCQueue();
  for (let i = 0; i < 20 && !queue.includes(npc); i++) h.tick(f);
  assert.ok(queue.includes(npc), "the death ends");
  core.World.getNpcs().remove(queue.splice(queue.indexOf(npc), 1)[0]);
  assert.equal(f.player.getInventory().getItems()[0].getMetaValue(Runtime.metaKey(tier)).defeated, true, `the kill counts, ${wait}`);
}

test("a dig on the killing tick or the next one keeps the kill and brings no second mage", async (t) => {
  for (const wait of [0, 1]) {
    const f = actor(t);
    const { npc } = await summon(f);
    await againWhileDying(f, npc, () => dig(f), wait, master);
    await dig(f);
    assert.equal(state(f).completed, 2, "the next dig gives the clue");
    assert.equal(owned(f).length, 0);
  }
});

test("the same for the wizard a hard clue's dig brings", async (t) => {
  const target = Runtime.data(hard).steps.find((entry) => entry.family === "coordinate" && entry.encounter);
  core.RegionManager.loadMapFiles(target.location.x, target.location.y);
  for (const wait of [0, 1]) {
    const f = actor(t, { target, tier: hard });
    await dig(f);
    const [npc] = owned(f);
    assert.equal(npc?.getId(), target.encounter.npcIds[0]);
    await againWhileDying(f, npc, () => dig(f), wait, hard);
  }
});

test("the same for a hard clue's double agent and its emote; its fight is otherwise as it was", async (t) => {
  const target = Runtime.data(hard).steps.find((entry) => entry.family === "emote" && entry.encounter &&
    entry.equipment.length && entry.equipment.every((requirement) => requirement.anyOf));
  core.RegionManager.loadMapFiles(target.location.x, target.location.y);
  for (const wait of [0, 1]) {
    const f = actor(t, { target, tier: hard });
    for (const { anyOf: [id] } of target.equipment) f.player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id));
    const perform = () => h.dispatch(f, { type: "widget_action", widgetId: EMOTES, groupId: 216, childId: 2, slot: target.emotes[0], buttonNum: 1, opId: 1, itemId: -1 });
    const agents = () => owned(f).filter((npc) => npc.getId() === target.encounter.npcIds[0]);
    const cleared = () => perform().then(() => h.ticks(f, 6));
    await cleared();
    const [first] = agents();
    assert.ok(first, "the emote brings the agent");
    first.getCombat().reset();
    await cleared();
    assert.deepEqual(indexes(f, first.getId()), [first.getIndex()], "alive, the same one stays, target or not");
    core.World.getNpcs().remove(first);
    await cleared();
    const [npc] = agents();
    assert.ok(npc && npc !== first, "gone, the emote brings another");
    await againWhileDying(f, npc, perform, wait, hard);
    const uri = owned(f);
    for (const other of uri) t.after(() => core.World.getNpcs().remove(other));
    assert.deepEqual(uri.map((other) => other.getId()), [Runtime.data(hard).uri], "then Uri comes");
  }
});
