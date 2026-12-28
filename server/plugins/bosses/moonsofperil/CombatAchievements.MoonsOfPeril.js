/**
 * The Moons of Peril's Combat Achievements (docs/moons-of-peril.md, Combat Achievements). Names and
 * descriptions are the cache's; Perilous Novice and Perilous Champion finish from the Lunar Chest's
 * count (Chest.MoonsOfPeril.js). A Moon is shared and never dies, so the fights report here what the
 * other ten need, and nothing goes through the shared tracker of NPC deaths.
 *
 * One Moon, judged as it falls:
 * - Fortified: nothing eaten or drunk during the fight.
 * - Betrayal: the Moon's own weapon worn as it falls, however the fight went before (Wiki).
 * - High Hitter: no second special begun. One already running on the way in is not counted (Wiki;
 *   rsprox 1693: in at tick 2637 during Frost Storm, Weapon Freeze from 2711, down at 2805, done).
 * - The Clone Zone: the Eclipse Moon itself never attacked, only its clones.
 * - Fat of the Land: 30 Moons without leaving Neypotzli. The count is saved, so a logout keeps it (Wiki).
 *
 * One run, judged when the third Moon falls. A run begins on walking into an arena with no Moon subdued:
 * rsprox 1104 sets ca_pmoon_time (varp 4206) on exactly those entries (ticks 23633, 24182, 25350 and
 * 26924) and leaves it alone on an entry with one down (24354, 25953, 26646), and its values are as far
 * apart as those ticks. So the clock starts in the arena, not in the statue's room as the Wiki words it.
 * - Speed-Trialist and Speed-Chaser: the third Moon down under 8 and 6 minutes from there.
 * - Back to Our Roots: no attack on a Moon or a clone with anything but a dragon scimitar, the ornamented
 *   one included (Wiki). Punching the ice blocks and hitting the jaguars is no attack on a Moon. Leaving
 *   Neypotzli before the third Moon falls fails it too (Wiki, "without leaving Neypotzli"); a logout inside does not.
 * - Perilous Dancer: no damage but the regular attacks'. The burn off the glyph fails it and the jaguars'
 *   first drain does not (Wiki; rsprox 1693 tick 2868 fails on a burn of 1).
 * And Lunar Triplet: the Lunar Chest opened with all three down.
 *
 * Failure lines are worded as in rsprox 1693 (rev 226, normal world). None was recorded for High Hitter
 * or the speed tasks, so those send none.
 */
const Common = require("./Common.MoonsOfPeril");
const Cycle = require("./Cycle.MoonsOfPeril");

/** The run under way: { start, world, moons, failed }, or null. */
const RUN_ATTRIBUTE = "moons-of-peril:run";
/** Moons subdued since the player last came into Neypotzli. */
const STAY_ATTRIBUTE = "moons-of-peril:stay-kills";
/** Tasks a kill has earned and not told yet, so a logout in between does not lose them. */
const EARNED_ATTRIBUTE = "moons-of-peril:earned-tasks";

const STAY_KILLS = 30;
/** World ticks in a minute. */
const MINUTE = 100;
/**
 * Ticks from the kill to its tasks: 5 for one Moon's (rsprox 1693: High Hitter 2805 to 2810, Fortified
 * 3037 to 3042), 8 for the run's (Speed-Trialist 3341 to 3349).
 */
const MOON_TASK_TICKS = 5;
const RUN_TASK_TICKS = 8;
const LOGIN_TICKS = 2;

/** Each Moon's own weapon: its cache name, and what the failure line calls it (rsprox 1693, "Frostmoon" too). */
const OWN_WEAPON = {
  blood: { name: "Dual macuahuitl", told: "Dual macuahuitl" },
  blue: { name: "Blue Moon spear", told: "Frostmoon spear" },
  eclipse: { name: "Eclipse atlatl", told: "Eclipse atlatl" },
};
/** "Dragon scimitar" and "Dragon scimitar (or)". */
const ROOTS_WEAPON = "Dragon scimitar";

