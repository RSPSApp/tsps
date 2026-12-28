// Run after `yarn build`: node --test tests/tale-of-the-righteous-prison.test.cjs
//
// The Tower of Magic prison, as five public rsprox.com recordings on normal
// worlds (revision 243) show it (docs/quests/tale-of-the-righteous/README.md):
// 44d8e050 ticks 674-795, 4bbd86b7 ticks 9532-9662, 2cb95ba6 ticks 949-1081,
// 4489e72b ticks 2081-2180, 6a25e3c8 ticks 13153-13276. Real packets, every
// plugin; what the player's client is sent and what stands in the prison.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeTileSpotAnim, encodeSound, encodeProjectiles } = require("../dist/net/protocol/ClientProtocol");

const VARBIT_STAGE = 6358;
const BUSY_VARBIT = 12393;
const DEVICE = 7598;
const SKELETON = 31962;
const NOTE_SKELETON = 41422;
const PORTAL = 31961;
const DUSTY_NOTE = 25706;
const WHITE_CRYSTAL = 31960;
const LANDING = [1588, 10199, 0];
const ARCHIVE = [1552, 10221];
const PUSH_ANIMATION = 2572; // garden_statue_push
const SCRAPE = encodeSound(1396, { loops: 1, delay: 20 }); // pyramid_scrape, delayed 20 cycles
// The projectiles packet: its opcode, then a size header, then a count and 29-byte entries.
const EMPTY_BEAMS = encodeProjectiles([]);
const BEAM_OPCODE = EMPTY_BEAMS[0];
const BEAM_COUNT_AT = EMPTY_BEAMS.length - 2;

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([LANDING], { definitions: true });
  // The server's own turn: tasks, packets, steps, combat and NPCs (the pushed device's placement) in their real order.
  h.tick = (f) => {
    f.tick++;
    h.core.World.process();
  };
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const device = (f) => [...h.core.World.getNpcs()].find((n) => n?.getId() === DEVICE && n.getOwner() === f.player);
const deviceAt = (f) => { const d = device(f); return d ? [d.getLocation().getX(), d.getLocation().getY()] : null; };
const objectAt = (f, x, y) => f.player.getPrivateArea()?.getObjects()
  .find((o) => o.getLocation().getX() === x && o.getLocation().getY() === y) ?? null;
const crystalId = (f, x, y) => objectAt(f, x, y)?.getId() ?? null;
const stageVarbits = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === VARBIT_STAGE).map(({ tick, args }) => [tick, args[1]]);
/** A stage-2 player on the landing, with the session's packets recorded from the start. */
function recorded(t, stage = 2) {
  const f = actor(t, stage, LANDING);
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  return f;
}
const sentTicks = (f, expected) => f.packets.filter(({ packet }) => packet.equals(expected)).map(({ tick }) => tick);
/** Every projectile sent, as [tick, id, source x, source y, target x, target y]. */
function projectiles(f) {
  const out = [];
  for (const { tick, packet } of f.packets) {
    if (packet.length < BEAM_COUNT_AT + 2 || packet[0] !== BEAM_OPCODE) continue;
    for (let i = 0, count = packet.readUInt16BE(BEAM_COUNT_AT); i < count; i++) {
      const o = BEAM_COUNT_AT + 2 + i * 29;
      out.push([tick, packet.readUInt16BE(o), packet.readUInt16BE(o + 2), packet.readUInt16BE(o + 4), packet.readUInt16BE(o + 9), packet.readUInt16BE(o + 11)]);
    }
  }
  return out;
}
const beamTicks = (f, id, sx, sy, tx, ty) => projectiles(f).filter(([, i, a, b, c, d]) => [i, a, b, c, d].join() === [id, sx, sy, tx, ty].join()).map(([tick]) => tick);

function actor(t, stage, tile) {
  const f = h.actor(t, { stage, at: tile, done: ["client_of_kourend"] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const skills = f.player.getSkillManager();
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.DEFENCE, h.core.Skill.RANGED, h.core.Skill.MAGIC, h.core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 99);
    skills.setCurrentLevel(skill, 99, false);
  }
  f.player.setAutoRetaliate(false);
  ticks(f, 3);
  return f;
}

