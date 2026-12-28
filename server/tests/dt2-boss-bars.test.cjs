// Run after `yarn build`: node --test tests/dt2-boss-bars.test.cjs
// Desert Treasure II: the health bar at the top of the screen in the fights with Duke Sucellus and with Kasonde in the Stranglewood's temple.
// It follows the boss's hitpoints, goes some ticks after his last, and goes at once with a player who leaves, but no other boss's does.
// (dt2-scene-moves.test.cjs has the Ancient Guardian's.)
// Clicks are packets through the harness's client and every tick is the whole World.process, on the real map and with every plugin loaded: the
// Duke's poison, and the attacks and their hits. A new login is one: the client's logout, the whole save written to the test's own store, and
// the login that reads it from there. Supplied, not played: the account, its quest progress and where it stands, its attack level
// and hitpoints between ticks, and a boss's hitpoints before his last hit.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

const CHAPTERS = 7, ELSEWHERE = [3213, 3424, 0];
const PRISON_DOOR = [2927, 10353, 0], ASYLUM_GATE = 49138, TEMPLE_DOOR = [1174, 3427, 0], TEMPLE_ENTRY = [48723, 1174, 3428];
const ASLEEP = 12194, AWAKE = 12195, KASONDE = 12262, KASONDE_FREED = 12258, SOMEBODY = 12167;
const NO_BAR = [0, -1, 0, 0];
const dt2 = (name) => `desert-treasure-ii:${name}`;

let I;
before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[2927, 10353], [3039, 6432], [3039, 6450], [3213, 3424], [1174, 3427], [1183, 9812], [1183, 9840]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Whole server ticks, the client's queued packets first; the player's levels and hitpoints are kept up between them. */
function world(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
    if (f.player.getHitpoints() > 0) strong(f);
  }
}
function strong({ player }) {
  const { Skill } = h.core;
  // Hits that land, and hitpoints for as long as they take: the Duke's defence is high, and his gaze ends a long fight.
  for (const [skill, level] of [[Skill.ATTACK, 2000], [Skill.STRENGTH, 99], [Skill.DEFENCE, 99], [Skill.HITPOINTS, 500]]) player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, level, false);
}
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  world(f);
}
function until(f, done, limit, what) {
  for (let i = 0; i < limit && !done(); i++) world(f);
  assert.ok(done(), `${what} (within ${limit} ticks)`);
}
function login(t, tile, values, items) {
  const attributes = Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));
  const f = h.actor(t, { stage: CHAPTERS, at: tile, done: [], items: [I.VARROCK_TELEPORT, ...items], attributes });
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(I.ABYSSAL_WHIP, 1));
  h.core.BonusManager.update(f.player);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  strong(f);
  world(f, 2);
  return f;
}
/** Logs the player out and in again from the save on disk. */
async function relog(t, { player }) {
  const { World } = h.core, name = player.getUsername(), store = GameConstants.PLAYER_PERSISTENCE;
  player.setAttribute("bot-skip-persistence", null); // the harness keeps its players out of the store
  player.requestLogout();
  // A fight holds them a while, and goes on meanwhile: neither of the two dies of it.
  const boss = duke({ player }) ?? kasonde({ player }), hitpoints = boss.getHitpoints();
  for (let i = 0; i < 140 && World.getPlayerByName(name); i++) { strong({ player }); boss.setHitpoints(hitpoints); World.process(); }
  assert.ok(!World.getPlayerByName(name), "logged out");
  await store.flush();
  const save = store.load(name);
  assert.ok(save, "saved");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {} };
  const connection = new ClientConnection(channel);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: false, profile: "main", passwordHash: "x", save, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const f = { t, player: connection.player, connection, tick: 0, said: [], calls: [], messages: [] };
  t.after(() => World.removeNow(f.player));
  assert.equal(f.player === player, false);
  f.player.needsPlacement = false;
  world(f, 3);
  return f;
}
const quest = (f, key) => f.player.getAttribute(dt2(key));
const clickObject = (f, [id, x, y]) => send(f, { type: "object_option", id, x, y, clickType: 1 });
const clickNpc = (f, npc, clickType = 1) => send(f, { type: "npc_option", index: npc.getIndex(), clickType });
const own = (f, test) => [...h.core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && test(npc));
const outside = (f) => f.player.getPrivateArea() === null;
/** Whether a boss's bar is up, whose it is, and the hitpoints and maximum on it. */
const bar = ({ player }) => [player.getPacketSender().getVarbit(12401), player.getPacketSender().getVarp(1683), player.getPacketSender().getVarbit(6099), player.getPacketSender().getVarbit(6100)];

