// Run after `yarn build`: node --test tests/sigils-own-loot.test.cjs
//
// Deadman sigils (docs/deadman-sigils.md) from the bosses that hand out loot of their own: every plugin loaded on a world
// with DeadmanMode:enabled, real Players and NPCs, each kill's loot through the boss's own code and the real floor. A sigil
// roll always hits here (Math.random as Drops.Sigils sees it), so a kill gives as many sigils as it makes rolls.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, beforeEach, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const SIGILS = new Set(require("../plugins/items/sigils/data/sigils.json").sigils.map((sigil) => sigil.unattuned));

let core;
let next = 9700;
let news;
const realRandom = Math.random;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let sendNews;
beforeEach(() => {
  news = [];
  sendNews = core.World.sendMessage;
  core.World.sendMessage = (text) => { if (/News: .* has found a Sigil/.test(text)) news.push(text); };
  // A sigil roll always hits; the cure's own roll (Cure.VampyreJuveniles) makes the vampyre die.
  Math.random = () => {
    const stack = new Error().stack;
    return stack.includes("Drops.Sigils") ? 0 : stack.includes("Cure.VampyreJuveniles") ? 0.05 : 0.5;
  };
});
afterEach(() => {
  Math.random = realRandom;
  core.World.sendMessage = sendNews;
  for (const item of [...core.World.getItems()]) core.ItemOnGroundManager.deregister(item);
});

