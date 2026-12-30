// The Theatre of Blood as the boss fighter plays it: what each room tells it, and where it stands for that.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./helpers/scenario.cjs");
const Theatre = require("../plugins/bots/bot-scripts/boss-fighter/Theatre.BotScripts");
const Fight = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");
const Verzik = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Verzik.BotScripts");
const Xarpus = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Xarpus.BotScripts");
const { shareOut } = require("../plugins/bots/bot-scripts/boss-fighter/raid/Stage.BotScripts");

let rooms;
let boss;
let Room;
let Shared;
test.before(async () => {
  const core = await boot();
  Room = require("../plugins/minigames/tob/Xarpus.TheatreOfBlood");
  boss = require("../plugins/minigames/tob/Facts.TheatreOfBlood").bossFight(core);
  ({ rooms } = boss.theatre);
  Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
});

test("Xarpus' quarters are the content's own, tile by tile", () => {
  for (let x = Room.ARENA.minX; x <= Room.ARENA.maxX; x++) {
    for (let y = Room.ARENA.minY; y <= Room.ARENA.maxY; y++) {
      const [name] = Object.entries(Room.QUADRANTS).find(([, { inside }]) => inside({ x, y })) ?? [];
      assert.equal(Xarpus.quarter(rooms.xarpus.centre, { x, y }), name, `${x},${y}`);
    }
  }
  for (const [name, { look }] of Object.entries(Room.QUADRANTS)) {
    assert.equal(Xarpus.quarter(rooms.xarpus.centre, { x: Room.CENTRE.x + look.x, y: Room.CENTRE.y + look.y }), name, "and where it looks names the same one");
  }
});

test("while it stares, a blow is struck only from where it is not looking and lands before it turns", () => {
  const { first, every } = rooms.xarpus.stare;
  const waiting = { staring: null, first, every, from: 100 };
  assert.equal(Xarpus.safeBlow(waiting, "NE", 101), true, "it has yet to look anywhere");
  assert.equal(Xarpus.safeBlow(waiting, "NE", 100 + first - 1), false, "it is about to");
  const looking = { staring: "NE", turned: 108, first, every, from: 100 };
  assert.equal(Xarpus.safeBlow(looking, "NE", 109), false);
  assert.equal(Xarpus.safeBlow(looking, "SW", 109), true);
  assert.equal(Xarpus.safeBlow(looking, "SW", 108 + every - 1), false, "it may turn there next");
});

test("a pillar shelters what lies behind it from her throne, and a fallen one nothing", () => {
  const { pillars } = rooms.verzik;
  const throne = { x: 3166, y: 4323, size: 5 };
  const standing = pillars.tiles.map((tile) => ({ ...tile, size: pillars.size }));
  const behind = ({ x, y }) => {
    const [dx, dy] = [Math.sign(x - 3167), Math.sign(y - 4325)];
    return { x: x + 1 + dx * 2, y: y + 1 + dy * 2 };
  };
  const spots = standing.map((pillar) => ({ pillar, spot: behind(pillar) })).filter(({ pillar, spot }) => Verzik.sheltered(pillars, [pillar], throne, spot.x, spot.y));
  assert.ok(spots.length > 0, "a tile away from her on the far side of a pillar is covered");
  for (const { pillar, spot } of spots) {
    assert.equal(Verzik.sheltered(pillars, [], throne, spot.x, spot.y), false, `nothing stands before ${pillar.x},${pillar.y} any more`);
  }
  assert.equal(Verzik.sheltered(pillars, standing, throne, 3168, 4322), false, "in front of her there is no cover");
});

test("each of the party takes a spot of its own, the nearest first, and all agree who goes where", () => {
  const spots = [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 10 }];
  const party = [{ index: 1, x: 29, y: 10 }, { index: 2, x: 11, y: 10 }, { index: 3, x: 12, y: 10 }];
  const taken = party.map((me) => shareOut(me, party.filter((other) => other !== me), spots));
  assert.deepEqual(taken, [spots[2], spots[0], spots[1]]);
});

/** One tick of the script for a player on `at`: what it clicked. */
function clicks({ at, chat = [], locs = [], npcs = [], visit = {} }) {
  const clicked = [];
  const read = {
    tick: () => 500, getPlayer: () => ({ z: 0, hitpoints: 99, maxHitpoints: 99, index: 1, name: "Raider", ...at }), getDialog: () => null, getVarbit: () => 1,
    getChat: () => chat, getNearbyLocs: () => locs, getNearbyNpcs: () => npcs, getNearbyPlayers: () => [], getInventory: () => [], getEquipment: () => [],
    getActivePrayers: () => [], getWidgetText: () => "", isInterfaceOpen: () => false, getProjectiles: () => [], getGraphics: () => [], self: () => 1,
  };
  const write = new Proxy({}, { get: (_, name) => (...args) => { clicked.push([name, ...args]); } });
  const state = { visit: { ...Fight.newVisit(), ...visit }, diedAt: 480 };
  const fight = { ...Fight, pray() {}, clickDue: () => true };
  Theatre.turn({ sdk: { client: { read, write, queries: { attackReach: () => ({ style: null, distance: 1 }) }, actions: {} }, data: {} }, state, params: { party: 1 }, log() {} }, boss, { eatAtRatio: 0.5 }, fight);
  return clicked;
}
const winOf = (key, tick) => ({ tick, text: `Wave '${Shared.ROOMS[key].name}' (Normal Mode) complete!<br>Duration: 8:25.80` });
const treasure = () => ({ id: Shared.OBJECT.TREASURE_ROOM, x: rooms.verzik.on.x, y: rooms.verzik.on.y + 2, options: ["Enter"] });

test("whoever died waits in its cell, without a click, until the others have won the room", () => {
  for (const [name, room] of Object.entries(rooms).filter(([id]) => id !== "rewards")) {
    assert.equal(room.cells.length, Shared.ROOMS[name.toUpperCase()].jails.length);
    for (const cell of room.cells) assert.deepEqual(clicks({ at: { ...cell, z: room.box.z } }), [], `${name} ${cell.x},${cell.y}`);
  }
  const [first] = clicks({ at: rooms.verzik.cells[0], chat: [winOf("VERZIK", 500)], locs: [treasure()] });
  assert.ok(first, "and then goes on");
});

test("a script started in a room that has been won goes on, by the last win told of", () => {
  const at = Shared.ROOMS.VERZIK.getUp;
  const onward = (options) => clicks({ at, locs: [treasure()], ...options }).some(([name, , , id]) => name === "interactLoc" && id === Shared.OBJECT.TREASURE_ROOM);
  assert.equal(onward({ chat: [winOf("XARPUS", 300), winOf("VERZIK", 400)] }), true);
  assert.equal(onward({ chat: [winOf("VERZIK", 100), winOf("XARPUS", 400)] }), false, "the win of a raid before this one");
  assert.equal(onward({ chat: [winOf("VERZIK", 400)], npcs: [{ id: rooms.verzik.forms.waiting, index: 5, options: ["Talk-to"], ...rooms.verzik.on }] }), false, "she is still there");
  assert.equal(onward({ chat: [winOf("VERZIK", 400)], visit: { cameIn: true } }), false, "one that came in itself saw every win");
});