/** Sends a click; returns the tick whose turn reads it (the next one). */
async function clickNpc(f, npc, clickType) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  return f.tick + 1;
}

const tick = (f) => h.tick(f);
const ticks = (f, count) => h.ticks(f, count);

async function push(f) {
  await clickNpc(f, device(f), 1);
  ticks(f, 4);
}

/** Attacks the device until `until()` holds. */
async function attackUntil(f, until, count = 24) {
  await clickNpc(f, device(f), 2);
  for (let i = 0; i < count && !until(); i++) tick(f);
  assert.ok(until() || count <= 10, "the attack landed its beam");
}

/**
 * Attacks until the crystal at `crystal` turns white; asserts that on the swing tick the beam left the device for it
 * with its impact spotanim and area sound, both delayed 60 cycles, and that the crystal turned two ticks later.
 */
async function cleanse(f, [beam, impact, sound], crystal) {
  const [x, y] = crystal;
  const start = f.packets.length;
  let white = null;
  await attackUntil(f, () => (white ??= crystalId(f, x, y) === WHITE_CRYSTAL ? f.tick : null) !== null);
  const attack = { packets: f.packets.slice(start) };
  const [swung] = beamTicks(attack, beam, ...deviceAt(f), x, y);
  assert.ok(swung !== undefined, `beam ${beam} to the crystal at ${crystal}`);
  assert.deepEqual(sentTicks(attack, encodeTileSpotAnim(impact, x, y, 0, 20, 60)).slice(0, 1), [swung], `impact ${impact} on the crystal, delayed 60`);
  assert.deepEqual(sentTicks(attack, encodeSound(sound, { x, y, level: 0, loops: 1, delay: 60, radius: 10 })).slice(0, 1), [swung], `sound ${sound}, delayed 60, range 10`);
  assert.equal(white, swung + 2, "the crystal turns white two ticks after the swing");
  return swung;
}

/** Puts the player on a tile and lets the move settle, so the next click is not reset by it. */
function place(f, x, y) {
  f.player.moveTo(new h.core.Location(x, y, 0));
  ticks(f, 2);
}

/** The player walks from where they stand towards a tile. */
function walkTowards(f, x, y, count = 30) {
  f.player.getMovementQueue().requestWalk(new h.core.Location(x, y, 0), false);
  ticks(f, count);
}

/** From the cell mouth, the player walks north towards the skeleton. */
function walkIntoCell(f) {
  place(f, 1577, 10207);
  walkTowards(f, 1577, 10211);
}

/** Standing beside the device on the side the push must come from, then pushing it that way. */
async function pushDevice(f, side) {
  const [x, y] = deviceAt(f);
  const spots = { west: [x - 1, y + 1], east: [x + 2, y + 1] };
  place(f, ...spots[side]);
  await push(f);
}

function equip(f, slot, id, amount = 1) {
  f.player.getEquipment().setItem(slot, new h.core.Item(id, amount));
}

test("the sealed prison: device, crystals and closed gates stand, and the cell cannot be entered", async (t) => {
  const f = actor(t, 2, LANDING);
  assert.deepEqual(deviceAt(f), [1577, 10199]);
  assert.deepEqual([crystalId(f, 1574, 10196), crystalId(f, 1574, 10203), crystalId(f, 1581, 10203), crystalId(f, 1581, 10196)],
    [31959, 31957, 31958, WHITE_CRYSTAL]);
  assert.deepEqual([objectAt(f, 1577, 10209)?.getId(), objectAt(f, 1578, 10209)?.getId()], [31953, 31954]);
  assert.equal(h.quest().varbitValue(2, f.player), 3);

  walkIntoCell(f);
  assert.ok(at(f)[1] <= 10208, `the closed gates keep the player out of the cell (at ${at(f)})`);

  // The side tiles of the cell mouth carry the map's own prison bars (9544): no way round the gates.
  for (const x of [1576, 1579]) {
    place(f, x, 10207);
    walkTowards(f, x, 10211);
    assert.ok(at(f)[1] <= 10208, `the prison bars keep the player out of the cell's side at x${x} (at ${at(f)})`);
  }
});

