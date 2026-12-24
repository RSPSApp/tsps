"use strict";

// Search coordinates from RuneLite (BSD-2-Clause, Herbiboar.LICENSE).
const C = require("./Context.Hunter"), { H } = C;
const data = require("../data/herbiboar-data.json");
const hunts = new Map();
// Lines and timing from rsprox captures (main game 127, 552, 554, 1875; Leagues 1858): an inspection
// is the bush-search animation, then two ticks later the object's line; the tunnel is kicked (sound
// 2566, then 1644 with the kick) and "You stun the creature." follows two ticks after; a harvest is
// pruning_high with the herbiboar waking, then two ticks later sound 1641, the herbs and two lines.
const SEARCH_ANIMATION = 5216;
const SEARCH_TICKS = 2;
const TRAIL_LINES = {
  "Smelly mushroom": "This mushroom is oozing where it has recently been bitten. Something has passed this way.",
  "Mushroom": "This mushroom cap looks freshly eaten. Something has passed this way.",
  "Muddy patch": "You find a partial footprint in the disturbed earth. Something has passed this way.",
  "Seaweed": "Something has disturbed this seaweed recently, it smells.",
};
const KICK_SOUND = 2566;
const STUN_SOUND = 1644;
const HARVEST_ANIMATION = 2277;
const WAKE_ANIMATION = 7689;
const HARVEST_SOUND = 1641;
// Saved by Hunter.plugin.js's persistAttribute("hunter.herbiboars").
const COUNT_ATTRIBUTE = "hunter.herbiboars";
// The trail starts' "Toggle warning": live keeps it in varbit 13031
// (fossil_herbiboar_already_caught_ignore_warning), 0 = warn, the default (Update:Deadman Reborn: Beta and Feedback).
const IGNORE_WARNING_ATTRIBUTE = "hunter:herbiboar-ignore-warning";
// Ours: the confirmation's wording is not recorded; the update only says one appears.
const NEW_TRAIL_CONFIRMATION = "Start a new trail? Your caught herbiboar will escape.";
const near = (point, location, range = 0) => location.getZ() === 0 && Math.max(Math.abs(point[0] - location.getX()), Math.abs(point[1] - location.getY())) <= range;

function clear({ player }) {
  const hunt = hunts.get(player);
  if (!hunt) return;
  hunts.delete(player);
  for (const [varbit] of data.edges) player.getPacketSender().sendVarbit(varbit, 0);
  player.getPacketSender().sendVarbit(5766, 0);
  player.getPacketSender().sendVarbit(5767, 0);
  if (hunt.npc) { H.api.removeNpc(hunt.npc); hunt.npc.getPrivateArea()?.detach(hunt.npc); }
}

// ponytail: cache trails define adjacency; rotation lengths/failure odds await live measurement.
function next(player, hunt) {
  const candidates = data.edges.flatMap(([varbit, a, b]) => [[varbit, a, b, 2], [varbit, b, a, 1]])
    .filter(([varbit, a, b]) => a[0] === hunt.node && !hunt.used.includes(varbit) && !hunt.visited.includes(b[0]));
  if (!candidates.length || hunt.used.length >= 5) {
    hunt.end = data.ends.reduce((a, b) => Math.hypot(a[0] - hunt.point[0], a[1] - hunt.point[1]) < Math.hypot(b[0] - hunt.point[0], b[1] - hunt.point[1]) ? a : b);
    player.getPacketSender().sendVarbit(5766, data.ends.indexOf(hunt.end) + 1);
    return;
  }
  const [varbit, , target, direction] = candidates[C.roll(0, candidates.length - 1)];
  hunt.used.push(varbit); hunt.next = target; hunt.direction = direction;
  player.getPacketSender().sendVarbit(varbit, direction + 2);
}

const onFossilIsland = (loc) => loc.getX() >= 3650 && loc.getX() <= 3770 && loc.getY() >= 3780 && loc.getY() <= 3905 && loc.getZ() === 0;

/** The trail start an object is (its index in data.starts), or -1. */
function startAt(object) {
  const loc = object.getLocation();
  return onFossilIsland(loc) ? data.starts.findIndex(point => near(point, loc)) : -1;
}