function actor(t, at = [3222, 3218, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("ownsigil" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const monster = (id, at = [3222, 3218, 0]) => core.NPC.create(id, new core.Location(...at));
const isSigil = (item) => SIGILS.has(item.getItem().getId());
/** The sigils a player has, on the floor or in the pack. */
const sigilsOf = (player) => core.World.getItems().filter((item) => isSigil(item) && item.getOwner() === player.getUsername()).length
  + player.getInventory().getValidItems().filter((item) => SIGILS.has(item.getId())).length;

const bonesOf = (player) => core.World.getItems().filter((item) => item.getItem().getId() === core.ItemIdentifiers.BIG_BONES && item.getOwner() === player.getUsername()).length;

/** One roll for the kill, the top damager's, and one line of news naming them. */
function assertOne(winner, others, label) {
  assert.deepEqual([sigilsOf(winner), ...others.map(sigilsOf)], [1, ...others.map(() => 0)], `${label}: one sigil, the top damager's`);
  assert.equal(news.length, 1, `${label}: announced once`);
  assert.ok(news[0].includes(winner.getDisplayName()), label);
}

test("Zalcano: one roll a kill, the MVP's", (t) => {
  const { share } = require("../plugins/bosses/zalcano/Rewards.Zalcano");
  const { npcs } = require("../plugins/bosses/zalcano/Common.Zalcano").ids;
  const [helper, mvp, idle] = [actor(t), actor(t), actor(t)];
  share(new Map([[helper, { shield: 40, health: 100 }], [mvp, { shield: 100, health: 500 }], [idle, { shield: 1, health: 0 }]]), () => 0.99, monster(npcs.weakened));
  assertOne(mvp, [helper, idle], "Zalcano");
});

test("Nex: one roll a kill, the MVP's, and no God Wars key with it", (t) => {
  const { reward } = require("../plugins/bosses/nex/Loot.Nex");
  const { npcs } = require("../plugins/bosses/nex/Common.Nex").data;
  const [helper, mvp] = [actor(t), actor(t)];
  const added = [];
  PM.createApi(`OwnSigilNex${next}`).onCustomEvent("npc-drops:add", (event) => added.push(event));
  reward({ arena: { area: null }, contribution: new Map([[helper, 300], [mvp, 700]]), boss: monster(npcs.nex) }, [helper, mvp], new core.Location(2924, 5203, 0));
  assertOne(mvp, [helper], "Nex");
  assert.equal(added.length, 0, "\"npc-drops:add\" and its other listeners stay out of it");
});

for (const phosani of [false, true]) {
  test(`${phosani ? "Phosani's Nightmare" : "The Nightmare"}: one roll a kill, the MVP's`, (t) => {
    const { reward } = require("../plugins/bosses/nightmare/Loot.Nightmare");
    const { npcs } = require("../plugins/bosses/nightmare/Common.Nightmare").data;
    const party = phosani ? [actor(t)] : [actor(t), actor(t)];
    const mvp = party.at(-1);
    reward({
      phosani, boss: monster(phosani ? npcs.phosani.dead : npcs.dead), teamSize: party.length, dream: { area: null },
      contribution: new Map(party.map((player) => [player, { shield: player === mvp ? 900 : 200, totems: 100 }])),
    }, party);
    assertOne(mvp, party.slice(0, -1), "the Nightmare");
  });
}

test("The Hueycoatl: one roll a kill, the MVP's", (t) => {
  const Kills = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");
  const { NPC } = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
  const [helper, mvp] = [actor(t), actor(t)];
  const tile = new core.Location(1520, 3290, 0);
  const fight = { head: monster(NPC.HEAD, [1520, 3290, 0]), spawnedAt: 0, joinedAt: new Map(),
    damage: new Map([[helper, { body: 400, head: 400, tail: 0 }], [mvp, { body: 800, head: 900, tail: 100 }]]) };
  Kills.killed({ fight, area: null, arenaPlayers: () => [helper, mvp], tile: () => tile.clone(), graphic() {} });
  assertOne(mvp, [helper], "the Hueycoatl");
  assert.deepEqual([bonesOf(mvp), bonesOf(helper)], [1, 0], "the Big bones go to the top damager");
});

test("The Hueycoatl: a top damager who does not qualify for loot leaves the roll to the one who does, or to no one", (t) => {
  const Kills = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");
  const { NPC } = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
  const tile = new core.Location(1520, 3290, 0);
  const kill = (damages) => {
    const fight = { head: monster(NPC.HEAD, [1520, 3290, 0]), spawnedAt: 0, joinedAt: new Map(), damage: new Map(damages) };
    Kills.killed({ fight, area: null, arenaPlayers: () => damages.map(([player]) => player), tile: () => tile.clone(), graphic() {} });
  };
  const [paid, unpaid] = [actor(t), actor(t)];
  // Head and tail only: the most damage, but under 25 on the body, so no loot for a team of five or fewer.
  kill([[paid, { body: 400, head: 400, tail: 0 }], [unpaid, { body: 5, head: 2000, tail: 100 }]]);
  assertOne(paid, [unpaid], "the Hueycoatl");
  // The Big bones stay with the top damager overall, as before the sigils: he gets no loot, so nobody gets them.
  assert.deepEqual([bonesOf(paid), bonesOf(unpaid)], [0, 0], "the Big bones do not move to the one who is paid");
  news.length = 0;
  const alone = actor(t);
  kill([[alone, { body: 5, head: 2000, tail: 100 }]]);
  assert.equal(sigilsOf(alone), 0, "no loot, no roll");
  assert.equal(news.length, 0, "and no news");
});

test("Zalcano's golem: one roll for the player who hurt it most, by its own hitpoints", (t) => {
  const { npcs } = require("../plugins/bosses/zalcano/Common.Zalcano").ids;
  const [top, other] = [actor(t), actor(t)];
  const golem = monster(npcs.golem);
  golem.__zalFight = { golems: [], golemKiller: () => top };
  die(golem, top, [top, other]);
  assertOne(top, [other], "the golem");
  const small = { npc: golem, npcId: npcs.golem };
  const roll = (chance) => {
    let first = true;
    Math.random = () => { const value = first ? chance : 0; first = false; return value; };
    const request = { player: top, drops: [], ...small };
    PM.emitCustomEvent("sigils:kill-drops", request);
    return request.drops.length;
  };
  assert.deepEqual([roll(0.00013), roll(0.00015)], [1, 0], "14 hitpoints: 1 in 7,143, not Zalcano's 1 in 100");
});

test("the Revenant maledictus: one roll a kill, the top damager's", (t) => {
  const Maledictus = require("../plugins/npcs/revenants/Maledictus.Revenants");
  const [top, other] = [actor(t), actor(t)];
  const boss = monster(Maledictus.ID);
  boss.getCombat().getRecentDamagerEntries = () => [{ player: top, damage: 50 }, { player: other, damage: 10 }];
  PM.emitNpcBeforeDeath({ npc: boss, killer: top });
  die(boss, top, [top, other]);
  assertOne(top, [other], "the Revenant maledictus");
});

test("the Maggot King: one roll with the harvest of his corpse, either way of taking it", (t) => {
  const Rewards = require("../plugins/bosses/maggotking/Rewards.MaggotKing");
  for (const take of ["openStomach", "takeEggs"]) {
    const player = actor(t);
    const corpse = monster(core.NpcIdentifiers.MAGGOT_KING_CORPSE);
    const session = { player, corpse, ended: false, corpseClaimed: false, removeCorpse() {}, scheduleRespawn() {} };
    corpse.__maggotKingCorpse = session;
    news.length = 0;
    assert.equal(Rewards[take]({ player, npc: corpse }), true);
    assert.equal(sigilsOf(player), 0, "with the loot, not before it");
    session.pendingLoot();
    assertOne(player, [], take);
  }
});

const die = (npc, killer, damagers) => {
  const at = npc.getLocation();
  PM.emitNpcDeath({ killer, damagers, lastDamager: killer, npc, npcId: npc.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
};

test("public Scurrius: the sigil stays in the MVP's roll when his own table replaces it", (t) => {
  const { PUBLIC_ID } = require("../plugins/bosses/scurrius/Common.Scurrius");
  const [mvp, helper] = [actor(t), actor(t)];
  die(monster(PUBLIC_ID, [3299, 9867, 0]), mvp, [mvp, helper]);
  assertOne(mvp, [helper], "Scurrius");
});

test("the Royal Titans: a titan's sigil lies by its corpse for the top damager, as a Slayer key does", (t) => {
  const Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  const Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  const [top, other] = [actor(t), actor(t)];
  const session = {
    area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => [top, other] }, owner: top, players: [top, other], branda: null, eldric: null, spawnedAt: 0, over: false, respawnAt: 0,
    claimedBy: null, corpses: [], rows: new Set(), minions: new Set(), staticLocs: [], tileLocs: new Map(), pendingRows: [],
  };
  Area.spawnEncounter(session);
  for (const npc of [session.branda, session.eldric]) {
    const queue = core.World.getAddNPCQueue();
    if (queue.includes(npc)) queue.splice(queue.indexOf(npc), 1);
  }
  assert.equal(session.branda.getId(), Shared.BRANDA_ID, "setup");
  die(session.branda, top, [top, other]);
  assertOne(top, [other], "Branda");
});

test("Araxxor: the sigil lies by the corpse, so a Destroy does not lose it", (t) => {
  const Shared = require("../plugins/bosses/araxxor/Shared.Araxxor");
  const player = actor(t);
  const boss = monster(Shared.BOSS_ID, [3633, 9816, 0]);
  const session = { player, area: null, deathAt: 0, spawnedAt: 0 };
  boss.setAttribute(Shared.ATTR_ENCOUNTER, session);
  die(boss, player, [player]);
  assertOne(player, [], "Araxxor");
  assert.ok(!session.stash.some((drop) => SIGILS.has(drop.itemId)), "not in the corpse too");
});

test("a boss's sigil roll goes by its hitpoints, and a corpse's by the boss's", (t) => {
  const { npcs } = require("../plugins/bosses/zalcano/Common.Zalcano").ids;
  const roll = (chance, event) => {
    let first = true;
    Math.random = () => { const value = first ? chance : 0; first = false; return value; };
    const request = { player: actor(t), drops: [], ...event };
    PM.emitCustomEvent("sigils:kill-drops", request);
    return request.drops.length;
  };
  const king = { npc: monster(core.NpcIdentifiers.MAGGOT_KING_CORPSE), npcId: core.NpcIdentifiers.MAGGOT_KING };
  assert.deepEqual([roll(0.0099, king), roll(0.0101, king)], [1, 0], "1 in 100, the best there is");
  const small = { npc: monster(npcs.weakened), npcId: npcs.weakened, hitpoints: 300 };
  assert.deepEqual([roll(0.0029, small), roll(0.0031, small)], [1, 0], "a boss that names its own");
});

test("a sigil the loot rules took away again is not announced", (t) => {
  const player = actor(t);
  const drops = [];
  PM.emitCustomEvent("sigils:kill-drops", { player, npc: monster(core.NpcIdentifiers.MAGGOT_KING), npcId: core.NpcIdentifiers.MAGGOT_KING, drops });
  assert.equal(drops.length, 1);
  drops.length = 0;
  PM.emitCustomEvent("sigils:dropped", { drops });
  assert.deepEqual(news, []);
});

test("a Mimic arena kill: the sigil lies by it, as the casket pays the rest", (t) => {
  const Lair = require("../plugins/bosses/mimic/Lair.Mimic");
  const Challenge = require("../plugins/bosses/mimic/Challenge.Mimic");
  const State = require("../plugins/bosses/mimic/State.Mimic");
  const player = actor(t, [1645, 3570, 1]);
  const casket = new core.Item(core.ItemIdentifiers.MIMIC, 1);
  State.initialize(casket, "elite", 5);
  player.getInventory().setItem(0, casket);
  State.ensure(player, casket);
  assert.equal(Lair.enterArena(player), true);
  t.after(() => { const area = player.getPrivateArea?.(); if (area && Lair.sessionOf(area)) Lair.end(area); });
  const session = Lair.sessionOf(player.getPrivateArea());
  assert.equal(Challenge.challenge({ player, npc: session.casket }), true);
  die(session.boss, player, [player]);
  assertOne(player, [], "the Mimic");
});

test("a juvenile vampyre the cure kills rolls like one killed in the ordinary way", (t) => {
  const Vampyres = require("../plugins/npcs/vampyrejuveniles/Common.VampyreJuveniles");
  const member = Vampyres.members()[0];
  const player = actor(t);
  const dose = core.ItemIdentifiers.GUTHIX_BALANCE_4_;
  player.getInventory().setItem(0, new core.Item(dose, 1));
  const vampyre = core.NPC.create(member.base, new core.Location(3222, 3218, 0));
  vampyre.setNpcTransformationId(member.held);
  vampyre.setRegistered(true);
  t.after(() => vampyre.setRegistered(false));
  assert.equal(PM.emitItemOnNpc({ player, target: vampyre, npc: vampyre, item: player.getInventory().getItems()[0], itemId: dose, slot: 0, noted: false }), true);
  for (let tick = 0; tick < 40; tick++) core.TaskManager.process();
  assertOne(player, [], "the cured vampyre");
});

test("the quest Hespori pays nothing, so it rolls no sigil and announces none", (t) => {
  const player = actor(t, [3206, 3205, 0]);
  const area = new core.PrivateArea([new core.Boundary(1216, 1279, 10048, 10111, 0)]);
  area.enter(player);
  t.after(() => area.leave(player, false));
  const spawned = [];
  const spawn = PM.spawnNpc;
  PM.spawnNpc = (...request) => { const npc = spawn.apply(PM, request); spawned.push(npc); return npc; };
  try { PM.emitCustomEvent("hespori:quest-challenge", { player, location: { x: 1246, y: 10085, z: 0 }, area, handled: false }); } finally { PM.spawnNpc = spawn; }
  const boss = spawned.find((npc) => npc.getId() === core.NpcIdentifiers.HESPORI_2);
  assert.ok(boss, "setup: the quest Hespori is there");
  die(boss, player, [player]);
  assert.deepEqual([sigilsOf(player), news.length], [0, 0]);
});

test("a Yama contract kill keeps the sigil it announced", (t) => {
  const Yama = require("../plugins/bosses/yama/Common.Yama");
  const Contracts = require("../plugins/bosses/yama/Contracts.Yama");
  const player = actor(t);
  const key = "catalyst-acquisition";
  const yama = monster(Yama.data.npcs.yama);
  const fight = { contract: { key }, rules: Yama.rulesFor(key), loot: null, player };
  yama.__yamaFight = fight;
  die(yama, player, [player]);
  assert.equal(news.length, 1, "announced once");
  assert.equal(Contracts.loot(fight, fight.loot).filter((drop) => SIGILS.has(drop.itemId)).length, 1, "and still in what lands in front of the throne");
});