test("a push: the shove and its scrape come the tick after the click is read, the device steps the tick after that", async (t) => {
  const f = recorded(t);
  place(f, 1579, 10200);
  const clicked = await clickNpc(f, device(f), 1);
  tick(f);
  assert.deepEqual([deviceAt(f), f.animations.map(({ id }) => id), sentTicks(f, SCRAPE)], [[1577, 10199], [], []], "nothing moves on the tick the click is read");
  // Ours: a second push, read on the shove tick while the first still settles, does nothing (live clicks again only
  // after it settled, t689).
  const again = await clickNpc(f, device(f), 1);
  tick(f);
  assert.deepEqual(deviceAt(f), [1577, 10199], "the device has not stepped yet");
  assert.deepEqual(f.animations.map(({ tick, id }) => [tick - clicked, id]), [[1, PUSH_ANIMATION]], "garden_statue_push the tick after the click (44d8e050 t682)");
  assert.deepEqual(sentTicks(f, SCRAPE), [clicked + 1], "pyramid_scrape, delayed 20 cycles, with the shove");
  tick(f);
  assert.deepEqual(deviceAt(f), [1576, 10199], "the device steps west two ticks after the click (t683)");
  ticks(f, 3);
  assert.deepEqual([deviceAt(f), sentTicks(f, SCRAPE)], [[1576, 10199], [clicked + 1]], `no second shove from the click read at ${again}`);
  // Once settled, a push shoves again.
  place(f, 1578, 10200);
  const next = await clickNpc(f, device(f), 1);
  ticks(f, 3);
  assert.deepEqual([deviceAt(f), sentTicks(f, SCRAPE)], [[1575, 10199], [clicked + 1, next + 1]], "a second push, a tick after its click");
});

test("push, magic, melee and ranged cleanse the crystals in turn and open the gates", async (t) => {
  const f = recorded(t);
  for (let i = 0; i < 3; i++) await pushDevice(f, "east");
  assert.deepEqual(deviceAt(f), [1574, 10199], "pushed to the west end");
  await pushDevice(f, "east");
  assert.deepEqual(deviceAt(f), [1574, 10199], "a fourth push west does nothing");

  // Magic from the north cleanses the yellow (south-west) crystal.
  place(f, 1574, 10201);
  equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.LAVA_BATTLESTAFF);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.AIR_RUNE, 100), false);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.MIND_RUNE, 100), false);
  f.player.getCombat().setAutocastSpell(h.core.CombatSpells.WIND_STRIKE);
  await cleanse(f, [94, 95, 212], [1574, 10196]);
  assert.equal(crystalId(f, 1574, 10196), WHITE_CRYSTAL, "magic cleansed the yellow crystal with waterstrike (44d8e050 t706, white at t708)");

  // Fists from the south do not cleanse the cyan crystal (Wiki); a sword does.
  place(f, 1574, 10198);
  f.player.getCombat().setAutocastSpell(null);
  equip(f, h.core.Equipment.WEAPON_SLOT, -1, 0);
  await attackUntil(f, () => false, 10);
  assert.equal(crystalId(f, 1574, 10203), 31957, "bare fists did not cleanse the cyan crystal");
  place(f, 1574, 10198);
  equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.BRONZE_SHORTSWORD);
  await cleanse(f, [100, 101, 161], [1574, 10203]);
  assert.equal(crystalId(f, 1574, 10203), WHITE_CRYSTAL, "melee cleansed the cyan crystal with firestrike (t714)");

  // Push all the way east, then ranged from the south cleanses the magenta.
  for (let i = 0; i < 6; i++) await pushDevice(f, "west");
  assert.deepEqual(deviceAt(f), [1580, 10199], "pushed to the east end");
  place(f, 1581, 10198);
  equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.MAPLE_SHORTBOW);
  equip(f, h.core.Equipment.AMMUNITION_SLOT, h.core.ItemIdentifiers.BRONZE_ARROW, 100);
  const shot = await cleanse(f, [97, 98, 133], [1581, 10203]);
  assert.equal(crystalId(f, 1581, 10203), WHITE_CRYSTAL, "ranged cleansed the magenta crystal with earthstrike (t770)");

  assert.deepEqual(stageVarbits(f).filter(([, value]) => value === 4).length, 1, "varbit 6358 went to 4 once, as the gates opened");
  assert.equal(h.quest().varbitValue(2, f.player), 4);
  assert.equal(h.stage(f), 2, "the stage itself is unchanged");
  assert.equal(f.player.getAttribute("tale-of-the-righteous:prison-solved"), 1, "the cleansed state is kept");
  assert.deepEqual(stageVarbits(f).at(-1)[1], 4, "and the client's varbit is 4");
  assert.ok(f.messages.some(({ text }) => text === "The cell gates spring open."), "the gates message");
  assert.deepEqual(sentTicks(f, encodeSound(71, { loops: 1, delay: 0 })), [shot + 2], "iron_door_open as the last crystal cleanses (t772)");
  assert.deepEqual([objectAt(f, 1577, 10208)?.getId(), objectAt(f, 1578, 10208)?.getId()], [31955, 31956], "the open gates stand");
  assert.ok(objectAt(f, 1577, 10209) === null, "the closed gates are gone");

  // The cell is open now, and its skeleton gives the writing and the stage.
  walkIntoCell(f);
  assert.ok(at(f)[1] >= 10209, `the player walks into the cell (at ${at(f)})`);
  await h.clickObject(f, SKELETON, [1576, 10213]);
  assert.equal(h.stage(f), 3, "the writing was read");
  assert.deepEqual(stageVarbits(f).at(-1)[1], 5, "and varbit 6358 goes on to 5 (t788)");
});

