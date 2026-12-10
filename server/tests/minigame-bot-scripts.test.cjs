// Run after `yarn build`: node --test tests/minigame-bot-scripts.test.cjs
// The five minigame bot scripts (plugins/bot-scripts/scripts/minigames): their fill rules, the
// Castle Wars route data, and the rule that the minigames themselves know nothing about bots.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();

const SERVER = path.join(__dirname, "..");
const DIR = "../plugins/bot-scripts/scripts/minigames/";
const LMS = require(DIR + "LastManStanding.BotScripts");
const BH = require(DIR + "BountyHunter.BotScripts");
const SW = require(DIR + "SoulWars.BotScripts");
const PC = require(DIR + "PestControl.BotScripts");
const CW = require(DIR + "CastleWars.BotScripts");
const { ROUTES, stepFloor, stepTiles } = require(DIR + "data/CastleWarsRoutes.BotScripts");

const inside = (tile, [x0, y0, x1, y1], z) =>
  tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);

/** A fill service over a fixed list of players ({ x, y, z, bot }) and bots ({ name, params, at, instanced }). */
function fakeFill({ players = [], bots = [], config = {} } = {}) {
  const f = {
    deployed: [], removed: [],
    config: (key, fallback) => (key in config ? config[key] : fallback),
    playersIn: (box, z) => players.filter((player) => inside(player, box, z)),
    realPlayersIn: (box, z) => f.playersIn(box, z).filter((player) => !player.bot),
    bots: () => bots,
    deploy: (request) => f.deployed.push(request),
    remove: (name) => f.removed.push(name),
  };
  return f;
}

const centre = ([x0, y0, x1, y1], z = 0) => ({ x: (x0 + x1) >> 1, y: (y0 + y1) >> 1, z });

test("every fill rule deploys while a real player waits, removes its idle bots when none does, and obeys its switch", () => {
  const cases = [
    { name: "lms", fill: LMS._test.fill, at: centre(LMS.MODES.casual.waiting, LMS.MODES.casual.plane), switch: "LastManStanding:seedBots", on: true, params: { mode: "casual" } },
    { name: "bh", fill: BH._test.fill, at: centre(BH.ARENA), switch: "BountyHunter:seedBots", on: true, params: {} },
    { name: "sw", fill: SW._test.fill, at: centre(SW.WAITING), switch: "SoulWars:seedBots", on: false, params: {} },
    { name: "pc", fill: PC._test.fill, at: centre(PC.LANDERS.novice.lander), switch: "PestControl:seedBots", on: true, params: { lander: "novice" } },
    { name: "cw", fill: CW._test.fill, at: centre(CW.TEAMS.saradomin.waiting), switch: "CastleWars:seedBots", on: false, params: {} },
  ];
  for (const c of cases) {
    const enabled = { [c.switch]: true };
    const real = { ...c.at, bot: false };

    let f = fakeFill({ players: [real], config: enabled });
    c.fill.run(f);
    assert.equal(f.deployed.length, 1, `${c.name}: one bot a tick while a real player waits`);
    assert.equal(f.removed.length, 0);

    const idle = { name: `${c.name}-1`, params: c.params, at: { x: 0, y: 0, z: 0 }, instanced: false };
    f = fakeFill({ players: [], bots: [idle], config: enabled });
    c.fill.run(f);
    assert.deepEqual(f.removed, [idle.name], `${c.name}: idle bots leave with no real player`);
    assert.equal(f.deployed.length, 0);

    f = fakeFill({ players: [real], config: { [c.switch]: false } });
    c.fill.run(f);
    assert.equal(f.deployed.length + f.removed.length, 0, `${c.name}: switched off does nothing`);

    f = fakeFill({ players: [real] });
    c.fill.run(f);
    assert.equal(f.deployed.length > 0, c.on, `${c.name}: default of ${c.switch} is ${c.on}`);
  }
});

test("a bot does not count as a real player for any fill rule", () => {
  const bot = { ...centre(PC.LANDERS.novice.lander), bot: true };
  const f = fakeFill({ players: [bot] });
  PC._test.fill.run(f);
  assert.equal(f.deployed.length, 0);
});

test("Castle Wars routes lead to the right flag stands", () => {
  const end = (route) => [...stepTiles(route.at(-1)).at(-1).slice(0, 2), stepFloor(route.at(-1))];
  const at = (tile, stand) => tile[0] === stand.x && tile[1] === stand.y && tile[2] === stand.z;
  for (const [team, enemy] of [["saradomin", "zamorak"], ["zamorak", "saradomin"]]) {
    const routes = ROUTES[team];
    assert.ok(at(end(routes.flagOut), CW.TEAMS[enemy].stand), `${team} flagOut ends at the enemy stand`);
    for (const attacker of routes.attackers) assert.ok(at(end(attacker.raid), CW.TEAMS[enemy].stand), `${team} raid ends at the enemy stand`);
    assert.ok(at(end(routes.flagHome), CW.TEAMS[team].stand), `${team} flagHome ends at its own stand`);
    assert.ok(at(end(routes.carryHome), CW.TEAMS[team].stand), `${team} carryHome ends at its own stand`);
    assert.ok(at(end(routes.guardUp), CW.TEAMS[team].stand), `${team} guardUp ends at its own stand`);
  }
});

test("the minigames that bot scripts play know nothing about bots", () => {
  const roots = ["lms", "bountyhunter", "soulwars", "pestcontrol", "castlewars"].map((dir) => path.join(SERVER, "plugins", "minigames", dir));
  const plugins = ["LastManStanding", "BountyHunter", "SoulWars", "PestControl", "CastleWars"].map((name) => path.join(SERVER, "plugins", "minigames", `${name}.plugin.js`));
  const files = [...plugins, ...roots.flatMap((dir) => fs.readdirSync(dir).filter((name) => name.endsWith(".js")).map((name) => path.join(dir, name)))];
  const offenders = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    if (/^Bots\./.test(path.basename(file))) offenders.push(`${path.relative(SERVER, file)}: a bot brain`);
    for (const pattern of [/isPlayerBot/, /bot-turn/, /bot-scripts:control/, /BotScripts/, /seedBots/, /BOT_KEY/]) {
      if (pattern.test(source)) offenders.push(`${path.relative(SERVER, file)}: ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("no minigame checks whether a player is a bot", () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : entry.name.endsWith(".js") ? [full] : [];
  });
  const offenders = walk(path.join(SERVER, "plugins", "minigames"))
    .filter((file) => /isPlayerBot|bot-fight-counts/.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(SERVER, file));
  assert.deepEqual(offenders, []);
});

test("plugins freed of bot checks stay free of them", () => {
  const files = ["plugins/interface/RunAutoEnable.plugin.js"];
  const offenders = files.filter((file) => /isPlayerBot/.test(fs.readFileSync(path.join(SERVER, file), "utf8")));
  assert.deepEqual(offenders, []);
});
