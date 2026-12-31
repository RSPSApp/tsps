// The Fractured Archive as the boss fighter plays it: what each room tells it, and where it stands for that.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./helpers/scenario.cjs");
const Archive = require("../plugins/bots/bot-scripts/boss-fighter/Archive.BotScripts");
const Fight = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const Ocellus = require("../plugins/bots/bot-scripts/boss-fighter/archive/Ocellus.BotScripts");
const { key } = require("../plugins/bots/bot-scripts/boss-fighter/raid/Stage.BotScripts");
const Ezekiel = require("../plugins/bots/bot-scripts/boss-fighter/archive/Ezekiel.BotScripts");
const Guardian = require("../plugins/bots/bot-scripts/boss-fighter/archive/Guardian.BotScripts");
const Shop = require("../plugins/bots/bot-scripts/boss-fighter/raid/Shop.BotScripts");

let core;
let Room;
let archive;
let boss;
const at = (x, y, z = 1) => new core.Location(x, y, z);
const body = (tile, size = 1) => ({ getLocation: () => at(tile.x, tile.y), getSize: () => size, setMobileInteraction() {}, performAnimation() {}, isNpc: () => size > 1, isPlayer: () => size === 1 });
const keys = (tiles) => [...tiles].map((tile) => (typeof tile === "string" ? tile : `${tile.x},${tile.y}`)).sort();

test.before(async () => {
  core = await boot();
  require("../plugins/minigames/tfa/Shared.FracturedArchive").bind({ core, emitCustomEvent() {} });
  Room = require("../plugins/minigames/tfa/Ocellus.FracturedArchive");
  boss = require("../plugins/minigames/tfa/Facts.FracturedArchive").bossFight(core);
  ({ archive } = boss);
});

/** The tiles one of his swings hits, by the content itself. */
function struck(swing, him, target) {
  let hit = null;
  const room = {
    boss: body(him, 3), current: Room.p3Quadrant({ x: him.x + 1, y: him.y + 1 }), tankOf: () => body(target), bossCentre: () => ({ x: him.x + 1, y: him.y + 1 }), addDegen() {},
    at: (_ticks, run) => { if (/hitOn/.test(String(run))) run(); }, hitOn: (tiles) => { hit = tiles; },
  };
  Room.OcellusRoom.prototype[swing].call(room, body(target));
  return keys(hit);
}

test("the tiles of Ocellus' cut and of his wave are the content's own", () => {
  const him = { x: 4132, y: 5666, size: 3 };
  const here = (id) => {
    const [x, y] = id.split(",").map(Number);
    return Room.inArena({ x, y }) && Room.p3Quadrant({ x, y }) === Room.p3Quadrant({ x: him.x + 1, y: him.y + 1 });
  };
  for (const target of [{ x: 4131, y: 5667 }, { x: 4135, y: 5667 }, { x: 4133, y: 5669 }, { x: 4133, y: 5665 }, { x: 4131, y: 5669 }, { x: 4136, y: 5670 }]) {
    assert.deepEqual(keys(Ocellus.cut(him, target, archive.rooms.ocellus.slash.deep)).filter(here), struck("slash", him, target), `cut at ${target.x},${target.y}`);
    const wave = keys(Ocellus.wave(him, target, archive.rooms.ocellus.wave.steps)).filter(here);
    for (const tile of struck("superiorSlash", him, target)) assert.ok(wave.includes(tile), `wave at ${target.x},${target.y} hits ${tile}`);
  }
});

test("in the middle a raider waits where the cracks of Ocellus' next side come from", () => {
  const { ocellus } = archive.rooms;
  const { sides, first, second } = ocellus.crack.middle;
  assert.deepEqual(sides, Room.MIDDLE_SIDES.map(([[near, [dx, dy]]]) => ({ ...near, dx, dy })));
  sides.forEach((side, i) => {
    const crack = { opens: true, flows: 100 + first, tiles: new Map([0, 1, 2].map((n) => [key(side.x + side.dx * n, side.y + side.dy * n), {}])) };
    assert.equal(Ocellus.sideOf({ room: ocellus, tick: 100 + second - 1 }, [crack]), side, "both of its cracks first");
    assert.equal(Ocellus.sideOf({ room: ocellus, tick: 100 + second }, [crack]), sides[(i + 1) % 4], "then the next one clockwise");
    assert.equal(Ocellus.sideOf({ room: ocellus, tick: 200 }, [crack]), sides[0], "those of an earlier time in the middle say nothing");
  });
});

