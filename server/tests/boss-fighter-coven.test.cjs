// Nex's fight as the boss fighter plays it: what she says, who is shot at, and where it stands.
const test = require("node:test");
const assert = require("node:assert/strict");
const Coven = require("../plugins/bots/bot-scripts/boss-fighter/Coven.BotScripts");
const { bossFight } = require("../plugins/bosses/nex/Facts.Nex");
const data = require("../plugins/bosses/data/nex.json");

const { coven } = bossFight();
const say = (serial, text, tick = serial) => ({ serial, text, tick });
const HOME = { x: 2924, y: 5202, z: 0, size: 3 };
const NEX = { ...HOME, id: data.npcs.nex, name: "Nex" };
const facts = (over = {}) => ({ body: NEX, home: HOME, target: NEX, others: [], danger: new Set(), reach: 10, clear: () => true, ...over });
const at = (x, y) => ({ x, y, z: 0 });

test("her lines tell the phase, the mage she calls and when she kneels; a new phase ends the call", () => {
  const heard = {};
  Coven.listen(coven, heard, [say(1, "Fill my soul with smoke!"), say(2, "Fumus, don't fail me!")]);
  assert.equal(heard.phase, 0);
  assert.match(heard.called, /Fumus/);
  Coven.listen(coven, heard, [say(2, "Fumus, don't fail me!"), say(3, "Darken my shadow!")]);
  assert.equal(heard.phase, 1);
  assert.equal(heard.called, null, "an old line is not heard again");
  Coven.listen(coven, heard, [say(4, "A siphon will solve this!", 90)]);
  assert.equal(heard.kneltAt, 90);
  Coven.listen(coven, heard, [say(5, "Taste my wrath!", 200)]);
  assert.equal(heard.done, 200);
});

test("ranged is prayed against in her shadow phase only, unless a mage is after this player", () => {
  assert.deepEqual(coven.phases.map((_, phase) => Coven.styleOf(coven, { phase }, { mages: [], myIndex: 4 })), ["magic", "ranged", "magic", "magic", "magic"]);
  assert.equal(Coven.styleOf(coven, { phase: 1 }, { mages: [{ interactingPlayer: true, interactingIndex: 4 }], myIndex: 4 }), "magic");
});

test("the one her ice prison flies at fills up before it closes, and nobody else", () => {
  const flies = (target, tick = 100, id = data.specials.prison.projectile.id) => [{ id, tick, target }];
  const me = { index: 4 };
  assert.equal(Coven.cagedNext(coven, flies({ index: 4, player: true }), me, 101), true);
  assert.equal(Coven.cagedNext(coven, flies({ index: 5, player: true }), me, 101), false, "a teammate's");
  assert.equal(Coven.cagedNext(coven, flies({ index: 4, player: false }), me, 101), false, "an NPC of that index");
  assert.equal(Coven.cagedNext(coven, flies(null), me, 101), false);
  assert.equal(Coven.cagedNext(coven, flies({ index: 4, player: true }, 100, 1), me, 101), false, "her ordinary shot");
  assert.equal(Coven.cagedNext(coven, flies({ index: 4, player: true }), me, 120), false, "one of a while ago");
});

test("the called mage before her, gone to where it stands when it is out of sight", () => {
  const heard = { phase: 0, called: "Fumus, don't fail me!" };
  const fumus = { id: data.npcs.mages.fumus, name: "Fumus", x: 2913, y: 5215, hitpoints: 500 };
  assert.equal(Coven.targetOf(coven, heard, { body: NEX, home: HOME, mages: [fumus], helpers: [], tick: 5 }), fumus);
  const unseen = Coven.targetOf(coven, heard, { body: NEX, home: HOME, mages: [], helpers: [], tick: 5 });
  assert.deepEqual([unseen.x, unseen.y, unseen.unseen], [2913, 5215, true]);
});

test("not a shot at her while she kneels: a reaver, or none", () => {
  const heard = { phase: 2, kneltAt: 100 };
  const reaver = { id: data.npcs.reaver };
  const pick = (tick, helpers) => Coven.targetOf(coven, heard, { body: NEX, home: HOME, mages: [], helpers, tick });
  assert.equal(pick(103, [reaver]), reaver);
  assert.equal(pick(103, []), null);
  assert.equal(pick(100 + data.specials.siphon.kneelTicks, []), NEX);
});

test("a good tile: far enough, in sight of her, beside the aisles, apart from the others and off a shadow", () => {
  assert.equal(Coven.shortOf(coven, at(2915, 5200), facts()), 0);
  assert.ok(Coven.shortOf(coven, at(2915, 5203), facts()) > 0, "in the aisle she charges down");
  assert.ok(Coven.shortOf(coven, at(2920, 5205), facts()) > 0, "where her smoke drags it to her");
  assert.ok(Coven.shortOf(coven, at(2915, 5200), facts({ others: [at(2915, 5201)] })) > 0, "beside another player");
  assert.ok(Coven.shortOf(coven, at(2915, 5200), facts({ clear: () => false })) > 0, "behind a pillar");
  assert.ok(Coven.shortOf(coven, at(2915, 5200), facts({ danger: new Set(["2915,5200"]) })) > 0, "on a shadow");
});

test("the nearest tile that gives up the least; company is put up with before a shadow is", () => {
  const tiles = [at(2915, 5200), at(2915, 5203), at(2915, 5206)];
  assert.deepEqual(Coven.standTile(coven, at(2915, 5203), tiles, facts({ danger: new Set(["2915,5200"]) })), { tile: tiles[2], short: 0 });
  const crowded = Coven.standTile(coven, at(2915, 5203), tiles, facts({ others: tiles, danger: new Set(["2915,5203", "2915,5206"]) }));
  assert.deepEqual(crowded.tile, tiles[0]);
});

test("with a shot ready it makes room for a teammate only after that shot; out of her aisle or her reach at once", () => {
  const ready = { ready: true, target: NEX };
  const close = Coven.shortOf(coven, at(2914, 5199), facts({ others: [at(2914, 5200)] }));
  assert.equal(Coven.shootsFirst(close, ready), true);
  assert.equal(Coven.shootsFirst(close, { ...ready, ready: false }), false, "between two shots it steps");
  assert.equal(Coven.shootsFirst(close, { ...ready, target: { ...NEX, unseen: true } }), false);
  const beside = Coven.shortOf(coven, at(2923, 5202), facts());
  assert.equal(Coven.shootsFirst(beside, ready), false, "beside her");
});
