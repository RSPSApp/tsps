// Run after `yarn build`: node --test tests/pete-kayers-showcase.test.cjs
//
// The six who practise around the arena of Special Attacks: every plugin loaded, real clicks, and each tick in the
// server's own order: the challenge's task, then the NPCs' turn (the hits that land on them), then the player's.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, mock, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-showcase");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Special = require("../plugins/minigames/petekayer/Special.PeteKayer");

const { showcase } = Common.data.special;
const NAMES = ["Daniel", "Rowenna", "Adam", "Kimmie", "Jack", "Kate"];
const BESIDE_PETE = [3139, 3631];
const [HIDE, ATTACK, QUICK_EXIT] = [1, 2, 3];
/** A player's attack: [the item, its animation, the graphic on the attacker, the one on who is struck, what flies between them]. */
const GODSWORD = ["Armadyl godsword", 7045, null, null, []];
const MAUL = ["Granite maul", 1667, 340, null, []];
const CLAWS = ["Dragon claws", 7514, 1171, null, []];
const DARK_BOW = ["Dark bow", 426, 1111, 1100, [1099, 1120, 1099, 1120]];
const THROWNAXE = ["Dragon thrownaxe", 7521, 1317, 1318, [1319]];
const WHIP = ["Abyssal whip", 1658, null, null, []];
const DAGGER = ["Dragon dagger(p++)", 1062, 252, null, []];
/** What each uses on whom, as their Wiki pages have it, and how many hits that makes. */
const COMBINATIONS = {
  Daniel: ["Rowenna", [GODSWORD, MAUL], 3],
  Rowenna: ["Daniel", [MAUL, GODSWORD], 3],
  Adam: ["Kimmie", [CLAWS, MAUL], 5],
  Kimmie: ["Adam", [DARK_BOW, THROWNAXE], 3],
  Jack: ["Kate", [WHIP, DAGGER], 3],
  Kate: ["Jack", [WHIP, DAGGER], 3],
};
const WOMEN = ["Rowenna", "Kimmie", "Kate"];
/** Where to write the turns down: set for the second run of this file, in a world without the special attacks. */
const TURNS = process.env.PETE_KAYERS_SHOWCASE_TURNS;

let core;
let cycle = 1000;
let next = 6500;
let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  if (TURNS) switchOff("SpecialAttacks");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
  new NpcDefinitionLoader().load(); // As GameBuilder does.
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

/** As `"plugins": { name: false }` in the world's settings does. */
function switchOff(name) {
  const settings = require("../dist/game/definition/WorldDefinition");
  const { readWorldConfig } = settings;
  mock.method(settings, "readWorldConfig", (...args) => {
    const world = readWorldConfig(...args);
    return { ...world, plugins: { ...world.plugins, [name]: false } };
  });
}

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("showqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c };
}

function begin(f) {
  const session = Session.start(f.p, Common.row(Special.NAME), Special.begin);
  f.p.setNeedsPlacement(false);
  return session;
}

/** One server tick; `clicks` are made in the player's own turn, after the challenge's task has run. */
async function tick(f, session, ...clicks) {
  core.TaskManager.process();
  takeAway();
  f.p.setNeedsPlacement(false);
  cycle++;
  for (const npc of [...session.npcs]) npc.process();
  for (const click of clicks) {
    await f.c.dispatch([click]);
    f.c.processTurnPackets();
  }
  f.p.process();
  core.World.getNpcs().releaseHeldSlots();
}

/** As the server does each tick: whoever was removed leaves the world. */
function takeAway() {
  for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc);
}

const npcOption = (npc, clickType) => ({ type: "npc_option", index: npc.getIndex(), clickType });
const nameOf = (npc) => core.CacheDefinitions.getNpc(npc.getId()).name;
const six = (session) => [...session.npcs].filter((npc) => npc.getId() >= 16619 && npc.getId() <= 16624);
const named = (session, name) => six(session).find((npc) => nameOf(npc) === name);
const names = (session) => six(session).map(nameOf).sort();
const without = (...gone) => NAMES.filter((name) => !gone.includes(name)).sort();

/** Clicks Hide from wherever the player is, once, and waits until they have walked there. */
async function hide(f, session, npc) {
  await tick(f, session, npcOption(npc, HIDE));
  for (let i = 0; i < 20 && session.npcs.has(npc); i++) await tick(f, session);
  assert.equal(session.npcs.has(npc), false, nameOf(npc));
}

