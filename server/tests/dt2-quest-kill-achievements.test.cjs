// Run after `yarn build`: node --test tests/dt2-quest-kill-achievements.test.cjs
// Desert Treasure II's own kills of the Forgotten Four are in the kill count but finish no Combat Achievement (Wiki;
// rsprox 1703, all four). Every plugin is loaded and the world ticks: the quest's fights are really entered and won.
// Supplied, not played: the accounts, their quest progress, where they stand and the killing hit's damage.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const WhispererCommon = require("../plugins/bosses/whisperer/Common.Whisperer");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Kills = require("../plugins/achievements/combatachievements/Kills.CombatAchievements");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

async function visit(t, at, progress, setup = {}) {
  const v = await bossVisit(t, { at, ...setup, quests: { all: "complete", [QUEST]: CHAPTERS_STAGE } });
  for (const [key, value] of Object.entries(progress)) v.player.setAttribute(PREFIX + key, value);
  v.core.World.refreshActiveRegions();
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  v.operate = (id, tile, option) => v.input(() => new ObjectActionPacketListener().executeAction(v.player, id, tile.getX(), tile.getY(), 1, option));
  v.login = () => v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.progress = (key) => v.player.getAttribute(PREFIX + key);
  v.findBoss = (mark, area) => [...v.core.World.getNpcs()].find((npc) => npc?.[mark] && npc.getPrivateArea() === area);
  return v;
}

/** Each of the quest's fights, ready for its killing hit: { v, boss }. */
const FIGHTS = {
  async Vardorvis(t) {
    const v = await visit(t, [1117, 3428], { "vardorvis-progress": 16 });
    const request = { player: v.player };
    v.PM.emitCustomEvent("vardorvis:quest-enter", request);
    v.player.setAttribute(`${PREFIX}vardorvis-area`, request.session.area);
    v.ticks(3);
    return { v, boss: request.session.fight.boss };
  },
  async Leviathan(t) {
    const v = await visit(t, [3610, 9473], {
      "scar-demons-defeated": true, "scar-boat-tried": true, "scar-boat3-burned": true, "scar-persten-room3-talked": true,
      "scar-leviathan-ready": true, "bosses-started": 255,
    });
    v.login();
    v.ticks(3);
    const camp = v.progress("scar-area");
    v.player.moveTo(camp.tile(64, 35, 0));
    v.ticks(1);
    v.operate(49212, camp.tile(65, 35, 0), "Travel");
    v.ticks(8);
    const lair = v.progress("leviathan-area");
    v.player.moveTo(lair.tile(13, 32, 0));
    v.ticks(1);
    v.operate(47593, lair.tile(14, 32, 0), "Climb");
    v.ticks(4);
    return { v, boss: v.findBoss("__dt2Leviathan", lair) };
  },
  async "Duke Sucellus"(t) {
    const v = await visit(t, [2927, 10353], {
      "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true, "sucellus-prison-complete": true,
    });
    v.login();
    const area = v.progress("sucellus-area");
    v.player.moveTo(area.tile(167, 96, 0));
    v.ticks(1);
    v.operate(49138, area.tile(167, 97, 0), "Open");
    v.ticks(49); // the asylum cutscene runs 41 ticks to the arena (1703 [10422-10463])
    area.arena.onWake();
    v.ticks(3);
    return { v, boss: v.findBoss("__dt2Sucellus", area) };
  },
  async Whisperer(t) {
    const { npcs, items } = WhispererCommon.data;
    const v = await visit(t, [2655, 6372], {
      lassar: { entered: true, cameTo: true, cathedralTentacles: true, cathedralEntered: true, sanity: 100 },
    }, { inventory: [{ item: items.fragment, amount: 1 }] });
    const figure = [...v.core.World.getNpcs()].find((npc) => npc?.getId() === npcs.figure && !npc.getPrivateArea());
    v.input(() => v.clickNpc(figure, "Disturb"));
    v.until(() => WhispererCommon.sessionOf(v.player)?.fight && !WhispererCommon.sessionOf(v.player).fight.waking, 30, "she wakes");
    const { fight } = WhispererCommon.sessionOf(v.player);
    v.until(() => !fight.boss.isNeedsPlacement(), 10, "she is in place");
    v.lethalHit(fight.boss);
    v.until(() => fight.enraged && fight.shadow, 15, "her last stand");
    return { v, boss: fight.boss };
  },
};

/** The Combat Achievements list's name for the boss. */
const monsterName = (name) => (["Leviathan", "Whisperer"].includes(name) ? `${name}, The` : name);

for (const [name, enter] of Object.entries(FIGHTS)) {
  test(`${name}: the quest's kill is in the kill count and in no Combat Achievement; the next one finishes ${name} Adept`, async (t) => {
    const { v, boss } = await enter(t);
    const monster = Data.monsterNamed(monsterName(name));
    const done = () => Progress.completedTasks(v.player).map((task) => task.name);
    v.lethalHit(boss);
    v.ticks(14);
    assert.equal(v.messages.filter((text) => /kill count is: <col=ff0000>1<\/col>/.test(text)).length, 1);
    assert.equal(Kills.killCount(v.player, monster), 1);
    assert.deepEqual(done(), []);

    v.login();
    assert.equal(Kills.killCount(v.player, monster), 1);
    assert.deepEqual(done(), [], "nor at a later login");

    const request = { player: v.player, monster: monsterName(name) };
    v.PM.emitCustomEvent("combat-achievements:kill", request);
    assert.equal(request.total, 2);
    assert.deepEqual(done(), [`${name} Adept`]);
  });
}

test("after ::ca reset and a login the quest's kill still finishes no task, and the next one finishes Adept", async (t) => {
  const { v, boss } = await FIGHTS.Vardorvis(t);
  const monster = Data.monsterNamed("Vardorvis");
  const done = () => Progress.completedTasks(v.player).map((task) => task.name);
  v.lethalHit(boss);
  v.ticks(14);
  require("../plugins/achievements/CombatAchievements.plugin")._test.caCommand({ player: v.player, parts: ["ca", "reset"] });
  v.login();
  assert.equal(Kills.killCount(v.player, monster), 1, "Vardorvis's own count comes back");
  assert.deepEqual(done(), []);
  v.PM.emitCustomEvent("combat-achievements:kill", { player: v.player, monster: "Vardorvis" });
  assert.deepEqual(done(), ["Vardorvis Adept"]);
});

test("the fiftieth task kill, not the quest's, finishes the Master task, and a finished task stays", async (t) => {
  const v = await visit(t, [3222, 3218], {});
  const monster = Data.monsterNamed(monsterName("Whisperer"));
  const master = Data.taskNamed("Whisperer Master"), adept = Data.taskNamed("Whisperer Adept");
  Progress.complete(v.player, adept, { silent: true });
  Kills.addKill(v.player, monster, { quest: true });
  Kills.addKill(v.player, monster, { amount: 49 });
  assert.equal(Kills.killCount(v.player, monster), 50);
  assert.equal(Progress.isComplete(v.player, master.id), false);
  Kills.addKill(v.player, monster);
  assert.equal(Progress.isComplete(v.player, master.id), true);
  assert.equal(Progress.isComplete(v.player, adept.id), true);
});
