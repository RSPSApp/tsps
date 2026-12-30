// Run after `yarn build`: node --test tests/boss-fighter-inferno.test.cjs
//
// What the boss_fighter goes by in the Inferno: behind TzKal-Zuk's moving shield, whom of a set to shoot, when to hold off its last
// part, and healing with a carried weapon's special. All 69 waves are in boss-fighter-bosses.test.cjs.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { NpcIdentifiers: N } = require("../dist/util/NpcIdentifiers");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
const { shelter, pathOf } = require("../plugins/bots/bot-scripts/boss-fighter/Shelter.BotScripts");
const { hasten, siphon, sparing } = require("../plugins/bots/bot-scripts/boss-fighter/Siphon.BotScripts");
const Siege = require("../plugins/bots/bot-scripts/boss-fighter/Siege.BotScripts");
const Supplies = require("../plugins/bots/bot-scripts/boss-fighter/Supplies.BotScripts");
const Stand = require("../plugins/bots/bot-scripts/boss-fighter/Stand.BotScripts");
const { remembered } = require("../plugins/bots/bot-scripts/boss-fighter/Waves.BotScripts");

const facts = DataServer.bossFight("TzKal-Zuk");
const { finale, monsters } = facts.horde;
/** Nothing it carries heals by its special. */
const DATA_WITHOUT_SPECIALS = { server: { special: () => null, slots: { weapon: 3 } }, db: { item: () => null } };
const BLOWPIPE = 12926;
const BOW = 20997;
const WEST = finale.shield.walls[0];

const open = Stand.mapOf({ blocked: () => false, clear: () => true });
const foe = (id, more = {}) => ({ npc: { index: id, id, x: 2268, y: 5364, size: 1, hitpoints: 200, ...more.npc }, monster: monsters[id], onMe: !!more.onMe });
const zuk = (hitpoints, npc = {}) => foe(N.TZKAL_ZUK, { npc: { hitpoints, size: 7, ...npc } });
const glyph = (x, hitpoints = 600) => ({ id: finale.shield.npc, x, y: 5360, hitpoints, maxHitpoints: 600 });
const look = (visit, foes, tick, { x = WEST, health, projectiles = [] } = {}) => shelter(visit, finale, { foes, tick, npcs: [glyph(x, health)], projectiles });

test("the shield's way is known ahead: it rests at a wall and turns", () => {
  const visit = {};
  look(visit, [zuk(1200)], 100, { x: WEST + 3 });
  look(visit, [zuk(1200)], 101, { x: WEST + 2 });
  const path = pathOf(visit.finale, finale, 101);
  const { rests } = finale.shield;
  assert.deepEqual(path.slice(0, 3), [WEST + 2, WEST + 1, WEST]);
  assert.deepEqual(path.slice(2, 2 + rests), Array(rests).fill(WEST), "it stands at the wall");
  assert.equal(path[2 + rests], WEST + 1, "and comes back");
});

test("in the open costs dear on the tick of a blow, behind the shield nothing", () => {
  const visit = {};
  look(visit, [zuk(1200)], 100);
  const tick = 100 + finale.first;
  const bad = look(visit, [zuk(1200, { animation: finale.animation, animationTick: tick })], tick);
  const middle = WEST + 1;
  const blow = finale.every;
  assert.equal(visit.finale.blowAt, tick + blow);
  const path = pathOf(visit.finale, finale, tick);
  assert.equal(bad(path[blow] + 1, finale.shield.rows[0], blow), 0, "behind it");
  assert.ok(bad(path[blow] + 9, finale.shield.rows[0], blow) > 50, "beside it");
  assert.equal(bad(middle + 9, finale.shield.rows[0], 2), 0, "between two blows it may be anywhere");
});

test("of a set the mage comes first, and the other is left to the shield until that is dead or the shield is worn", () => {
  const set = () => [zuk(1200), foe(N.JAL_XIL_2, { npc: { hitpoints: 125 } }), foe(N.JAL_ZEK_2, { npc: { hitpoints: 220 } })];
  const fresh = set();
  look({}, fresh, 100);
  const [, xil, zek] = fresh;
  assert.equal(zek.leave, false);
  assert.equal(xil.leave, true);
  assert.ok(zek.order < monsters[N.TZKAL_ZUK].order);

  const worn = set();
  look({}, worn, 100, { health: 100 });
  assert.equal(worn[1].leave, false);
  assert.ok(worn[2].order < worn[1].order, "the mage first still");
});