/** The model of an item in a man's or a woman's hand. */
function worn(itemName, name) {
  const { CacheDefinitions, ItemDefinition } = core;
  for (let id = 0; id < 30000; id++) {
    if (ItemDefinition.forId(id)?.getName?.() !== itemName) continue;
    const item = CacheDefinitions.getItem(id);
    if (item.maleModel > 0) return WOMEN.includes(name) ? item.femaleModel : item.maleModel;
  }
  return assert.fail(itemName);
}

/** Every projectile from here on: who throws it at whom, and all that tells its flight. */
function watchFlights(t) {
  const flights = [];
  const { Projectile } = core;
  const { createProjectile } = Projectile;
  t.mock.method(Projectile, "createProjectile", (from, to, ...numbers) => {
    const projectile = createProjectile.call(Projectile, from, to, ...numbers);
    const { sendProjectile } = projectile;
    projectile.sendProjectile = function () {
      const { projectileId, delay, speed, startHeight, endHeight, angle, progress } = this;
      flights.push({ from, to, flight: { projectileId, delay, speed, startHeight, endHeight, angle, progress } });
      return sendProjectile.call(this);
    };
    return projectile;
  });
  return flights;
}

/** What each of them does from here on: [tick, who, animation, model in hand], what is shown on whom, and what lands. */
function watch(session) {
  const seen = { made: [], shown: [], landed: [] };
  for (const npc of six(session)) {
    const name = nameOf(npc);
    const { performAnimation, performGraphic, performGraphicInSlot, decrementHealth } = npc;
    npc.performAnimation = function (animation) {
      const [{ slot, modelId }] = this.getModelCustomisationForUpdate();
      assert.equal(slot, showcase.weaponSlot);
      seen.made.push([session.tick, name, animation.getId(), modelId]);
      return performAnimation.call(this, animation);
    };
    npc.performGraphic = function (graphic) {
      seen.shown.push([session.tick, name, graphic.getId()]);
      return performGraphic.call(this, graphic);
    };
    npc.performGraphicInSlot = function (slot, graphic) {
      assert.notEqual(slot, 0);
      seen.shown.push([session.tick, name, graphic.getId()]);
      return performGraphicInSlot.call(this, slot, graphic);
    };
    npc.decrementHealth = function (hit) {
      seen.landed.push([session.tick, name, hit.getDamage()]);
      return decrementHealth.call(this, hit);
    };
  }
  return seen;
}

test("all six stand around the arena from the start, clear of everybody else's place", async (t) => {
  const f = actor(t);
  const session = begin(f);
  assert.deepEqual(names(session), without());
  const { special, arena } = Common.data;
  const others = [arena.player, arena.pete, ...[...special.stages.flatMap(({ foes }) => foes), ...special.practice.fighters.entries].map(([, tile]) => tile)].map(String);
  const { tiles } = special.practice.roam;
  const [kevinX, kevinY] = arena.opponent;
  for (const pair of showcase.pairs) {
    const [[x1, y1], [x2, y2]] = pair.map(({ tile }) => tile);
    assert.equal(Math.abs(x1 - x2) + Math.abs(y1 - y2), 1, "the two of a pair stand next to each other");
    for (const { npc: name, tile } of pair) {
      const npc = six(session).find((one) => one.getId() === core.CacheDefinitions.getNpcId(name));
      assert.equal(npc.getLocation().equals(session.area.at(tile)), true, name);
      assert.equal(others.includes(String(tile)), false, name);
      assert.equal(Math.max(Math.abs(tile[0] - kevinX), Math.abs(tile[1] - kevinY)) > tiles, true, `${name} is out of Kevin's way`);
      const at = npc.getLocation();
      assert.equal([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => Session.free(session, at, dx, dy)), true, `${name} stands on open ground`);
      assert.deepEqual([npc.getHitpoints(), npc.getDefinition().isAttackable()], [1000, false]);
      const partner = pair.find((one) => one.npc !== name);
      assert.equal(npc.getPositionToFace().equals(session.area.at(partner.tile)), true, `${name} faces the partner`);
    }
  }
});

