// Run after `yarn build`: node --test tests/gridmaster-rates.test.cjs
// Grid Master's rates: Slayer points, minigame points and boosted drops, for its characters only.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
const attach = require("../plugins/modes/gridmaster/Rates.GridMaster");
const BoostedDrops = require("../plugins/modes/league/BoostedDrops.LeagueMode");
const LeagueCommon = require("../plugins/modes/league/Common.LeagueMode");
const YamaCommon = require("../plugins/bosses/yama/Common.Yama");

const handlers = new Map();
const api = {
  core: {},
  getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
  setWorldProfile: () => {},
  onCustomEvent: (name, handler) => handlers.set(name, handler),
  emitCustomEvent: (name, payload) => handlers.get(name)?.(payload),
};
const grid = { getProfile: () => "gridmaster", getAttribute: () => undefined };
const main = { getProfile: () => "main", getAttribute: () => undefined };
const ask = (name, request) => (handlers.get(name)(request), request);

before(() => {
  LeagueCommon.init(api);
  Common.init(api);
  attach(api);
  // Yama's own plugin api: NpcDrops' read-only description of his table, as far as the cut reads it.
  YamaCommon.init({
    ...api,
    emitCustomEvent(name, payload) {
      if (name === "npc-drops:describe") {
        payload.source = { table: {
          reward_chain: { stages: [{ entries: [{ item_id: 30759 }] }, { entries: [{ item_id: 30803 }] }] },
          tertiary: [{ item_id: 12113 }],
        } };
      }
    },
  });
});

test("Farming's growth rate is the data's 5x, asked by event", () => {
  assert.equal(ask("farming:growth-rate", { rate: 1 }).rate, 5);
});

test("5x Slayer task points", () => {
  assert.equal(ask("slayer:task-reward", { player: grid, multiplier: 1 }).multiplier, 5);
  assert.equal(ask("slayer:task-reward", { player: main, multiplier: 1 }).multiplier, 1);
});

test("4x points in the listed minigames only", () => {
  assert.equal(ask("minigame:points", { player: grid, minigame: "pest-control", points: 5 }).points, 20);
  assert.equal(ask("minigame:points", { player: grid, minigame: "wintertodt", points: 5 }).points, 5);
  assert.equal(ask("minigame:points", { player: main, minigame: "pest-control", points: 5 }).points, 5);
});

test("Tai Bwo Wannai's boost is the favour earned, not the trading sticks it is cashed for (Wiki: \"favour\")", () => {
  assert.equal(ask("minigame:points", { player: grid, minigame: "tai-bwo-wannai-cleanup-favour", points: 10 }).points, 40);
  assert.equal(ask("minigame:points", { player: grid, minigame: "tai-bwo-wannai-cleanup", points: 10 }).points, 10);
});

test("4x the Guardians of the Rift's pearls and the Penance Queen kill count", () => {
  for (const minigame of ["guardians-of-the-rift-pearls", "barbarian-assault-queen-kills"]) {
    assert.equal(ask("minigame:points", { player: grid, minigame, points: 1 }).points, 4, minigame);
  }
});

test("4x listed minigame finds and chompy kills; the gout tuber keeps only its 8x", () => {
  const chance = (player, minigame, kind) => ask("minigame:chance", { player, minigame, kind, multiplier: 1 }).multiplier;
  for (const [minigame, kind] of [["motherlode-mine", "golden-nugget"], ["fossil-island", "fossil"], ["mining-guild", "unidentified-minerals"], ["rogues-den", "lobby-safe"]]) {
    assert.equal(chance(grid, minigame, kind), 4, minigame);
    assert.equal(chance(main, minigame, kind), 1, minigame);
  }
  assert.equal(chance(grid, "tai-bwo-wannai-cleanup", "gout-tuber"), 1);
  // The sack pays what was mined: the boost is the nugget's chance.
  assert.equal(ask("minigame:points", { player: grid, minigame: "motherlode-mine", points: 2 }).points, 2);
  assert.equal(ask("minigame:points", { player: grid, minigame: "trouble-brewing", points: 50 }).points, 200);
  assert.equal(ask("big-chompy-bird-hunting:kill-credit", { player: grid, kills: 1 }).kills, 4);
  assert.equal(ask("big-chompy-bird-hunting:kill-credit", { player: main, kills: 1 }).kills, 1);
});

test("8x on a boosted item: older rows, and the newer bosses only Grid Master's page lists", () => {
  for (const [source, item] of [["Abyssal demon", "Abyssal whip"], ["Yama", "Oathplate helm"], ["Doom of Mokhaiotl", "Avernic treads"], ["Eldric the Ice King", "Deadeye prayer scroll"]]) {
    const rule = BoostedDrops.rule(grid, source);
    assert.equal(rule?.multiplier, 8, source);
    assert.ok(rule.pattern.test(item), item);
    assert.equal(BoostedDrops.rule(main, source), null);
  }
  assert.equal(BoostedDrops.rule(grid, "Abyssal demon").pattern.test("Coins"), false);
});

test("the newer rows are Grid Master's alone", () => {
  for (const type of [3, 4, 5, 6]) assert.equal(BoostedDrops.patternsFor(type, "Yama").some((pattern) => pattern.test("Dossier")), false, `league ${type}`);
});

test("shops keep their stock, and Pest Control and Soul Wars sell a Grid Master no experience", () => {

  const player = { getProfile: () => "gridmaster" };
  const main = { getProfile: () => "main" };
  assert.equal(ask("shop:keep-stock", { player, keep: false }).keep, true);
  assert.equal(ask("shop:keep-stock", { player: main, keep: false }).keep, false);
  assert.equal(ask("minigame:xp-reward", { player, minigame: "soul-wars", allow: true }).allow, false);
  assert.equal(ask("minigame:xp-reward", { player: main, minigame: "soul-wars", allow: true }).allow, true);
});

test("Yama rolls only his unique table for a Grid Master (Wiki Boosted drops: \"Yama ONLY rolls drops from the unique table\")", () => {
  const kill = (player, fight = {}) => {
    const drops = [{ itemId: 995, amount: 1000 }, { itemId: 30803, amount: 1 }, { itemId: 565, amount: 200 }, { itemId: 12113, amount: 1 }];
    ask("npc-drops:add", { player, npc: { __yamaFight: fight }, npcId: 14176, drops });
    return drops.map((row) => row.itemId);
  };
  assert.deepEqual(kill(grid), [30803, 12113], "no contract: the standard rows go");
  assert.deepEqual(kill(grid, { contract: { key: "familiar-acquisition" }, rules: { loot: "yama" } }), [30803, 12113], "a contract that rolls his loot as usual");
  assert.deepEqual(kill(main), [995, 30803, 565, 12113], "a main character keeps the standard table");
  // Another NPC's roll is not Yama's.
  const other = [{ itemId: 995, amount: 1 }];
  ask("npc-drops:add", { player: grid, npc: {}, npcId: 1, drops: other });
  assert.equal(other.length, 1);
});