test("each quarter of his floor is the content's", () => {
  for (const name of archive.rooms.ocellus.clockwise) {
    const { minX, maxX, minY, maxY } = Ocellus.quarter(archive.rooms.ocellus, name);
    for (const x of [minX, maxX]) for (const y of [minY, maxY]) assert.equal(Room.p3Quadrant({ x, y }), name, `${name}: ${x},${y}`);
  }
});

test("behind Ezekiel is where his cleave does not reach, whoever he is after", () => {
  const { EzekielRoom } = require("../plugins/minigames/tfa/Ezekiel.FracturedArchive");
  const him = { x: 4060, y: 5534, size: 3 };
  const ring = [];
  for (let x = him.x - 1; x <= him.x + 3; x++) for (let y = him.y - 1; y <= him.y + 3; y++) if (x < him.x || x > him.x + 2 || y < him.y || y > him.y + 2) ring.push({ x, y });
  for (const toward of ring) {
    const cut = keys(EzekielRoom.prototype.cleaveTiles.call({ ezekiel: body(him, 3) }, toward));
    assert.deepEqual(keys(ring.filter(({ x, y }) => !Ezekiel.behind(him, toward, x, y))), cut, `after ${toward.x},${toward.y}`);
  }
});

test("a battery out of sight is remembered until it is seen to be gone", () => {
  const { battery } = archive.rooms.guardian;
  const known = {};
  const one = { id: battery.npc, x: 4139, y: 5592, size: 1 };
  const look = (me, npcs) => Guardian.batteries({ room: { battery }, known, npcs, me }).length;
  assert.equal(look({ x: 4130, y: 5592 }, [one]), 1);
  assert.equal(look({ x: 4119, y: 5592 }, []), 1, "too far to see it");
  assert.equal(look({ x: 4130, y: 5592 }, []), 0, "it is not there any more");
});

test("the Quartermaster's list is read as the shop that is open shows it, and only what is short is bought", () => {
  const { stocks, items, buy, interface: screen } = archive.supplies;
  const [before, after] = Object.keys(stocks);
  const buys = (row, restores) => {
    const clicks = [];
    const bag = Array.from({ length: restores }, () => ({ id: 3024 }));
    const sdk = {
      data: { server: { potionName: (id) => ({ 3024: "Super restore", 6685: "Saradomin brew" })[id] ?? null, isFood: () => false } },
      client: { read: { getInventory: () => bag, getVarbit: () => 10, getVarp: () => Number(row), isInterfaceOpen: (id) => id === screen }, write: { clickComponentWithOption: (...click) => clicks.push(click) } },
    };
    assert.equal(Shop.buys({ sdk }, archive.supplies, {}, 1, () => assert.fail("it is open")), true);
    return clicks[0];
  };
  const slot = (row, id) => stocks[row].find((entry) => entry.id === id).slot;
  assert.notEqual(slot(before, 3024), slot(after, 3024), "once somebody has died everything is one place on");
  for (const row of [before, after]) {
    assert.deepEqual(buys(row, 2), [items, buy, slot(row, 3024), 3024]);
    assert.deepEqual(buys(row, 9), [items, buy, slot(row, 6685), 6685]);
  }
});

/** A chat of these lines, as the client's read hands it out. */
const chatOf = (lines) => ({ types } = {}) => lines.filter(({ type }) => !types || types.includes(type));

test("whom the Guardian singles out is the game's own line, never one a player typed", () => {
  const look = (type) => Guardian.singled({ sdk: { client: { read: { getChat: chatOf([{ type, tick: 100, text: "@mes_hl_ora@The Archive Guardian focuses intently on you!" }]) } } }, tick: 101, room: archive.rooms.guardian });
  assert.equal(look("game").mine, true);
  assert.equal(look("public"), null);
});