test("each shows the partner what the Wiki has them show, in turn, and strikes nobody else", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const health = f.p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  const seen = watch(session);
  const flights = watchFlights(t);
  for (let i = 0; i < 5 * showcase.turnTicks - 1; i++) await tick(f, session);
  for (const [name, [partner, moves, hits]] of Object.entries(COMBINATIONS)) {
    const expected = moves.map(([item, animation]) => [animation, worn(item, name)]);
    const made = seen.made.filter(([, who]) => who === name);
    assert.deepEqual(made.map(([, , ...move]) => move), [...expected, ...expected], name);
    const [from, to] = [made[0][0], made[1][0] + 4];
    assert.equal(seen.made.some(([at, who]) => who === partner && at >= from && at <= to), false, `${partner} waits meanwhile`);
    const during = (list, whom) => list.filter(([at, who]) => who === whom && at >= from && at <= to);
    assert.deepEqual(during(seen.shown, name).map(([, , id]) => id), moves.map(([, , own]) => own).filter(Boolean), name);
    assert.deepEqual(during(seen.shown, partner).map(([, , id]) => id), moves.map(([, , , other]) => other).filter(Boolean), partner);
    assert.equal(during(seen.landed, partner).length, hits, `${name}'s hits on ${partner}`);
    const thrown = flights.filter(({ from: by }) => by === named(session, name));
    const twice = [...moves, ...moves].flatMap(([, , , , between]) => between);
    assert.deepEqual(thrown.map(({ flight }) => flight.projectileId), twice, `what ${name} throws`);
    assert.equal(thrown.every(({ to: whom }) => whom === named(session, partner)), true, `${name} throws at ${partner}`);
  }
  while (session.tick % showcase.turnTicks !== showcase.readyAt) await tick(f, session);
  assert.equal(six(session).some((npc) => npc.getModelCustomisationForUpdate()?.length > 0), false, "in between they hold their own");
  assert.equal(six(session).every((npc) => npc.getHitpoints() === 1000), true, "and are whole again");
  assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS), health);
});

test("Kimmie's bow and axe look as a player's do from where she stands", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const [adam, kimmie] = ["Adam", "Kimmie"].map((name) => named(session, name));
  const { Ammunition, CombatSpecial, Equipment, Item, ItemIdentifiers, RangedWeapon, WeaponInterfaceManager } = core;
  /** Animation and graphics of each move; one that covers another in the same tick is the one seen. */
  const look = (who, seen) => {
    for (const method of ["performAnimation", "performGraphic", "performGraphicInSlot"]) {
      const real = who[method];
      who[method] = function (...args) {
        const { id, delay, height } = args.at(-1);
        seen.at(-1)[[method, ...args.slice(0, -1)]] = { id, delay, height };
        return real.apply(this, args);
      };
    }
    return seen;
  };
  const flights = watchFlights(t);
  const hers = look(kimmie, [{}]);
  for (let i = 0; i < 3 * showcase.turnTicks && hers.length < 3; i++) {
    await tick(f, session);
    if (Object.keys(hers.at(-1)).length > 0) hers.push({});
  }
  const own = look(f.p, []);
  f.p.setLocation(kimmie.getLocation().clone());
  for (const [weapon, ammunition] of [[ItemIdentifiers.DARK_BOW, Ammunition.DRAGON_ARROW], [ItemIdentifiers.DRAGON_THROWNAXE, Ammunition.DRAGON_THROWNAXE]]) {
    f.p.getEquipment().set(Equipment.WEAPON_SLOT, new Item(weapon, 10));
    f.p.getEquipment().set(Equipment.AMMUNITION_SLOT, new Item(ammunition.getItemId(), 10));
    WeaponInterfaceManager.assign(f.p);
    f.p.setSpecialPercentage(100);
    f.p.getCombat().setRangedWeapon(RangedWeapon.getFor(f.p));
    f.p.getCombat().setAmmunition(ammunition);
    own.push({});
    CombatSpecial.getForWeaponId(weapon).getCombatMethod().start(f.p, adam);
  }
  const thrownBy = (who) => flights.filter(({ from, to }) => from === who && to === adam).map(({ flight }) => flight);
  assert.equal(thrownBy(f.p).length, 5);
  assert.deepEqual(thrownBy(kimmie), thrownBy(f.p));
  assert.deepEqual(hers.slice(0, 2), own);
});