function inspect({ player, object }) {
  const loc = object.getLocation();
  if (!onFossilIsland(loc)) return false;
  const start = data.starts.findIndex(point => near(point, loc));
  const hunt = hunts.get(player);
  if (start < 0 && !hunt) return false;
  if (!C.nearby(player, object)) return true;
  const newTrail = start >= 0 && (!hunt || hunt.end || !hunt.next || !near(hunt.next.slice(1), loc));
  if (newTrail && (!C.requireLevel(player, 80) || !C.questComplete(player, "bone_voyage"))) return true;
  const track = () => C.begin(player, SEARCH_TICKS, SEARCH_ANIMATION, () => search(player, object, start));
  // A new trail loses a herbiboar that is caught but not yet harvested; the warning asks first.
  // Yes still starts it if that herbiboar escaped while the prompt was open (nothing left to lose),
  // but not if another trail has begun since.
  if (newTrail && hunt?.npc && player.getAttribute(IGNORE_WARNING_ATTRIBUTE) !== true) {
    H.api.sendMultiChatboxPrompt(player, NEW_TRAIL_CONFIRMATION,
      "Yes", () => { player.getPacketSender().sendInterfaceRemoval(); const current = hunts.get(player); if (!current || current === hunt) track(); },
      "No", () => player.getPacketSender().sendInterfaceRemoval());
    return true;
  }
  track();
  return true;
}

/** A trail start's "Check count" (Transcript:Rock (herbiboar)): the herbiboar's item box with the harvest count. */
function checkCount({ player, object }) {
  if (startAt(object) < 0) return false;
  const count = Number(player.getAttribute(COUNT_ATTRIBUTE) ?? 0);
  const { DialogueChainBuilder, ItemStatementDialogue } = H.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, H.core.ItemIdentifiers.HERBIBOAR, `You have harvested ${count} Herbiboars.`)));
  return true;
}

/** A trail start's "Toggle warning" (Transcript:Rock (herbiboar)). */
function toggleWarning({ player, object }) {
  if (startAt(object) < 0) return false;
  const ignore = player.getAttribute(IGNORE_WARNING_ATTRIBUTE) !== true;
  player.setAttribute(IGNORE_WARNING_ATTRIBUTE, ignore);
  player.sendMessage(ignore
    ? "You will no longer be warned if you try to track a second herbiboar before harvesting a caught one."
    : "You will now be warned if you try to track a second herbiboar before harvesting a caught one.");
  return true;
}

function search(player, object, start) {
  const loc = object.getLocation(), hunt = hunts.get(player);
  if (start >= 0 && (!hunt || hunt.end || !hunt.next || !near(hunt.next.slice(1), loc))) {
    clear({ player });
    const node = ["start0", "start1", "K", "start3", "start4"][start];
    const state = { node, point: data.starts[start], used: [], visited: [node], area: player.getPrivateArea(), due: H.tick + 1000 };
    hunts.set(player, state); H.players.add(player);
    player.sendMessage("Closer inspection reveals tracks leading away from you.");
    next(player, state);
  } else if (hunt && !hunt.end && hunt.next && near(hunt.next.slice(1), loc)) {
    player.getPacketSender().sendVarbit(hunt.used.at(-1), hunt.direction);
    player.getPacketSender().sendVarbit(5767, hunt.used.length);
    hunt.node = hunt.next[0]; hunt.visited.push(hunt.node); hunt.point = hunt.next.slice(1); hunt.due = H.tick + 1000;
    if (hunt.node.startsWith("end") || hunt.node.startsWith("start")) {
      hunt.end = data.ends[hunt.node.startsWith("end") ? Number(hunt.node.slice(3)) : [7, 2, 1, 0, 6][Number(hunt.node.slice(5))]];
      player.getPacketSender().sendVarbit(5766, data.ends.indexOf(hunt.end) + 1);
    } else {
      if (C.roll(1, 100) === 1) { clear({ player }); player.sendMessage("The creature has confused you with its tracks. Start again."); }
      else {
        const line = TRAIL_LINES[object.getDefinition?.()?.getName?.() ?? H.core.CacheDefinitions.getObject(object.getId())?.name];
        if (line) player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, line);
        C.xp(player, 50, "herbiboar-tracking");
        const fossil = trailFind(player);
        if (fossil && !C.exchange(player, [], [fossil])) C.drop(player, [fossil], player.getLocation());
        next(player, hunt);
      }
    }
  } else player.sendMessage("Nothing seems to be out of place here.");
}

/** A trail step's side find: the drift-net fossil table at 7x, numulite up to 24 (Wiki). */
function trailFind(player) {
  return require("./DriftNets.Hunter").fossil(player, 7, 24);
}

function experience(base) { return base <= 94 ? 1950 + (base - 80) * 30 : 2385 + (base - 95) * 19; }

