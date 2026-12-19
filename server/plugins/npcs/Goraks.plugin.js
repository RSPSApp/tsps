/**
 * Goraks (Wiki: Gorak).
 * - Drops: the exported Full/Gems tables (Wiki Gorak#Drops). The first Plane kill unlocks Gems.
 * - Combat: typeless crush melee with 100% prayer penetration. A protection prayer neither blocks
 *   nor reduces it. A successful (accurate) hit while any protection prayer is up says "Your
 *   protective prayer doesn't seem to work!", and every successful hit drains a random stat other
 *   than Hitpoints by 1-4 (Wiki). rsprox recordings 1463 t1206, 2960 t1169, 801 t5138/t5328 and
 *   3282 t3366: the line comes on the tick of the splat (801 t5328: an accurate 0 gets the line), and 2960 drains
 *   Crafting on that tick.
 */
const GORAKS = new Set([1834, 3141]);
const PLANE_GORAK = 1834;
const PLANE_KILL_ATTRIBUTE = "goraks:plane-kill";
const PRAYER_MESSAGE = "Your protective prayer doesn't seem to work!";
const DRAIN_MIN = 1;
const DRAIN_MAX = 4;
let api = null;
const gems = new WeakSet();

function isGorak(mob) {
  return mob?.isNpc?.() === true && GORAKS.has(mob.getId());
}

/** Wiki: "Crush (100% prayer penetration)". */
function hitRoll(event) {
  if (isGorak(event.attacker) && event.target?.isPlayer?.() === true) event.bypassProtectionPrayer = true;
}

function protectionPrayerUp(player) {
  const prayers = api.core.PrayerHandler;
  return [prayers.PROTECT_FROM_MELEE, prayers.PROTECT_FROM_MISSILES, prayers.PROTECT_FROM_MAGIC]
    .some((prayer) => prayers.isActivated(player, prayer));
}

/** Wiki: a random stat other than Hitpoints, by 1-4, never below 0. */
function drainRandomStat(player, random = Math.random) {
  const core = api.core;
  const skills = core.Skill.values().filter((skill) => skill !== core.Skill.HITPOINTS);
  const skill = skills[Math.floor(random() * skills.length)];
  const amount = DRAIN_MIN + Math.floor(random() * (DRAIN_MAX - DRAIN_MIN + 1));
  const manager = player.getSkillManager();
  manager.setCurrentLevel(skill, Math.max(0, manager.getCurrentLevel(skill) - amount), true);
  return { skill, amount };
}

function hitResolved({ attacker, target, hit }) {
  if (!isGorak(attacker) || target?.isPlayer?.() !== true) return;
  // Wiki: a successful hit is an accurate roll, which can still deal 0 (an accurate 0
  // gets the line in rsprox 801 t5328).
  if (hit?.isAccurate?.() !== true) return;
  if (protectionPrayerUp(target)) target.sendMessage(PRAYER_MESSAGE);
  drainRandomStat(target);
}

function chooseTable(request) {
  if (!GORAKS.has(request.npcId) || !request.player) return;
  const unlocked = request.player.getAttribute(PLANE_KILL_ATTRIBUTE) === 1;
  // isLocked is the engine's uninterruptible teleport/agility hold, not an open dialogue.
  const label = unlocked && !request.player.isLocked() ? "Gems" : "Full";
  const table = request.tables.find((candidate) => candidate.label === label);
  if (table) request.table = table;
}

/** Track the actual shared-table results, before Ironman/drop filters settle them. */
function sharedRolled({ npc, table, drops }) {
  if (table !== "gem" || !GORAKS.has(npc?.getId())) return;
  for (const drop of drops) gems.add(drop);
}

function generated({ player, npc, npcId, drops }) {
  if (!player || !GORAKS.has(npcId)) return;
  // GWD kills do not unlock the gem-only table. Match the existing Gorak Plane map zone.
  const spot = npc?.getLocation();
  if (npcId === PLANE_GORAK && spot && spot.getZ() === 0 &&
      spot.getX() >= 3009 && spot.getX() <= 3072 && spot.getY() >= 5312 && spot.getY() <= 5380) {
    player.setAttribute(PLANE_KILL_ATTRIBUTE, 1);
  }
  if (drops.some((drop) => gems.has(drop))) api.emitCustomEvent("gorak:gem-dropped", { player });
}


module.exports = {
  name: "Goraks",
  description: "Gorak drops from the player's saved Gorak Plane kill and action hold; their melee ignores protection prayers and drains a random stat.",
  members: true,
  register(registry) {
    api = registry;
    registry.persistAttribute(PLANE_KILL_ATTRIBUTE, 0);
    registry.onCustomEvent("npc-drops:table", chooseTable);
    registry.onCustomEvent("npc-drops:shared-rolled", sharedRolled);
    registry.onCustomEvent("npc-drops:generated", generated);
    registry.onCombatHitRoll(hitRoll);
    registry.onCombatHitResolved(hitResolved);
  },
  _test: { chooseTable, sharedRolled, generated, hitRoll, hitResolved, drainRandomStat, PLANE_KILL_ATTRIBUTE, PRAYER_MESSAGE },
};