test("Hide takes one away for this attempt, and the partner leaves off", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const kimmie = named(session, "Kimmie");
  await hide(f, session, kimmie);
  await tick(f, session);
  assert.deepEqual(names(session), without("Kimmie"));
  assert.equal(kimmie.isRegistered(), false);

  const seen = watch(session);
  for (let i = 0; i < 3 * showcase.turnTicks; i++) await tick(f, session);
  assert.deepEqual([...new Set(seen.made.map(([, who]) => who))].sort(), without("Kimmie", "Adam"));

  const left = six(session);
  Session.end(f.p);
  takeAway();
  assert.equal(left.some((npc) => npc.isRegistered()), false);
  f.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  assert.deepEqual(names(begin(f)), without(), "the next attempt has them all");
});

test("whoever is left by Hide in mid-blow is whole again and puts the weapon away", async (t) => {
  const armed = (npc) => npc.getModelCustomisationForUpdate()?.length > 0;
  for (const now of [armed, (npc) => npc.getHitpoints() < 1000]) {
    const f = actor(t);
    const session = begin(f);
    const [adam, kimmie] = ["Adam", "Kimmie"].map((name) => named(session, name));
    f.p.setLocation(kimmie.getLocation().transform(0, -1));
    for (let i = 0; i < 20 * showcase.turnTicks && !now(adam); i++) await tick(f, session);
    assert.equal(now(adam), true);
    await tick(f, session, npcOption(kimmie, HIDE));
    assert.equal(session.npcs.has(kimmie), false);
    for (let i = 0; i < 2 * showcase.turnTicks; i++) await tick(f, session);
    assert.deepEqual([armed(adam), adam.getHitpoints()], [false, 1000]);
  }
});

test("each can be walked up to and hidden, one after another", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (const name of NAMES) await hide(f, session, named(session, name));
  assert.deepEqual(names(session), []);
  for (let i = 0; i < 2 * showcase.turnTicks; i++) await tick(f, session);
  assert.equal(session.over ?? false, false, "the challenge goes on");
});

test("they are nobody's to attack, and nobody else's to hide", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const jack = named(session, "Jack");
  f.p.setLocation(jack.getLocation().transform(0, 1));
  for (let i = 0; i < 4; i++) await tick(f, session, npcOption(jack, ATTACK));
  assert.equal(f.p.getCombat().getTarget() === null, true);

  const g = actor(t);
  const other = begin(g);
  for (let i = 0; i < 4; i++) await tick(g, other, npcOption(jack, HIDE));
  assert.deepEqual([names(session), names(other)], [without(), without()]);
});

test("they leave with the challenge", async (t) => {
  for (const leave of [
    (f, session) => tick(f, session, npcOption(session.pete, QUICK_EXIT)),
    (f) => f.p.onLogout(),
    (f) => { f.p.moveTo(new core.Location(3222, 3218, 0)); core.AreaManager.process(f.p); },
  ]) {
    const f = actor(t);
    const session = begin(f);
    const all = six(session);
    f.p.setLocation(session.pete.getLocation().transform(0, -1));
    await leave(f, session);
    for (let i = 0; i < 3 && !session.over; i++) await tick(f, session);
    assert.equal(session.over, true);
    const seen = watch({ npcs: new Set(all), tick: 0 });
    for (let i = 0; i < 2 * showcase.turnTicks; i++) core.TaskManager.process();
    takeAway();
    assert.deepEqual([all.filter((npc) => npc.isRegistered()).map(nameOf), seen.made], [[], []]);
  }
});

const SWITCHED_OFF = "with the special attacks switched off in the world's settings, the six do the same";
test(SWITCHED_OFF, async (t) => {
  const f = actor(t);
  const session = begin(f);
  const { made, shown, landed } = watch(session);
  const flights = watchFlights(t);
  for (let i = 0; i < 60; i++) await tick(f, session);
  assert.equal(Boolean(core.CombatSpecial.getForWeaponId(core.ItemIdentifiers.DARK_BOW)), !TURNS);
  const thrown = flights.map(({ from, to, flight }) => [nameOf(from), nameOf(to), flight]);
  const turns = { made, shown, landed: landed.map(([at, name]) => [at, name]), thrown };
  if (TURNS) return void fs.writeFileSync(TURNS, JSON.stringify(turns));

  assert.equal(thrown.length, 10);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-pete-kayers-showcase-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "turns.json");
  const { NODE_TEST_CONTEXT, ...env } = process.env; // Else the second run would report into this one.
  execFileSync(process.execPath, ["--test-name-pattern", SWITCHED_OFF, __filename], { env: { ...env, PETE_KAYERS_SHOWCASE_TURNS: file }, stdio: "pipe" });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), turns);
});