test("with both of a set on the player, the one its prayer is not for goes first", () => {
  const both = [zuk(1200), { ...foe(N.JAL_XIL_2, { onMe: true }), hits: 46 }, { ...foe(N.JAL_ZEK_2, { onMe: true }), hits: 70 }];
  look({}, both, 100, { health: 200 });
  assert.ok(both[1].order < monsters[N.JAL_ZEK_2].order, "the ranger, whose shots hurt");
  assert.equal(both[2].order, undefined, "the mage, prayed against, in its own place");
});

test("one that others heal is not shot before they are drawn off it", () => {
  const jad = foe(N.JALTOK_JAD_2, { npc: { hitpoints: 300 } });
  look({}, [zuk(470), jad], 100);
  assert.equal(jad.order, undefined);
});

test("it holds off the last part while others are due before it is done, and goes on once they are dead", () => {
  const visit = {};
  const left = finale.rages + 30;
  look(visit, [zuk(1200)], 100);
  const { sets } = finale;
  assert.equal(visit.finale.setAt, 100 + sets.first);
  const early = zuk(left);
  look(visit, [early], 110);
  assert.equal(visit.finale.setAt, 100 + sets.first + sets.late.by, "later by what being hurt puts it off");
  assert.equal(early.leave, false, "far off: it goes on");
  const soon = zuk(left);
  look(visit, [soon], visit.finale.setAt - 20);
  assert.equal(soon.leave, true, "due soon: it waits");
  const at = visit.finale.setAt;
  const meanwhile = zuk(left);
  look(visit, [meanwhile, foe(N.JAL_ZEK_2)], at);
  assert.equal(meanwhile.leave, true);
  assert.equal(visit.finale.setAt, at + sets.every);
  const after = zuk(left);
  look(visit, [after], at + 100);
  assert.equal(after.leave, false, "dead: it goes on");
});

test("enraged and nearly dead, it is finished before those it has just called are seen to", () => {
  const from = { x: 2262, y: 5363 };
  const drawnOff = [{ id: finale.fire.projectile, from, to: { x: 2262, y: 5357 }, tick: 99, target: null }];
  const last = (hitpoints, projectiles = drawnOff) => {
    const foes = [zuk(hitpoints), foe(N.JAL_MEJJAK, { npc: from }), foe(N.JAL_ZEK_2), foe(N.JAL_XIL_2)];
    look({}, foes, 100, { projectiles });
    return foes;
  };
  const [boss, , ...called] = last(90);
  assert.deepEqual([boss.leave, ...called.map(({ leave }) => leave)], [false, true, true]);
  assert.equal(last(400)[2].leave, false, "with much of it left, the mage first");
  assert.equal(last(90, [])[2].leave, false, "still healed, a shot at it is none");
});

test("a healer whose fire goes to the floor has been drawn off, and is not shot again", () => {
  const from = { x: 2262, y: 5363 };
  const shotAt = (target) => {
    const healer = foe(N.JAL_MEJJAK, { npc: from });
    const boss = zuk(200);
    look({}, [boss, healer], 100, { projectiles: [{ id: finale.fire.projectile, from, to: { x: 2262, y: 5357 }, tick: 99, target }] });
    return { healer, boss };
  };
  const healing = shotAt({ npc: 1 });
  assert.equal(healing.healer.leave, false);
  assert.equal(healing.boss.healed, true);
  const drawn = shotAt(null);
  assert.equal(drawn.healer.leave, true);
  assert.equal(drawn.boss.healed, false);
});

/** TzKal-Zuk's healers at their four places, by their x. */
const healers = () => [2262, 2266, 2276, 2280].map((x, index) => foe(N.JAL_MEJJAK, { npc: { x, y: 5363, index: 50 + index } }));
const EAST = finale.shield.walls[1];

test("it brings the healers out only as the shield comes to a wall, from where it passes all four in one go", () => {
  const visit = {};
  const middle = (WEST + EAST) >> 1;
  const tick = 100;
  const left = finale.rages + 30;
  look(visit, [zuk(1200)], tick, { x: middle - 1 });
  const midway = zuk(left);
  look(visit, [midway], tick + 1, { x: middle });
  assert.equal(midway.leave, true, "half of them would be behind it");
  look(visit, [zuk(left)], tick + 2, { x: EAST - 3 });
  const near = zuk(left);
  look(visit, [near], tick + 3, { x: EAST - 2 });
  assert.equal(near.leave, false);
});