test("a player already past the skeleton finds the open prison", async (t) => {
  const f = actor(t, 3, LANDING);
  assert.ok(objectAt(f, 1577, 10209) === null, "no closed gates");
  assert.deepEqual([objectAt(f, 1577, 10208)?.getId(), objectAt(f, 1578, 10208)?.getId()], [31955, 31956]);
  assert.deepEqual([crystalId(f, 1574, 10196), crystalId(f, 1574, 10203), crystalId(f, 1581, 10203), crystalId(f, 1581, 10196)],
    [WHITE_CRYSTAL, WHITE_CRYSTAL, WHITE_CRYSTAL, WHITE_CRYSTAL], "every crystal already white");
  walkIntoCell(f);
  assert.ok(at(f)[1] >= 10209, `the cell is open (at ${at(f)})`);
});

test("the south alcove is part of the visit: stepping into it keeps the puzzle's progress", async (t) => {
  const f = recorded(t);
  await pushDevice(f, "east");
  assert.deepEqual(deviceAt(f), [1576, 10199]);
  const room = f.player.getPrivateArea();
  place(f, 1576, 10198);
  walkTowards(f, 1577, 10191);
  assert.deepEqual(at(f), [1577, 10191], "in the south alcove");
  assert.ok(f.player.getPrivateArea() === room, "the same visit");
  assert.deepEqual(deviceAt(f), [1576, 10199], "the device is where it was pushed");
  assert.deepEqual(crystalId(f, 1574, 10196), 31959, "the crystals are still there");
  await h.clickObject(f, NOTE_SKELETON, [1574, 10193]);
  assert.equal(f.player.getInventory().getAmount(DUSTY_NOTE), 1, "the note skeleton can be searched from the cell");
});

test("leaving the prison resets the device and the crystals (Wiki: leaving part-way means redoing it)", async (t) => {
  const f = recorded(t);
  for (let i = 0; i < 3; i++) await pushDevice(f, "east");
  assert.deepEqual(deviceAt(f), [1574, 10199]);
  place(f, 1574, 10201);
  equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.LAVA_BATTLESTAFF);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.AIR_RUNE, 100), false);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.MIND_RUNE, 100), false);
  f.player.getCombat().setAutocastSpell(h.core.CombatSpells.WIND_STRIKE);
  await attackUntil(f, () => crystalId(f, 1574, 10196) === WHITE_CRYSTAL);
  assert.equal(crystalId(f, 1574, 10196), WHITE_CRYSTAL, "one crystal cleansed");
  // Out through the portal (31961), and back in by the landing.
  await h.clickObject(f, PORTAL, [1590, 10199]);
  assert.deepEqual(at(f), ARCHIVE, "in the archive");
  assert.ok(f.player.getPrivateArea() === null, "the visit is gone");
  assert.ok(device(f) === undefined, "the device is gone");
  place(f, ...LANDING);
  assert.deepEqual(deviceAt(f), [1577, 10199], "the device is back at its start");
  assert.deepEqual(crystalId(f, 1574, 10196), 31959, "and the yellow crystal is yellow again");
  assert.deepEqual([objectAt(f, 1577, 10209)?.getId(), objectAt(f, 1578, 10209)?.getId()], [31953, 31954], "the gates are shut again");
  assert.equal(h.quest().varbitValue(2, f.player), 3);
});

