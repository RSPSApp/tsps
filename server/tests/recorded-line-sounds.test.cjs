// Run after `yarn build`: node --test tests/recorded-line-sounds.test.cjs
//
// Seven chat lines that come with a sound of their own in the recordings, on the line's own tick: Death Charge's
// restore, Yama's glyphs fading, Phosani's totems charged, two of Tempoross' warnings, the dossier's chasm teleport
// scrolls and a port task's shark paint. Each one is played: every plugin loaded, real players, clicks, casts, hits
// and fights, ticked by World.process(). `heard` is every sound packet a player is sent, with its delay and tick.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells");

const RESTORE = 5047, GLYPH_FADES = 5062, TOTEM = 4254, WAVE = 2165, VULNERABLE = 2742;
const DOSSIER = 30803, CONTRACT_SOUND = 6765, SCROLLS_SOUND = 2655, RARE = 6765, TASK_DONE = 10791, NEW_IN_LOG = 2304;
const FIELD = [3222, 3218, 0], CHASM = [1440, 10080, 0], LEDGER = [3028, 3194];
let core;

before(async () => {
  ({ core } = await world.start([FIELD, CHASM, LEDGER, [3043, 2850]]));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
after(world.stop);

/** A player whose sounds and lines are kept as [tick, id, delay] and [tick, text]. */
function listener(t, tile) {
  const player = world.player(t, tile);
  player.heard = [];
  player.lines = [];
  const sender = player.getPacketSender();
  const sound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay, ...rest) => {
    player.heard.push([core.World.getProcessCycle(), id, delay]);
    return sound(id, loops, delay, ...rest);
  };
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => {
      player.lines.push([core.World.getProcessCycle(), String(name === "sendMessage" ? args[0] : args[1]).replace(/<[^>]*>|@[^@]*@/g, ""), name === "sendMessage" ? 0 : args[0]]);
      return send(...args);
    };
  }
  return player;
}
const ticksOf = (player, line) => player.lines.filter(([, text]) => line.test(text)).map(([tick]) => tick);
const FILTERABLE = 105;
/** Every one of the lines goes out as the type the Game filter hides. */
const filterable = (player, line) => assert.deepEqual([...new Set(player.lines.filter(([, text]) => line.test(text)).map(([, , type]) => type))], [FILTERABLE], `${line}`);
const played = (player, id) => player.heard.filter(([, each]) => each === id).map(([tick, , delay]) => [tick, delay]);
/** The sound came once for each of the lines, on its tick and with this delay, and at no other time. */
function together(player, line, id, { delay = 0, times = 1 } = {}) {
  const ticks = ticksOf(player, line);
  assert.equal(ticks.length, times, `${line}: ${player.lines.map(([, text]) => text).join(" | ")}`);
  assert.deepEqual(played(player, id), ticks.map((tick) => [tick, delay]), `${id} with ${line}`);
}

// ------------------------------------------------------------------ Death Charge

const RESTORED = /^Some of your special attack energy has been restored\.$/;

async function castDeathCharge(player) {
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  for (const id of ["DEATH_RUNE", "BLOOD_RUNE", "SOUL_RUNE"]) player.getInventory().adds(core.ItemIdentifiers[id], 10);
  const { widgetId } = core.CacheDefinitions.getSpellByName("Death Charge");
  await world.send(player, { type: "widget_action", widgetId, groupId: widgetId >> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1, itemId: -1 });
  world.tick(1);
  assert.equal(ArceuusSpells.hasDeathCharge(player), true, `cast: ${player.messages.at(-1)}`);
}

async function killOne(t, player) {
  const [x, y] = FIELD;
  const man = core.NPC.create(3106, new core.Location(x + 3, y, 0));
  core.World.getAddNPCQueue().push(man);
  t.after(() => core.World.getRemoveNPCQueue().push(man));
  assert.ok(world.until(() => man.isRegistered(), 5));
  world.fixDice(player, man, [man.getHitpoints()]);
  await world.send(player, { type: "npc_option", index: man.getIndex(), clickType: core.CacheDefinitions.getNpc(3106).actions.indexOf("Attack") + 1 });
  assert.ok(world.until(() => man.getHitpoints() <= 0, 20), `killed: ${player.messages.at(-1)}`);
  world.tick(8);
}

