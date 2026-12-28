// Run after `yarn build`: node --test tests/leviathan-awakened-count.test.cjs
// An awakened Leviathan kill raises only the awakened count (rsprox 227/1751: normal 52, awakened 1, normal 53), and the
// awakened kills older saves hold in the normal count come off it once. Every plugin is loaded, the fights are won in the
// ticking world and every save goes through the save file's own format. Supplied, not played: the accounts, the old saves'
// counts, where the player stands, the orb's effect and the killing hit's damage.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Common = require("../plugins/bosses/leviathan/Common.Leviathan");
const Site = require("../plugins/bosses/leviathan/Site.Leviathan");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Kills = require("../plugins/achievements/combatachievements/Kills.CombatAchievements");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");

const OWN = "leviathan:kills", AWAKENED = "leviathan:awakened-kills", SHARED = "combat-achievements:kills";
const QUEST = "combat-achievements:quest-kills", BEST = "leviathan:best-ticks", QUARTZ = "forgotten-four:loot-state";
const MONSTER = "Leviathan, The", CAMP = [2063, 6435];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard file is neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && /scoreboard.*\.json$/.test(path.basename(file));
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

/** The player's save as its file holds it. */
function saved(v) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  return JSON.parse(JSON.stringify(PlayerSave.fromPlayer(v.player), codec.replacer.bind(codec)));
}
/** A new Player logged in from that file. */
async function loggedIn(t, file) {
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const save = codec.hydratePlayerSave(JSON.parse(JSON.stringify(file), codec.reviver.bind(codec)));
  const v = await bossVisit(t, { at: CAMP, quests: { all: "complete" } });
  save.applyToPlayer(v.player);
  v.varps = new Map();
  const sender = v.player.getPacketSender(), send = sender.sendConfig.bind(sender);
  sender.sendConfig = (id, value) => { v.varps.set(id, value); return send(id, value); };
  v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  return v;
}
/** A save with these attributes, as the server before this wrote it. */
async function oldSave(t, attributes) {
  const file = saved(await bossVisit(t, { at: CAMP, quests: { all: "complete" } }));
  file.attributes = { ...file.attributes, ...attributes };
  return file;
}
/** Every place that shows the normal count, then the awakened count. */
function shown(v) {
  const page = { player: v.player, category: "The Leviathan" };
  v.PM.emitCustomEvent("collection-log:category-count", page);
  return [v.player.getAttribute(OWN), Kills.killCount(v.player, Data.monsterNamed(MONSTER)), Common.normalKills(v.player), page.count,
    v.varps.get(Common.ids.varps.kills) ?? 0, v.player.getAttribute(AWAKENED)];
}
const all = (normal, awakened) => [normal, normal, normal, normal, normal, awakened];
const done = (v) => Progress.completedTasks(v.player).map((task) => task.name).filter((name) => /Leviathan/.test(name)).sort();

/** One kill in a fresh visit to the island. */
function win(v, awakened) {
  v.player.moveTo(new v.core.Location(...CAMP, 0));
  v.ticks(1);
  v.core.World.refreshActiveRegions();
  Site.travel({ player: v.player, objectId: 49212 });
  v.ticks(8);
  const session = Site.sessionOf(v.player);
  session.awakened = awakened;
  session.start();
  v.ticks(6);
  v.messages.length = 0;
  v.lethalHit(session.fight.boss);
  v.ticks(14);
  Site.leave(v.player);
  return v.messages.filter((text) => /kill count is/.test(text)).map((text) => text.replace(/<[^>]*>/g, ""));
}

test("an awakened kill and a normal one are 1 and 1, also after a save and a login between and after them", async (t) => {
  let v = await loggedIn(t, await oldSave(t, {}));
  assert.deepEqual(win(v, true), ["Your Leviathan (Awakened) kill count is: 1."]);
  assert.deepEqual(shown(v).slice(1), [0, 0, 0, 0, 1]);
  assert.deepEqual(done(v), ["Leviathan Sleeper"], "no kill-count or speed task");

  v = await loggedIn(t, saved(v));
  assert.deepEqual(shown(v), all(0, 1));
  assert.deepEqual(done(v), ["Leviathan Sleeper"], "nor at the login");
  assert.deepEqual(win(v, false), ["Your Leviathan kill count is: 1."]);
  assert.deepEqual(shown(v), all(1, 1));
  assert.ok(done(v).includes("Leviathan Adept"));

  assert.deepEqual(win(v, true), ["Your Leviathan (Awakened) kill count is: 2."]);
  for (let logins = 0; logins < 2; logins++) {
    v = await loggedIn(t, saved(v));
    assert.deepEqual(shown(v), all(1, 2));
  }
});