test("a sealed player who logs in inside the cell comes back on the landing, with the puzzle to do", async (t) => {
  const f = recorded(t);
  await pushDevice(f, "east");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  f.player.moveTo(new h.core.Location(1577, 10211, 0));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  assert.deepEqual(at(f), LANDING.slice(0, 2), "moved out of the sealed cell");
  assert.ok(f.player.getPrivateArea(), "a visit is built afresh");
  assert.deepEqual(deviceAt(f), [1577, 10199], "the device is back at its start");
  assert.deepEqual(crystalId(f, 1574, 10196), 31959, "the crystals are reset");

  // The south alcove is open while sealed: a login there stays put.
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  f.player.moveTo(new h.core.Location(1577, 10191, 0));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  assert.deepEqual(at(f), [1577, 10191], "a login in the south alcove is not moved");
  assert.ok(f.player.getPrivateArea(), "and gets the visit");
});

const ownedOnGround = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).find((g) => g.getItem().getId() === id);
async function drop(f, id) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: id, widgetId: 3214, option: "Drop" }]);
  ticks(f, 2);
}
async function take(f, pile) {
  const at = pile.getPosition();
  await f.connection.dispatch([{ type: "ground_item_action", itemId: pile.getItem().getId(), x: at.getX(), y: at.getY(), option: "Take" }]);
  ticks(f, 20);
}

test("a pile dropped in the prison outlives the portal and a logout, and is taken back before the puzzle returns", async (t) => {
  const f = recorded(t);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.BRONZE_PICKAXE, 1), false);
  await drop(f, h.core.ItemIdentifiers.BRONZE_PICKAXE);
  const dropped = ownedOnGround(f, h.core.ItemIdentifiers.BRONZE_PICKAXE);
  assert.ok(dropped && dropped.getPrivateArea() === f.player.getPrivateArea(), "dropped in the visit");
  const lifetime = dropped.getDespawnDelay();
  await h.clickObject(f, PORTAL, [1590, 10199]);
  assert.deepEqual(at(f), ARCHIVE, "out through the portal");
  const kept = ownedOnGround(f, h.core.ItemIdentifiers.BRONZE_PICKAXE);
  assert.ok(kept, "the pile is still there");
  assert.ok(kept.getPrivateArea() === null, "on the shared ground");
  assert.deepEqual([kept.getPosition().getX(), kept.getPosition().getY()], LANDING.slice(0, 2), "where it was dropped");
  assert.equal(kept.getDespawnDelay(), lifetime, "with its lifetime");

  // Back in, the prison is the ordinary map until the pile is collected.
  place(f, ...LANDING);
  assert.ok(f.player.getPrivateArea() === null, "no visit while the pile waits");
  assert.ok(device(f) === undefined, "and no device");
  await take(f, kept);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.BRONZE_PICKAXE), 1, "Take collects it");
  place(f, ...ARCHIVE, 0);
  place(f, ...LANDING);
  assert.ok(f.player.getPrivateArea(), "then the next visit is built");
  assert.deepEqual(deviceAt(f), [1577, 10199]);

  // A logout keeps the pile too, and the login lands on the ordinary map beside it.
  await drop(f, h.core.ItemIdentifiers.BRONZE_PICKAXE);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  const logged = ownedOnGround(f, h.core.ItemIdentifiers.BRONZE_PICKAXE);
  assert.ok(logged && logged.getPrivateArea() === null, "the pile moved to the shared ground on logout");
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  ticks(f, 2);
  assert.ok(f.player.getPrivateArea() === null, "no visit while it waits");
  await take(f, logged);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.BRONZE_PICKAXE), 1, "and Take collects it");
});