const DUKE = Object.fromEntries(["city-entered", "sucellus-captain-accepted", "sucellus-prison-entered", "sucellus-cell-entered", "sucellus-cell-escaped",
  "sucellus-prison-complete", "sucellus-prison-gear-returned"].map((key) => [key, true]));
const duke = (f) => own(f, (npc) => npc.__dt2Sucellus);
/** Through the asylum's gate, to where the Duke sleeps. */
async function toDuke(f) {
  const prison = quest(f, "sucellus-area"), gate = prison.tile(167, 97, 0);
  f.player.moveTo(prison.tile(167, 96, 0));
  world(f, 2);
  await clickObject(f, [ASYLUM_GATE, gate.getX(), gate.getY()]);
  until(f, () => duke(f) && bar(f)[0] === 1, 60, "the Duke, with his bar");
  world(f, 2);
}
async function asleep(t) {
  const f = login(t, PRISON_DOOR, DUKE, [I.ARDER_MUSCA_POISON, I.ARDER_MUSCA_POISON]);
  await toDuke(f);
  return f;
}
async function awake(t) {
  const f = await asleep(t);
  await clickNpc(f, duke(f));
  until(f, () => bar(f)[2] === 125, 20, "the first poison");
  await clickNpc(f, duke(f));
  until(f, () => duke(f).getId() === AWAKE, 20, "the second, and he wakes");
  return f;
}
const TEMPLE = { "city-entered": true, "vardorvis-progress": 18, "stranglewood-herb-taken": true, "stranglewood-berries-taken": true };
const kasonde = (f) => own(f, (npc) => npc.getId() === KASONDE);
const beaten = (f) => own(f, (npc) => npc.__dt2KasondeDefeated && npc.getId() !== KASONDE);
/** Into the temple, and through Kasonde's talk with its cutscene to the fight, or straight to the fight on a later visit. */
async function toKasonde(f) {
  await clickObject(f, TEMPLE_ENTRY);
  until(f, () => !outside(f), 12, "the temple");
  world(f, 6);
  if (!kasonde(f)) await clickNpc(f, own(f, (npc) => npc.getId() === KASONDE_FREED));
  for (let i = 0; i < 200 && !(kasonde(f) && bar(f)[0] === 1); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|").at(-1));
    else if (line?.text) await h.continueLine(f);
    world(f);
  }
  assert.equal(kasonde(f)?.getHitpoints(), 240, "the fight");
}
async function inFight(t) {
  const f = login(t, TEMPLE_DOOR, TEMPLE, [I.TEMPLE_KEY_3]);
  await toKasonde(f);
  return f;
}

/** The player's own attack, clicked again whenever something has stopped it, one tick; calls `look` after it. */
async function fight(f, boss, done, look, limit = 300) {
  for (let i = 0; i < limit && !done(); i++) {
    if (i % 6 === 0) await f.connection.dispatch([{ type: "npc_option", index: boss.getIndex(), clickType: 2 }]);
    world(f);
    look();
  }
  assert.ok(done(), `the fight (within ${limit} ticks)`);
}
/** Attacks until the boss has been hit three times (and has healed, if he does), then to his last; the bar shows his hitpoints on every tick. */
async function followed(f, boss, id, maximum, heals) {
  let hits = 0, healed = false, last = boss.getHitpoints();
  const look = () => {
    const now = boss.getHitpoints();
    assert.deepEqual(bar(f), [1, id, now, maximum], "the bar has his hitpoints");
    if (now < last) hits++;
    if (now > last) healed = true;
    last = now;
  };
  look();
  await fight(f, boss, () => hits >= 3 && (healed || !heals), look);
  await lastBlow(f, boss);
  assert.deepEqual(bar(f), [1, id, 0, maximum], "0 with his last hit");
}