test("of the healers it goes for one at a time, in the order the shield passes them, and one shot at counts as drawn off at once", () => {
  const goesFor = (from, to, fired) => {
    const visit = { finale: undefined, fired };
    look(visit, [zuk(200)], 100, { x: from });
    const four = healers();
    look(visit, [zuk(200), ...four], 101, { x: to });
    return four.filter(({ leave }) => !leave).map(({ npc }) => npc.x);
  };
  assert.deepEqual(goesFor(WEST + 1, WEST + 2), [2262], "on its way east");
  assert.deepEqual(goesFor(EAST - 4, EAST - 5), [2280], "on its way west");
  assert.deepEqual(goesFor(EAST - 2, EAST - 1), [2280], "about to turn");
  assert.deepEqual(goesFor(WEST + 1, WEST + 2, new Map([[50, 99]])), [2266], "the first has been shot at");
  assert.deepEqual(goesFor(WEST + 1, WEST + 2, new Map([[50, 60]])), [2262], "long ago and it still heals: again");
});

test("what a monster had left is remembered once its health bar is gone, for that one only", () => {
  const visit = {};
  const npc = { index: 4, id: N.JAL_XIL, hitpoints: 125 };
  assert.equal(remembered(visit, { ...npc, healthShown: false }, 1).hitpoints, 125);
  assert.equal(remembered(visit, { ...npc, hitpoints: 58, healthShown: true }, 2).hitpoints, 58);
  assert.equal(remembered(visit, { ...npc, healthShown: false }, 3).hitpoints, 58);
  assert.equal(remembered(visit, { ...npc, healthShown: false }, 9).hitpoints, 125, "out of sight for a while: another one");
});

/** An SDK with a bow in hand and a charged blowpipe in the bag, `energy` special energy. */
function armed(energy) {
  const clicks = [];
  let weapon = BOW;
  const read = {
    self: () => 1, specialEnergy: () => energy, specialActive: () => false,
    equipment: () => [null, null, null, { id: weapon }], inventory: () => [{ id: weapon === BOW ? BLOWPIPE : BOW, amount: 1 }],
    getInventory: () => [{ id: weapon === BOW ? BLOWPIPE : BOW, slot: 0 }],
  };
  const write = new Proxy({}, { get: (_, name) => (...args) => { clicks.push(name); if (/equip|wear|wield|item/i.test(name)) weapon = BLOWPIPE; return args; } });
  return { clicks, sdk: { client: { read, write, queries: {} }, data: { server: { slots: { weapon: 3, shield: 5 }, special: (id) => (id === BLOWPIPE ? { drain: 50, healRatio: 0.5 } : null) }, db: { item: () => ({ ranged: { distance: 5 } }) } } } };
}
const bat = { npc: { index: 9, hitpoints: 60 }, body: { x: 103, y: 100, size: 1, uses: "ranged", range: 4 } };

test("a hurt player draws the weapon whose special heals, but not when it must soon be elsewhere", () => {
  const hurt = { x: 100, y: 100, hitpoints: 50, maxHitpoints: 99 };
  const how = { map: open, foes: [bat], me: hurt, loads: 1, tick: 5, distance: 10 };
  assert.equal(siphon(armed(100).sdk, {}, how).shot, true);
  assert.equal(siphon(armed(100).sdk, {}, { ...how, bad: (x, y, ahead) => (ahead === 4 ? 80 : 0) }).shot, false, "a blow falls here in four ticks");
  assert.equal(siphon(armed(100).sdk, {}, { ...how, bad: (x, y, ahead) => (ahead === 12 ? 80 : 0) }).shot, true, "that is time enough");
  assert.equal(siphon(armed(20).sdk, {}, how).shot, false, "not enough energy");
  assert.equal(siphon(armed(100).sdk, {}, { ...how, me: { ...hurt, hitpoints: 97 } }).shot, false, "not hurt");
});

test("for the healers it takes the quicker weapon in hand, and its own again after", () => {
  const speeds = { [BOW]: 6, [BLOWPIPE]: 3 };
  const quicker = (bySpeed) => {
    const { sdk, clicks } = armed(0);
    sdk.data.db.item = (id) => ({ ranged: { distance: 5 }, attackSpeed: bySpeed[id] });
    return { sdk, clicks, visit: {} };
  };
  const { sdk, clicks, visit } = quicker(speeds);
  assert.equal(hasten(sdk, visit, false, 10), null);
  assert.equal(clicks.length, 0, "nothing to hurry for");
  assert.deepEqual(hasten(sdk, visit, true, 10), { distance: 5, every: 2 });
  assert.equal(clicks.length, 1);
  assert.deepEqual(hasten(sdk, visit, true, 10), { distance: 5, every: 2 });
  assert.equal(clicks.length, 1, "it is in hand");
  assert.deepEqual(hasten(sdk, visit, false, 10), { distance: 10, every: 5 }, "its own reach once more");
  assert.equal(clicks.length, 2);
  const slow = quicker({ [BOW]: 3, [BLOWPIPE]: 3 });
  assert.equal(hasten(slow.sdk, slow.visit, true, 10), null, "no quicker: it keeps its own");
  assert.equal(slow.clicks.length, 0);
});