test("a death in the prison leaves the grave and supplies on the shared ground, collectable without the puzzle's progress", async (t) => {
  const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
  const f = recorded(t);
  for (const id of [1265, 1127, 1079, 1163, 385]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  place(f, 1575, 10204);
  const room = f.player.getPrivateArea();
  f.player.setHitpoints(0);
  ticks(f, 30);
  assert.equal(room.isDestroyed(), true, "the visit closed");
  const state = { player: f.player };
  h.PM.emitCustomEvent("gravestones:state", state);
  assert.ok(state.grave?.items.some((item) => item.id === 1265), "a grave holds the pickaxe");
  assert.deepEqual([state.grave.location.getX?.() ?? state.grave.location.x, state.grave.location.getY?.() ?? state.grave.location.y], [1575, 10204], "on the death tile");
  const shark = ownedOnGround(f, 385);
  assert.ok(shark && shark.getPrivateArea() === null, "the shark lies on the shared ground");

  place(f, ...LANDING);
  assert.ok(f.player.getPrivateArea() === null, "no visit while the grave waits");
  walkTowards(f, 1575, 10204);
  assert.deepEqual(at(f), [1575, 10204], "walked back to the death tile");
  await take(f, shark);
  assert.equal(f.player.getInventory().getAmount(385), 1, "Take collects the shark");
  await f.connection.dispatch([{ type: "npc_option", index: Grave.npcOf(f.player).getIndex(), clickType: 1 }]);
  ticks(f, 4);
  assert.equal(Grave.isOpen(f.player), true, "the grave opens");

  // The ordinary map has no gates, but the skeleton stays shut until the crystals are clean.
  place(f, 1577, 10212);
  await h.clickObject(f, SKELETON, [1576, 10213]);
  assert.equal(h.stage(f), 2, "the skeleton gives nothing while sealed");
});

/** Melee from the south at the west end; once the firestrike beam leaves, `change` runs and the attack stops. */
async function swingThen(f, change) {
  const start = f.packets.length;
  await clickNpc(f, device(f), 2);
  for (let i = 0; i < 12 && beamTicks({ packets: f.packets.slice(start) }, 100, 1574, 10199, 1574, 10203).length === 0; i++) tick(f);
  assert.equal(beamTicks({ packets: f.packets.slice(start) }, 100, 1574, 10199, 1574, 10203).length, 1, "one firestrike swing");
  tick(f);
  change();
  f.player.getCombat().reset();
  ticks(f, 3);
}

test("melee's weapon is judged on the swing: changing it during the beam changes nothing", async (t) => {
  const f = recorded(t);
  for (let i = 0; i < 3; i++) await pushDevice(f, "east");
  assert.deepEqual(deviceAt(f), [1574, 10199]);

  // A sword swing, the sword taken off a tick later: the cyan crystal still cleanses.
  place(f, 1574, 10198);
  equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.BRONZE_SHORTSWORD);
  await swingThen(f, () => equip(f, h.core.Equipment.WEAPON_SLOT, -1, 0));
  assert.equal(crystalId(f, 1574, 10203), WHITE_CRYSTAL, "the sword swing cleansed it");

  // Leave and come back for a fresh puzzle; a bare-fisted swing, a sword put on a tick later: nothing.
  await h.clickObject(f, PORTAL, [1590, 10199]);
  place(f, ...LANDING);
  for (let i = 0; i < 3; i++) await pushDevice(f, "east");
  place(f, 1574, 10198);
  await swingThen(f, () => equip(f, h.core.Equipment.WEAPON_SLOT, h.core.ItemIdentifiers.BRONZE_SHORTSWORD));
  assert.equal(crystalId(f, 1574, 10203), 31957, "the bare-fisted swing did not cleanse it");
});

test("Read on the dusty note opens its words", async (t) => {
  const f = actor(t, 2, LANDING);
  f.player.getInventory().add(new h.core.Item(DUSTY_NOTE, 1), false);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === DUSTY_NOTE);
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: DUSTY_NOTE, widgetId: 3214, option: "Read" }]);
  ticks(f, 3);
  assert.equal(f.player.getInterfaceId?.(), 625, "the long scroll is open");
  assert.ok(f.calls.some(({ name, args }) => name === "sendVarbit" && args[0] === BUSY_VARBIT && args[1] === 1), "busy while reading");
});