// [what the save is, its attributes, the normal count after the login]
const SAVES = [
  ["no awakened kill", { [OWN]: 5, [SHARED]: { [MONSTER]: 5 } }, 5],
  ["awakened kills in both counts", { [OWN]: 5, [SHARED]: { [MONSTER]: 5 }, [AWAKENED]: 2 }, 3],
  ["awakened kills since the last normal kill or login, in one count only", { [OWN]: 3, [SHARED]: { [MONSTER]: 5 }, [AWAKENED]: 2 }, 3],
  ["one awakened kill in both and one in one", { [OWN]: 4, [SHARED]: { [MONSTER]: 5 }, [AWAKENED]: 2 }, 3],
  ["only awakened kills", { [OWN]: 2, [SHARED]: { [MONSTER]: 2 }, [AWAKENED]: 2 }, 0],
  ["the quest's kill and an awakened one", { [OWN]: 2, [SHARED]: { [MONSTER]: 2 }, [AWAKENED]: 1, [QUEST]: { [MONSTER]: 1 } }, 1],
  ["counts saved by the old monster key", { [OWN]: 5, [SHARED]: { 36: 5 }, [AWAKENED]: 2 }, 3],
  // Staff have cleared Combat Achievements' count: how many awakened kills the other holds is not known.
  ["Combat Achievements' count behind the boss's own", { [OWN]: 5, [SHARED]: { [MONSTER]: 1 }, [AWAKENED]: 2 }, 5],
  // Staff have set the count lower than what is certain.
  ["a count set below the awakened kills", { [OWN]: 3, [SHARED]: { [MONSTER]: 3 }, [AWAKENED]: 4, [QUEST]: { [MONSTER]: 1 }, [BEST]: 150 }, 2],
];
for (const [what, attributes, normal] of SAVES) {
  test(`the first login corrects a save with ${what}, and no later one does`, async (t) => {
    const file = await oldSave(t, attributes), awakened = attributes[AWAKENED] ?? 0;
    let v = await loggedIn(t, file);
    assert.deepEqual(shown(v), all(normal, awakened));
    // The server stopped before it saved: the same file again.
    v = await loggedIn(t, file);
    assert.deepEqual(shown(v), all(normal, awakened));
    // A second login without a save between, then one from the new save.
    v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
    assert.deepEqual(shown(v), all(normal, awakened));
    v = await loggedIn(t, saved(v));
    assert.deepEqual(shown(v), all(normal, awakened));
    assert.deepEqual(win(v, false), [`Your Leviathan kill count is: ${normal + 1}.`]);
    v = await loggedIn(t, saved(v));
    assert.deepEqual(shown(v), all(normal + 1, awakened));
  });
}

test("the correction takes back no task or quartz, and finishes none", async (t) => {
  const before = await bossVisit(t, { at: CAMP, quests: { all: "complete" } });
  for (const name of ["Leviathan Adept", "Leviathan Sleeper"]) Progress.complete(before.player, Data.taskNamed(name), { silent: true });
  const quartz = { the_leviathan: { first: true } };
  const file = saved(before);
  // Fifty with the awakened kill, which the old login would have finished Leviathan Master with.
  Object.assign(file.attributes, { [OWN]: 49, [SHARED]: { [MONSTER]: 50 }, [AWAKENED]: 1, [QUARTZ]: quartz });
  let v = await loggedIn(t, file);
  assert.deepEqual(shown(v), all(49, 1));
  assert.deepEqual(done(v), ["Leviathan Adept", "Leviathan Sleeper"]);
  assert.deepEqual(v.player.getAttribute(QUARTZ), quartz);
  v = await loggedIn(t, saved(v));
  assert.deepEqual(done(v), ["Leviathan Adept", "Leviathan Sleeper"]);
  win(v, false);
  assert.ok(done(v).includes("Leviathan Master"), "the real fiftieth kill does");
});