/** One tick of the script for a player who stands before Ezekiel's way out, dead or alive: what it clicked. */
function clicks({ lines = [], visit = {}, there = true, dead = false }) {
  const clicked = [];
  const { ezekiel } = archive.rooms;
  const me = { x: ezekiel.landing.x, y: ezekiel.landing.y, z: ezekiel.box.z, hitpoints: 99, maxHitpoints: 99, index: 1, name: "Raider" };
  const read = {
    tick: () => 500, getPlayer: () => me, getTemplateTile: () => null, getDialog: () => null, getChat: chatOf(lines.map((line) => ({ type: "game", ...line }))), self: () => 1,
    getVarbit: (id) => (id === archive.mySlot ? 1 : id === archive.slots[0] ? (dead ? archive.dead : 20) : 0),
    getNearbyLocs: () => [], getNearbyPlayers: () => [], getNearbyNpcs: () => (there ? [{ id: ezekiel.on.npc, index: 9, x: me.x + 1, y: me.y, options: [ezekiel.on.option] }] : []),
    getGraphics: () => [], getProjectiles: () => [], getInventory: () => [], getEquipment: () => [],
  };
  const write = new Proxy({}, { get: (_, name) => (...args) => { clicked.push([name, ...args]); } });
  const fight = { ...Fight, pray() {}, clickDue: () => true };
  Archive.turn({ sdk: { client: { read, write, queries: { attackReach: () => ({ style: null, distance: 1 }) } } }, state: { visit: { ...Fight.newVisit(), ...visit }, diedAt: 480 }, params: {}, log() {} }, boss, { eatAtRatio: 0.5 }, fight);
  return clicked;
}

test("whoever died does nothing until the others have won, and a script started in a room that has been won goes on", () => {
  const { ezekiel, dreadnoth } = archive.rooms;
  const onward = ["interactNpc", 9, ezekiel.on.option];
  const won = (room, tick, type = "game") => ({ type, tick, text: `${archive.won} ${room.title}. Duration: 1:00` });
  const goesOn = (options) => clicks(options).some((click) => click.join() === onward.join());
  assert.deepEqual(clicks({ dead: true, lines: [won(ezekiel, 400)] }), []);
  assert.equal(goesOn({ lines: [won(ezekiel, 500)] }), true, "won as it looks on");
  assert.equal(goesOn({ lines: [won(ezekiel, 500, "public")] }), false, "a player can type that");
  assert.equal(goesOn({ lines: [won(dreadnoth, 300), won(ezekiel, 400)] }), true, "won before the script began");
  assert.equal(goesOn({ lines: [won(ezekiel, 100), won(dreadnoth, 400)] }), false, "the last win was another room's");
  assert.equal(goesOn({ lines: [won(ezekiel, 400)], there: false }), false, "nothing leads on yet");
  assert.equal(goesOn({ lines: [won(ezekiel, 400)], visit: { cameIn: true } }), false, "one that came in itself saw every win");
});

/** Ticks in the vault with this in the open chest, `takes` when a click on one of its buttons empties it: what the player did, and what the script counted. */
function atTheChest(takes) {
  const { vault } = archive.rooms;
  let items = [{ id: 560, amount: 500 }];
  let open = true;
  let tick = 500;
  const did = [];
  const logs = [];
  const me = { ...vault.landing, z: vault.box.z, hitpoints: 99, maxHitpoints: 99, index: 1, name: "Raider" };
  const read = {
    tick: () => tick, getPlayer: () => me, getTemplateTile: () => null, getDialog: () => null, getChat: () => [], isInterfaceOpen: (id) => open && id === vault.loot.interface,
    getVarbit: (id) => (id === archive.mySlot ? 1 : 20), getWidgetItems: (id) => (id === vault.loot.inventory ? items : []),
    getNearbyNpcs: () => [{ id: vault.on.npc, index: 9, x: me.x + 1, y: me.y, options: [vault.on.option] }],
  };
  const write = {
    clickComponent: (uid) => { did.push(uid & 0xffff); if (takes) items = []; }, closeModal: () => { open = false; }, interactNpc: (_index, option) => did.push(option),
  };
  const ctx = { sdk: { client: { read, write } }, state: { visit: Fight.newVisit(), kills: 0, diedAt: null }, params: { kills: 1 }, log: (line) => logs.push(line) };
  const run = () => { for (; tick < 540; tick++) Archive.turn(ctx, boss, {}, { ...Fight, pray() {} }); };
  return { run, did, logs, vault, left: () => items.length };
}

test("a raid counts, and is left, once the chest is empty; what fits nowhere keeps the player there", () => {
  const done = atTheChest(true);
  done.run();
  assert.deepEqual([...new Set(done.did)], [done.vault.loot.bankAll, done.vault.on.option]);
  assert.deepEqual(done.logs, [`Kill 1: ${boss.name}`]);
  const full = atTheChest(false);
  assert.throws(full.run, /still in the chest/);
  assert.deepEqual([...new Set(full.did)], [full.vault.loot.bankAll, full.vault.loot.takeAll], "the bag is tried after the bank, and the way out not at all");
  assert.deepEqual([full.logs, full.left()], [[], 1]);
});