function attack({ player, object }) {
  const hunt = hunts.get(player);
  if (object.getId() !== H.core.ObjectIdentifiers.TUNNEL_47) return false;
  if (!hunt?.end || !near(hunt.end, object.getLocation()) || hunt.npc || !C.nearby(player, object)) return true;
  if (!C.begin(player, 2, C.ANIM.KICK, () => {
    if (hunts.get(player) !== hunt || hunt.npc) return;
    player.getPacketSender().sendSound(STUN_SOUND, 1, 0);
    player.sendMessage("You stun the creature.");
    const npc = H.api.spawnNpc({ id: H.core.NpcIdentifiers.HERBIBOAR, x: hunt.end[0], y: hunt.end[1], z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    if (player.getPrivateArea()) npc.setArea(player.getPrivateArea());
    hunt.npc = npc; hunt.due = H.tick + 100; hunt.stun = H.tick + 1;
    npc.performAnimation(new H.core.Animation(C.ANIM.HERBI_APPEAR));
    npc.getMovementQueue().setBlockMovement(true); npc.untargetable = true;
    player.getPacketSender().sendVarbit(5767, 1);
    C.xp(player, experience(player.getSkillManager().getMaxLevel(H.core.Skill.HUNTER)), "herbiboar-tracking");
  })) return true;
  player.getPacketSender().sendSound(KICK_SOUND, 1, 0);
  return true;
}

function herb(player) {
  const I = H.core.ItemIdentifiers, l = C.level(player, H.core.Skill.HERBLORE);
  for (const [id, low, high] of [[I.GRIMY_RANARR_WEED,-10,20],[I.GRIMY_TORSTOL,-70,20],[I.GRIMY_SNAPDRAGON,-60,20],
    [I.GRIMY_DWARF_WEED,-50,30],[I.GRIMY_LANTADYME,-30,40],[I.GRIMY_CADANTINE,-10,50],[I.GRIMY_KWUARM,10,60],
    [I.GRIMY_AVANTOE,20,60],[I.GRIMY_IRIT_LEAF,30,70],[I.GRIMY_TARROMIN,70,-20],[I.GRIMY_HARRALANDER,100,-30],[I.GRIMY_MARRENTILL,170,-40]])
    if (Math.random() < C.probability(low, high, l)) return id;
  return I.GRIMY_GUAM_LEAF;
}

// Wiki (Herb sack): an open sack stores the herbs harvested from a herbiboar, provided there is space for them.
function harvestInto(player, rewards) {
  const Guild = require("../farming/Guild.Farming"), { sack, stored, rest } = Guild.splitForOpenSack(player, rewards);
  if (!C.exchange(player, [], rest)) return false;
  for (const [id, amount] of stored) Guild.storeCrop(player, sack, id, amount);
  if (stored.length) player.getInventory().refreshItems();
  return true;
}

function harvest({ player, npc }) {
  const hunt = hunts.get(player);
  if (!hunt || hunt.npc !== npc) return false;
  if (hunt.leaving || !C.nearby(player, npc) || !C.requireLevel(player, 31, H.core.Skill.HERBLORE)) return true;
  hunt.rewards ??= Array.from({ length: C.roll(1, 3) + (C.hasTool(player, H.core.ItemIdentifiers.MAGIC_SECATEURS) ? 1 : 0) }, () => [herb(player), 1]);
  if (!C.begin(player, 2, HARVEST_ANIMATION, () => {
    hunt.leaving = false;
    if (hunts.get(player) !== hunt || !C.requireLevel(player, 31, H.core.Skill.HERBLORE) || !harvestInto(player, hunt.rewards)) return;
    player.getSkillManager().addExperiences(H.core.Skill.HERBLORE, (hunt.rewards.length - 1) * 25);
    H.api.emitCustomEvent("hunter:success", { player, skill: H.core.Skill.HUNTER, method: "herbiboar", npcId: H.core.NpcIdentifiers.HERBIBOAR, petChance: 6500, xp: 0 });
    for (const [itemId] of hunt.rewards) H.api.emitCustomEvent("hunter:herbiboar-herb", { player, itemId });
    const count = Number(player.getAttribute(COUNT_ATTRIBUTE) ?? 0) + 1;
    player.setAttribute(COUNT_ATTRIBUTE, count);
    player.getPacketSender().sendSound(HARVEST_SOUND, 1, 0);
    player.sendMessage("You harvest herbs from the herbiboar, whereupon it escapes.");
    player.sendMessage(`Your herbiboar harvest count is: <col=ff0000>${count}</col>.`);
    clear({ player });
  }, () => { hunt.leaving = false; })) return true;
  hunt.leaving = true;
  npc.performAnimation(new H.core.Animation(WAKE_ANIMATION));
  return true;
}
function process() {
  for (const [player, hunt] of hunts) {
    if (H.tick >= hunt.due || hunt.area !== player.getPrivateArea() || !C.active(player)) clear({ player });
    else if (hunt.npc && !hunt.leaving && H.tick >= hunt.stun) {
      hunt.npc.performAnimation(new H.core.Animation(C.ANIM.HERBI_STUN));
      hunt.stun = H.tick + 4;
    }
  }
}
module.exports = { inspect, checkCount, toggleWarning, attack, harvest, clear, process, experience, herb, data, trailFind, IGNORE_WARNING_ATTRIBUTE };