for (const upgraded of [false, true]) {
  test(`Death Charge's restore is heard on ${upgraded ? "both kills of an upgraded cast" : "the kill it pays for, and not on the next"}`, async (t) => {
    const player = listener(t, FIELD);
    if (upgraded) player.setAttribute(ArceuusSpells.DEATH_CHARGE_UPGRADED_ATTRIBUTE, true);
    world.wear(player, "MAGIC_SHORTBOW", "RUNE_ARROW");
    player.setSpecialPercentage(0);
    world.tick(2);
    await castDeathCharge(player);
    assert.deepEqual(played(player, RESTORE), [], "not on the cast");
    for (let i = 0; i < 3; i++) await killOne(t, player);
    together(player, RESTORED, RESTORE, { times: upgraded ? 2 : 1 });
  });
}

// ------------------------------------------------------------------ Yama

test("a glyph's protection is heard fading, fire and shadow alike", (t) => {
  const Common = require("../plugins/bosses/yama/Common.Yama");
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const Fight = require("../plugins/bosses/yama/Fight.Yama");
  const player = listener(t, CHASM);
  Domain.enter(player);
  world.tick(3);
  const session = Domain.sessionOf(player);
  assert.equal(player.getPrivateArea() === session.area, true, "in the domain");
  player.setNeedsPlacement(false);
  player.getPacketSender().sendVarbit(Common.data.varbits.busy, 0);
  Fight.challenge(session);
  t.after(() => session.end());
  const { fight } = session;
  assert.ok(world.until(() => fight.glyphs?.some((glyph) => glyph.lit), 10), "lit");
  for (const element of ["fire", "shadow"]) {
    const glyph = fight.glyphs.find((each) => each.lit && each.element === element);
    player.moveTo(session.tile([glyph.tile[0] + 1, glyph.tile[1] + 1, 0]));
    const fades = () => ticksOf(player, new RegExp(`^The Glyph of ${element} fades away\\.$`, "i")).length;
    assert.ok(world.until(() => {
      player.setHitpoints(99);
      return fades() === 1;
    }, 20), element);
  }
  together(player, /^The Glyph of (Fire|Shadow) fades away\.$/, GLYPH_FADES, { times: 2 });
  filterable(player, /^The Glyph of (Fire|Shadow) fades away\.$/);
});

// ------------------------------------------------------------------ The Nightmare

/** A dream with its totems awake and her own turns held. */
function totems(t, phosani) {
  const Common = require("../plugins/bosses/nightmare/Common.Nightmare");
  const { Dream } = require("../plugins/bosses/nightmare/Dream.Nightmare");
  const player = listener(t, [3808, 9752, 1]);
  const dream = new Dream(phosani);
  const fight = require("../plugins/bosses/nightmare/Fight.Nightmare").open(dream);
  t.after(() => dream.end());
  const [x, y, z] = Common.data.arena.arrival;
  dream.addPlayer(player);
  player.moveTo(dream.tile([x + 3, y - 4, z]));
  player.setArea(dream.area);
  dream.area.enter(player);
  const run = (done, each = () => {}) => assert.ok(world.until(() => {
    if (done()) return true;
    fight.nextAttackTick = Infinity;
    player.setHitpoints(99);
    each();
    return false;
  }, 200), String(done));
  const strike = (npc, damage) => core.CombatFactory.addPendingHit(
    new core.PendingHit(player, npc, Common.styleMethod("melee"), { damage, rollAccuracy: false, experience: false }));
  if (fight.state === "sleeping") fight.playerArrived(player);
  run(() => fight.stage === "shield");
  run(() => fight.stage !== "shield", () => strike(fight.boss, 500));
  run(() => fight.stage === "totems");
  const charge = (count) => {
    const next = fight.totems.filter((totem) => !totem.charged).slice(0, count);
    run(() => next.every((totem) => totem.charged), () => next.forEach((totem) => strike(totem.npc, 300)));
  };
  return { player, charge };
}
const TOTEM_FULL = /^The (north|south) (east|west) totem is fully charged\.$/, ALL_FULL = /^All four totems are fully charged\.$/;

test("each of Phosani's totems is heard as it is charged, the last one with the blast as before", (t) => {
  const { player, charge } = totems(t, true);
  for (let i = 1; i <= 3; i++) {
    charge(1);
    together(player, TOTEM_FULL, TOTEM, { times: i });
  }
  charge(1);
  together(player, /totems? (is|are) fully charged\.$/, TOTEM, { times: 4 });
  assert.equal(ticksOf(player, ALL_FULL).length, 1);
  filterable(player, /totems? (is|are) fully charged\.$/);
});

test("the last two of Phosani's totems charged on one tick are heard twice on it", (t) => {
  const { player, charge } = totems(t, true);
  charge(1);
  charge(1);
  charge(2);
  together(player, /totems? (is|are) fully charged\.$/, TOTEM, { times: 4 });
  assert.equal(ticksOf(player, ALL_FULL)[0], ticksOf(player, TOTEM_FULL)[2], "on one tick");
});