test("the last one left is spared to heal on, unless it raises others or is alone no longer", () => {
  const hurt = { hitpoints: 50, maxHitpoints: 99 };
  const { sdk } = armed(100);
  assert.equal(sparing(sdk, hurt, [bat]), true);
  assert.equal(sparing(sdk, hurt, [bat, bat]), false);
  assert.equal(sparing(sdk, { hitpoints: 95, maxHitpoints: 99 }, [bat]), false);
  assert.equal(sparing(sdk, hurt, [{ ...bat, body: { ...bat.body, raises: true } }]), false);
});

test("under one that strikes with either style is no place to stay: it shuffles off and strikes from beside", () => {
  const zek = { x: 100, y: 100, size: 4, order: 7, hitpoints: 200, uses: "magic", close: "melee", range: 15, hits: 70, every: 4, waits: 0 };
  const cost = (x, y) => Stand.costOf(open, [zek], { x, y, steps: 0, from: null }, { reach: 0 });
  assert.ok(cost(101, 101) > cost(110, 101) + 10);
});

test("Auto Retaliate, which walks it out from behind its cover, is off for the fight and back on after it, if it was on", () => {
  let on = true;
  const clicks = [];
  const sdk = { client: { read: { self: () => 1, autoRetaliate: () => on }, write: { setAutoRetaliate: (value) => { on = value; clicks.push(value); } } } };
  const state = {};
  Siege.standFirm(sdk, state);
  Siege.standFirm(sdk, state);
  Siege.atEase(sdk, state);
  Siege.atEase(sdk, state);
  assert.deepEqual(clicks, [false, true]);
  on = false;
  Siege.standFirm(sdk, state);
  Siege.atEase(sdk, state);
  assert.deepEqual(clicks, [false, true], "one who has it off keeps it off");
});

test("the next pair is counted by the pair alone: not from a Jad's coming, and again when the last pair still stands", () => {
  const { sets } = finale;
  const visit = {};
  look(visit, [zuk(1200)], 100);
  const due = visit.finale.setAt;
  // A Jad comes long before they are due: they come no later for it.
  look(visit, [zuk(700), foe(N.JALTOK_JAD_2)], due - 40);
  assert.equal(visit.finale.setAt, due);
  look(visit, [zuk(700), foe(N.JAL_ZEK_2)], due);
  assert.equal(visit.finale.setAt, due + sets.every);
  // One of them stands all along: nobody new comes, and the count starts again.
  for (let tick = due + 1; tick <= due + sets.every + 1; tick++) look(visit, [zuk(700), foe(N.JAL_ZEK_2)], tick);
  assert.equal(visit.finale.setAt, due + sets.every * 2);
});

test("with a pair due it waits before the last part, though a Jad came and died meanwhile", () => {
  const visit = {};
  const left = finale.rages + 30;
  look(visit, [zuk(1200)], 100);
  look(visit, [zuk(1200), foe(N.JAL_ZEK_2)], visit.finale.setAt);
  look(visit, [zuk(470), foe(N.JALTOK_JAD_2)], visit.finale.setAt - 150);
  const boss = zuk(left);
  look(visit, [boss], visit.finale.setAt - 20);
  assert.equal(boss.leave, true);
});