test("the Duke's bar follows the player's hits, and goes 8 ticks after his death animation", async (t) => {
  const f = await awake(t), boss = duke(f);
  assert.equal(boss.getHitpoints(), 360, "he wakes with all of them");
  await followed(f, boss, AWAKE, 360, false); // rsprox 1703 [10935]: 360 of 360
  // rsprox 1703 [11231] his death animation, [11235] the kill count, [11239] the bar cleared.
  until(f, () => boss.getId() !== AWAKE, 3, "his death animation");
  for (let tick = 1; tick <= 7; tick++) {
    world(f);
    assert.deepEqual(bar(f), [1, AWAKE, 0, 360], `${tick} ticks after it`);
    assert.equal(quest(f, "sucellus-defeated") === true, tick >= 4, `the kill, ${tick} ticks after it`);
  }
  for (let tick = 8; tick < 20; tick++) { world(f); assert.deepEqual(bar(f), NO_BAR, `${tick} ticks after it`); }
});

test("Kasonde's bar follows the player's hits, and goes 8 ticks after he turns", async (t) => {
  const f = await inFight(t), boss = kasonde(f);
  await followed(f, boss, KASONDE, 240, true);
  // rsprox 1703 [4132] his last hit, [4133] he turns, [4141] the bar cleared.
  until(f, () => boss.getId() !== KASONDE, 2, "he turns");
  for (let tick = 1; tick <= 7; tick++) { world(f); assert.deepEqual(bar(f), [1, KASONDE, 0, 240], `${tick} ticks after it`); }
  for (let tick = 8; tick < 20; tick++) { world(f); assert.deepEqual(bar(f), NO_BAR, `${tick} ticks after it`); }
});

const elsewhere = (f) => f.player.moveTo(new h.core.Location(...ELSEWHERE));
const LEAVES = {
  "is taken elsewhere": elsewhere,
  "breaks a teleport tablet": (f) => send(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, widgetId: 3214, option: "Break" }),
  "dies": (f) => f.player.setHitpoints(0),
};
async function struck(f, boss) {
  const from = boss.getHitpoints();
  await fight(f, boss, () => boss.getHitpoints() < from, () => {});
  return f;
}
/** The player's own hit is the boss's last. */
async function lastBlow(f, boss) {
  await fight(f, boss, () => boss.getHitpoints() <= 0, () => { if (boss.getHitpoints() > 1) boss.setHitpoints(1); });
  return f;
}
/** Each fight at a moment a player may leave it, how many ticks later they do, and the bar on the next visit (null: there is no fight any more). */
const back = { duke: async (f) => { f.player.moveTo(new h.core.Location(...PRISON_DOOR)); world(f, 2); await clickObject(f, [49513, 2926, 10354]); until(f, () => !outside(f), 18, "the prison"); world(f, 3); await toDuke(f); },
  kasonde: async (f) => { f.player.moveTo(new h.core.Location(...TEMPLE_DOOR)); world(f, 2); await toKasonde(f); } };