test("The Nightmare's totems have the line and the sound as Phosani's do", (t) => {
  const { player, charge } = totems(t, false);
  for (let i = 1; i <= 3; i++) {
    charge(1);
    together(player, TOTEM_FULL, TOTEM, { times: i });
  }
  charge(1);
  together(player, /totems? (is|are) fully charged\.$/, TOTEM, { times: 4 });
  assert.equal(ticksOf(player, ALL_FULL).length, 1);
  filterable(player, /totems? (is|are) fully charged\.$/);
});

// ------------------------------------------------------------------ Tempoross

test("everyone in the cove hears the wave closing in and Tempoross going under, and nobody else does", (t) => {
  const { depart } = require("../plugins/minigames/tempoross/Lobby.Tempoross");
  const { coveOf } = require("../plugins/minigames/tempoross/Cove.Tempoross");
  const crew = [listener(t, [3136, 2841, 0]), listener(t, [3136, 2841, 0])];
  const outside = listener(t, FIELD);
  depart(crew);
  assert.ok(world.until(() => coveOf(crew[0])?.fight, 12), "sailed out");
  const { fight } = coveOf(crew[0]);
  t.after(() => coveOf(crew[0])?.end?.());
  fight.surface(true);
  world.tick(1);
  fight.attacks.wave();
  world.tick(16);
  fight.energy = 10;
  fight.damageEnergy(10);
  assert.equal(fight.phase, "submerged");
  world.tick(3);
  for (const player of crew) {
    together(player, /^A colossal wave closes in\.\.\.$/, WAVE);
    together(player, /^Tempoross is vulnerable!$/, VULNERABLE);
  }
  assert.deepEqual([played(outside, WAVE), played(outside, VULNERABLE)], [[], []]);
});

// ------------------------------------------------------------------ Dossier

test("a dossier's chasm teleport scrolls have their own sound, and every other reward the dossier's", async (t) => {
  const player = listener(t, FIELD);
  const seen = { scrolls: 0, rest: 0 };
  for (let i = 0; i < 400 && (seen.scrolls < 3 || seen.rest < 3); i++) {
    player.getInventory().resetItems();
    player.getInventory().adds(DOSSIER, 1);
    player.heard.length = 0;
    player.lines.length = 0;
    await world.clickItem(player, DOSSIER, "Open");
    world.tick(1);
    const [, line] = player.lines.find(([, text]) => text.startsWith("You open the dossier and find ")) ?? [];
    assert.ok(line, "opened");
    const scrolls = line.includes("chasm teleport scroll");
    seen[scrolls ? "scrolls" : "rest"]++;
    // The first of an item in the collection log has the log's own sound besides.
    const heard = player.heard.filter(([, id]) => id !== NEW_IN_LOG).map(([, id, delay]) => [id, delay]);
    assert.deepEqual(heard, [[scrolls ? SCROLLS_SOUND : CONTRACT_SOUND, 0]], line);
  }
  assert.ok(seen.scrolls >= 3 && seen.rest >= 3, JSON.stringify(seen));
});

// ------------------------------------------------------------------ Port tasks

for (const paint of [true, false]) {
  test(`a port task ${paint ? "that pays shark paint is heard paying it, before its own sound" : "without paint has only its own sound"}`, async (t) => {
    const tasks = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
    const task = tasks.taskById(20);
    const player = listener(t, [LEDGER[0], LEDGER[1] - 1, 0]);
    tasks.setSlots(player, [{ id: task.id, taken: 1, delivered: 0 }]);
    tasks.carry(player, task.crate, 0);
    world.tick(1);
    t.mock.method(Math, "random", () => (paint ? 0 : 0.5));
    // With a crate in the hands the table's first option is Deposit-cargo.
    const id = core.CacheDefinitions.getLocId("dock_loading_bay_ledger_table_port_sarim");
    await world.send(player, { type: "object_option", id, x: LEDGER[0], y: LEDGER[1], clickType: 1 });
    assert.ok(world.until(() => ticksOf(player, /^You have finished the .* port task/).length > 0, 10), player.messages.at(-1));
    const [done] = ticksOf(player, /^You have finished the .* port task/);
    assert.deepEqual(ticksOf(player, /^You've received some paint!$/), paint ? [done] : []);
    assert.deepEqual(player.heard.filter(([, id]) => [RARE, TASK_DONE].includes(id)), [...(paint ? [[done, RARE, 30]] : []), [done, TASK_DONE, 0]]);
  });
}