test("leaving all of them alone makes it no more eager: after a long wait it stays behind the shield for the first of the pair", () => {
  const me = { x: 2282, y: 5356, hitpoints: 99, maxHitpoints: 99, targetIndex: -1 };
  const clicks = [];
  const read = { self: () => 1, autoRetaliate: () => false, getInventory: () => [], equipment: () => [] };
  const sdk = { data: DATA_WITHOUT_SPECIALS, client: { read, queries: { attackDelay: () => 0 }, write: { walk: (x) => clicks.push(x), interactNpc() {} } } };
  const fight = { pray() {}, clickDue: () => true, attackDue: () => true };
  const state = { visit: {} };
  const blow = finale.hits * 0.6;
  const step = (tick, foes, blowAt) => Siege.siege({ sdk, state }, { flicks: true }, fight, me, tick, {
    map: open, foes, own: "ranged", distance: 10, every: 5, shot: 25, worth: 7, share: 0.3,
    bad: (x, _y, ahead) => (x < 2281 && (tick + ahead === blowAt || tick + ahead + 1 === blowAt) ? blow : 0),
  });
  const body = (more) => ({ x: 2268, y: 5364, size: 7, order: 20, hitpoints: 270, uses: "magic", hits: 0, waits: 99, every: 10, still: true, ...more });
  const boss = { npc: { index: 1, hitpoints: 270 }, body: body({ leave: true }) };
  for (let tick = 100; tick < 400; tick++) step(tick, [boss], Infinity);
  // The first of the pair stands just out of reach, two ticks before the next blow.
  step(400, [boss, { npc: { index: 2, hitpoints: 220 }, body: body({ x: 2266, y: 5351, size: 4, order: 1, hitpoints: 220 }) }], 402);
  assert.deepEqual(clicks, []);
});

test("one it leaves alone it stops shooting at: once clicked, a player goes on by itself", () => {
  const walks = [];
  const read = { self: () => 1, autoRetaliate: () => false, getInventory: () => [], equipment: () => [] };
  const sdk = { data: DATA_WITHOUT_SPECIALS, client: { read, queries: { attackDelay: () => 3 }, write: { walk: (x, y) => walks.push([x, y]), interactNpc() {} } } };
  const fight = { pray() {}, clickDue: () => true, attackDue: () => true };
  const boss = (leave) => ({ npc: { index: 7, hitpoints: 270 }, body: { x: 2268, y: 5364, size: 7, order: 20, hitpoints: 270, uses: "magic", hits: 0, waits: 99, every: 10, still: true, leave } });
  const step = (leave, targetIndex) => {
    walks.length = 0;
    Siege.siege({ sdk, state: { visit: {} } }, { flicks: true }, fight, { x: 2270, y: 5356, hitpoints: 99, maxHitpoints: 99, targetIndex }, 100, { map: open, foes: [boss(leave)], own: "ranged", distance: 10, every: 5, shot: 25, worth: 7, share: 0.3 });
    return walks.map((tile) => tile.join());
  };
  assert.deepEqual(step(true, 7), ["2270,5356"], "a click on its own tile");
  assert.deepEqual(step(true, -1), [], "it was not shooting");
});

test("what lifts its level is saved for TzKal-Zuk: in the waves before him it drinks no further than two potions", () => {
  const drinks = (potions, keeps) => {
    const clicks = [];
    const read = {
      self: () => 1, level: () => 99, maxLevel: () => 99, inventory: () => potions.map((id) => ({ id, amount: 1 })),
      getInventory: () => potions.map((id, slot) => ({ id, slot })), getPlayer: () => ({ prayerPoints: 99, maxPrayerPoints: 99 }),
    };
    const write = new Proxy({}, { get: (_, name) => (...args) => clicks.push([name, ...args]) });
    const names = { 2444: "Ranging potion(4)", 169: "Ranging potion(3)" };
    const sdk = { client: { read, write, queries: { onCooldown: () => false } }, data: { server: { potionName: (id) => names[id].replace(/\(\d\)$/, "") }, db: { item: (id) => ({ name: names[id] }) } } };
    Supplies.sustain(sdk, "ranged", false, false, 28, keeps);
    return clicks.length;
  };
  assert.equal(drinks([2444, 2444, 169], 8), 1);
  assert.equal(drinks([2444, 2444], 8), 0, "the last two are for him");
  assert.equal(drinks([2444, 2444], 0), 1, "and he is here");
});

test("the pair TzKal-Zuk calls shoots as far as it does in the fight, and its mage raises nobody", () => {
  const { RANGES } = require("../plugins/minigames/inferno/Monsters.Inferno");
  for (const id of [N.JAL_ZEK, N.JAL_XIL]) assert.equal(monsters[id].range, RANGES.LONG_RANGE);
  for (const id of [N.JAL_ZEK_2, N.JAL_XIL_2]) assert.equal(monsters[id].range, RANGES.ZUK_WAVE_RANGE);
  assert.equal(monsters[N.JAL_ZEK].raises, true);
  assert.equal(monsters[N.JAL_ZEK_2].raises, undefined);
});
