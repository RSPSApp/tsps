// The Theatre of Blood as the boss fighter plays it: what each room tells it, and where it stands for that.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./helpers/scenario.cjs");
const Verzik = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Verzik.BotScripts");
const Xarpus = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Xarpus.BotScripts");
const { shareOut } = require("../plugins/bots/bot-scripts/boss-fighter/theatre/Stage.BotScripts");

let rooms;
let Room;
test.before(async () => {
  const core = await boot();
  Room = require("../plugins/minigames/tob/Xarpus.TheatreOfBlood");
  ({ rooms } = require("../plugins/minigames/tob/Facts.TheatreOfBlood").bossFight(core).theatre);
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