const MOMENTS = {
  "the sleeping Duke": [asleep, [0], back.duke, [1, ASLEEP, 0, 200]],
  "the fight with the Duke": [async (t) => { const f = await awake(t); return struck(f, duke(f)); }, [0, 1, 2], back.duke, [1, ASLEEP, 0, 200]],
  "the Duke's death": [async (t) => { const f = await awake(t); return lastBlow(f, duke(f)); }, [0, 1, 2, 3, 4, 5, 6, 7], null],
  "the fight with Kasonde": [async (t) => { const f = await inFight(t); return struck(f, kasonde(f)); }, [0, 1, 2], back.kasonde, [1, KASONDE, 240, 240]],
  "Kasonde's end": [async (t) => { const f = await inFight(t); return lastBlow(f, kasonde(f)); }, [0, 1, 2, 3, 4, 5, 6, 7], null],
};
for (const [when, [begin, ticks, again, shown]] of Object.entries(MOMENTS)) {
  for (const [who, leave] of Object.entries(LEAVES)) {
    test(`${when}: the bar goes with a player who ${who}${again ? ", and is there again with the next visit" : ""}`, async (t) => {
      for (const tick of ticks) {
        const f = await begin(t), what = `${tick} ticks on`;
        assert.equal(bar(f)[0], 1, "the bar is up");
        world(f, tick);
        assert.equal(bar(f)[0], 1, `${what}: the bar is still up`);
        await leave(f);
        until(f, () => outside(f), 14, `${what}: out`);
        for (let i = 0; i < 12; i++) { assert.deepEqual(bar(f), NO_BAR, `${what}: gone, ${i} ticks later`); world(f); }
        if (!again) continue;
        await again(f);
        assert.deepEqual(bar(f), shown, `${what}: the next visit`);
      }
    });
  }
}

test("a player who logs out in either fight has no bar after the new login, and has it again with the next visit", async (t) => {
  for (const [begin, again, shown] of [[MOMENTS["the fight with the Duke"][0], toDuke, [1, ASLEEP, 0, 200]], [MOMENTS["the fight with Kasonde"][0], back.kasonde, [1, KASONDE, 240, 240]]]) {
    const f = await relog(t, await begin(t));
    for (let i = 0; i < 12; i++) { assert.equal(bar(f)[0], 0, `${i} ticks after the login`); world(f); }
    await again(f);
    assert.deepEqual(bar(f), shown, "the next visit");
  }
});

const another = (f) => h.PM.emitCustomEvent("boss-hud:show", { player: f.player, npcId: SOMEBODY, current: 30, maximum: 40 });
for (const when of ["the sleeping Duke", "the fight with the Duke", "the fight with Kasonde"]) {
  test(`${when}: another boss's bar stays with a player who leaves`, async (t) => {
    const f = await MOMENTS[when][0](t);
    another(f);
    elsewhere(f);
    until(f, () => outside(f), 3, "out");
    for (let i = 0; i < 12; i++) { assert.deepEqual(bar(f), [1, SOMEBODY, 30, 40], `${i} ticks later`); world(f); }
  });
}
for (const when of ["the Duke's death", "Kasonde's end"]) {
  test(`${when}: another boss's bar stays with a player who has left for it on any tick`, async (t) => {
    for (let tick = 0; tick <= 7; tick++) {
      const f = await MOMENTS[when][0](t);
      world(f, tick);
      elsewhere(f);
      until(f, () => outside(f), 3, "out");
      another(f);
      for (let i = 0; i < 12; i++) { assert.deepEqual(bar(f), [1, SOMEBODY, 30, 40], `left ${tick} ticks on, ${i} ticks later`); world(f); }
    }
  });
}
test("a last blow still on its way as the player leaves brings no bar back", async (t) => {
  const { CombatFactory, PendingHit } = h.core;
  for (const [when, boss] of [["the fight with the Duke", duke], ["the fight with Kasonde", kasonde]]) for (let delay = 0; delay <= 3; delay++) for (let tick = 0; tick <= delay; tick++) {
    const f = await MOMENTS[when][0](t);
    CombatFactory.addPendingHit(new PendingHit(f.player, boss(f), CombatFactory.MELEE_COMBAT, { damage: 500, delay, rollAccuracy: false, experience: false }));
    world(f, tick);
    elsewhere(f);
    until(f, () => outside(f), 3, "out");
    for (let i = 0; i < 12; i++) { assert.deepEqual(bar(f), NO_BAR, `${when}, a blow of ${delay} ticks, left after ${tick}, ${i} ticks later`); world(f); }
  }
});