const REASONS = {
  roots: "You attacked a Moon with something other than a Dragon Scimitar.",
  dancer: "You took damage from the Moon's special attack.",
  fortified: "You consumed supplies during the fight.",
  clones: "You attacked the main Eclipse Moon.",
  betrayal: (weapon) => `You weren't using the ${weapon}.`,
  stay: `You left the dungeon before defeating ${STAY_KILLS} Moons of Peril.`,
};

/** The world's tick count starts again with the server, so a run's clock is only read by the server that set it. */
const WORLD_START = Date.now();

/** hit -> the weapon it was made with; the player may have another in hand when it lands. */
const weapons = new WeakMap();

const now = () => Common.core.World.getProcessCycle();
const runOf = (player) => player.getAttribute(RUN_ATTRIBUTE) ?? null;
const setRun = (player, run) => player.setAttribute(RUN_ATTRIBUTE, run);
const stayKills = (player) => Math.max(0, Math.trunc(Number(player.getAttribute(STAY_ATTRIBUTE)) || 0));

function complete(player, task) {
  Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
}

function fail(player, task, reason) {
  Common.api.emitCustomEvent("combat-achievements:failed", { player, task, reason });
}

function wornWeapon(player) {
  const id = player.getEquipment().get(Common.core.Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
  return id > 0 ? id : -1;
}

const weaponName = (id) => (id > 0 ? String(Common.core.CacheDefinitions.getItem(id)?.name ?? "") : "");

// ------------------------------------------------------------------ what the fights report

/** A fight begins (Fight.begin): with no Moon subdued, so does a run. */
function entered({ player }) {
  if (Common.deadMask(player) !== 0) return;
  setRun(player, { start: now(), world: WORLD_START, moons: [], failed: [] });
}

/** Fails a run's task once; the line waits for the next run (Wiki, Perilous Dancer). True the first time. */
function failRun(player, task) {
  const run = runOf(player);
  if (!run || run.failed.includes(task)) return false;
  setRun(player, { ...run, failed: [...run.failed, task] });
  return true;
}

/** Damage from anything but a regular attack (Fight.hurt). The line comes a tick on (rsprox 1693 and 2278). */
function hurtBySpecial({ player }) {
  if (!failRun(player, "Perilous Dancer")) return;
  Common.later(1, () => {
    if (player.isRegistered()) fail(player, "Perilous Dancer", REASONS.dancer);
  });
}

/** The player's attack reaches a Moon, or the clone standing in for it. */
function attacked(fight, hit, { clone = false } = {}) {
  const { player } = fight;
  const melee = hit.getCombatType?.() === Common.core.CombatType.MELEE;
  fight.lastWeapon = weapons.get(hit) ?? wornWeapon(player);
  const weapon = weaponName(fight.lastWeapon);
  if (!(melee && weapon.startsWith(ROOTS_WEAPON)) && failRun(player, "Back to Our Roots")) {
    fail(player, "Back to Our Roots", REASONS.roots);
  }
  if (clone || fight.moon !== "eclipse" || fight.attackedMoon) return;
  fight.attackedMoon = true;
  fail(player, "The Clone Zone", REASONS.clones);
}

/** The Moon is subdued (Kill.kill). */
function subdued(fight) {
  const { player, moon } = fight;
  const tasks = [];
  if (!fight.usedSupplies) tasks.push("Fortified");
  const own = OWN_WEAPON[moon];
  if (weaponName(fight.lastWeapon ?? wornWeapon(player)) === own.name) tasks.push("Betrayal");
  else fail(player, "Betrayal", REASONS.betrayal(own.told));
  if (fight.specialsBegun < 2) tasks.push("High Hitter");
  if (moon === "eclipse" && !fight.attackedMoon) tasks.push("The Clone Zone");
  const stay = stayKills(player) + 1;
  player.setAttribute(STAY_ATTRIBUTE, stay);
  if (stay >= STAY_KILLS) tasks.push("Fat of the Land");
  earn(player, tasks, MOON_TASK_TICKS);
  earn(player, runTasks(player, moon), RUN_TASK_TICKS);
}

/** Counts the Moon towards the run; the tasks the run has earned once it is the third. */
function runTasks(player, moon) {
  const run = runOf(player);
  if (!run) return [];
  const moons = [...new Set([...run.moons, moon])];
  setRun(player, { ...run, moons });
  if (moons.length < Common.MOONS.length) return [];
  const tasks = ["Back to Our Roots", "Perilous Dancer"].filter((task) => !run.failed.includes(task));
  if (run.world === WORLD_START) {
    const ticks = now() - run.start;
    if (ticks < 8 * MINUTE) tasks.push("Moons of Peril Speed-Trialist");
    if (ticks < 6 * MINUTE) tasks.push("Moons of Peril Speed-Chaser");
  }
  return tasks;
}

/** The Lunar Chest opened, `moons` subdued (Chest.claim), after its count message (rsprox 1693 tick 3604). */
function chestOpened(player, moons) {
  setRun(player, null);
  if (moons.length === Common.MOONS.length) complete(player, "Lunar Triplet");
}

/** Out of Neypotzli (Camps.leave). No line was recorded for Back to Our Roots failing this way, so none is sent. */
function leftNeypotzli(player) {
  failRun(player, "Back to Our Roots");
  const stay = stayKills(player);
  if (stay === 0) return;
  player.setAttribute(STAY_ATTRIBUTE, 0);
  if (stay < STAY_KILLS) fail(player, "Fat of the Land", REASONS.stay);
}

// ------------------------------------------------------------------ telling the player

const earnedTasks = (player) => {
  const stored = player.getAttribute(EARNED_ATTRIBUTE);
  return Array.isArray(stored) ? stored : [];
};

function earn(player, tasks, ticks) {
  if (tasks.length === 0) return;
  player.setAttribute(EARNED_ATTRIBUTE, [...earnedTasks(player), ...tasks]);
  Common.later(ticks, () => tell(player, tasks));
}

function tell(player, tasks) {
  if (!player.isRegistered()) return;
  player.setAttribute(EARNED_ATTRIBUTE, earnedTasks(player).filter((task) => !tasks.includes(task)));
  for (const task of tasks) complete(player, task);
}

// ------------------------------------------------------------------ hooks

/** A player's attack on a Moon or a clone, as it is made. */
function onAttack({ player, target, hit }) {
  if (target?.__moonArena || target?.__moonClone) weapons.set(hit, wornWeapon(player));
}

/** A bite or a sip: supplies used, if a Moon is being fought. */
function onSupplies({ player }) {
  for (const arena of Cycle.arenas.values()) {
    const fight = arena.fights.get(player);
    if (!fight || fight.killed || fight.ended || fight.usedSupplies) continue;
    fight.usedSupplies = true;
    fail(player, "Fortified", REASONS.fortified);
  }
}

/** What a logout kept from being told. */
function onLogin({ player }) {
  if (earnedTasks(player).length > 0) Common.later(LOGIN_TICKS, () => tell(player, earnedTasks(player)));
}

function attachCombatAchievements(api) {
  api.persistAttribute(RUN_ATTRIBUTE, null);
  api.persistAttribute(STAY_ATTRIBUTE, 0);
  api.persistAttribute(EARNED_ATTRIBUTE, []);
  api.onPlayerDealtDamage(onAttack);
  api.onCustomEvent("food:eaten", onSupplies);
  api.onCustomEvent("potions:drunk", onSupplies);
  api.onPlayerLogin(onLogin);
}

module.exports = {
  attachCombatAchievements, entered, hurtBySpecial, attacked, subdued, chestOpened, leftNeypotzli,
  RUN_ATTRIBUTE, STAY_ATTRIBUTE, EARNED_ATTRIBUTE, STAY_KILLS,
};
