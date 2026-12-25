/**
 * Vampyrium's six bloodwood trees (https://oldschool.runescape.wiki/w/Bloodwood_tree, oldid 15424248) and the axe the
 * player pulls back to chop them. The engorged tree is EngorgedBloodwood.Woodcutting.js; docs/bloodwood-trees.md has
 * the sources and the list of what is ours.
 *
 * Every tree is each player's own: the map objects are multilocs on varbits, so nothing in the world changes. One tree
 * goes round like this:
 * - the first click puts an empty bucket under it and an axe appears over the player (an NPC only they see);
 * - two pull-backs of that axe, then a click on the tree: one chop. Enough chops open the tree;
 * - 110 sap runs into the bucket, one a tick. The wound closes after 30, and each tap opens it for another 30;
 * - with the sap gone the bucket is full, and the next click takes it.
 * Walking off or teleporting undoes the tree, but its bucket stays, over a logout too.
 */
const TREE_NAME = "Bloodwood tree";
const QUEST = "the_blood_moon_rises";
const REQUIRED_LEVEL = 77;

/** The trees' map objects, south-west tile and bucket object, in the order of their varbits. */
const TREES = [
  { id: 33393, x: 2596, y: 7779, bucket: 33399 },
  { id: 33394, x: 2600, y: 7783, bucket: 33400 },
  { id: 33395, x: 2604, y: 7780, bucket: 33401 },
  { id: 33396, x: 2700, y: 7824, bucket: 33402 },
  { id: 33397, x: 2693, y: 7822, bucket: 33403 },
  { id: 33398, x: 2698, y: 7819, bucket: 33404 },
];
const TREE_INDEX = new Map(TREES.map((tree, index) => [tree.id, index]));
const BUCKET_INDEX = new Map(TREES.map((tree, index) => [tree.bucket, index]));

/** Per tree, numbered 1 to 6. */
const VARBITS = {
  chopped: "bloodwood_tree_chopping_progress",
  sap: "bloodwood_tree_bleeding_progress",
  clot: "bloodwood_tree_progress_to_clot",
  bucket: "bloodwood_tree_bucket_placed",
  visual: "bloodwood_tree_visual_state",
};
const VISUAL = { WHOLE: 0, OPEN: 1, CLOTTED: 2 };
const BUCKET = { NONE: 0, PLACED: 1, FULL: 2 };
/** Shows the axe over the player with its Pull-back option (NPC 15734 becomes 15735). */
const AXE_VARBIT = "equipment_activity_locked_temp";
const BUCKETS_ATTRIBUTE = "bloodwood:buckets";

/** The chopping bar's length, and what an axe adds to it at level 99: these give all eight rows of the Wiki's table. */
const CHOPPED = 3800;
const STEP_BY_TIER = [110, 120, 130, 140, 150, 160, 170, 175]; // bronze to dragon; adamant to dragon fit the table
const CRYSTAL_STEP = 190;
const FELLING_STEP = 30;
const TABLE_LEVEL = 99;

const SAP = 110;
const SAP_PER_TAP = 30;
/** Sap that has to run out of a wound before it can be tapped again. */
const RETAP_AFTER = 10;
const XP_PER_SAP = 17;
/** Wiki: 29 to 31 XP a chop, 29.7 on average. [XP, share] */
const CHOP_XP = [[29, 0.5], [30, 0.3], [31, 0.2]];
const PET_BASE = 969283;
/** Wiki, 15 July 2026: a crystal axe loses a charge on one chop in ten here. */
const CRYSTAL_CHARGE_CHANCE = 0.1;

const PULLS = 2;
const HOLD_TICKS = 10;
/** Further from a tree than this, what was done to it is undone. */
const LEAVE_DISTANCE = 15;

const NPC = { BAR: 15733, AXE: 15734 };
const TREE_BAR = { id: 84, width: 120 };
const AXE_BAR = { id: 83, width: 120, pullCycles: 15, chopCycles: 8 };
const CYCLES_PER_TICK = 30;
const ANIMATIONS = {
  firstPull: "human_felling_charge_slow01",
  secondPull: "human_felling_charge_slow02",
  bothPulls: "human_felling_charge_fast01",
  failed: "human_felling_botch01",
  tap: "human_felling_tap01",
};

const PULL_FURTHER = "You need to pull your axe back further.";
const HELD_TOO_LONG = "You can’t hold your axe back for that long.";
const NEED_QUEST = "You need to complete The Blood Moon Rises to chop this tree.";
const NEED_BUCKET = "You need an empty bucket to collect the tree's sap.";
const NO_ROOM = "You don't have enough inventory space.";

let api = null;
let core = null;
let helpers = null;
let tick = 0;

/** player -> { trees: Map(index -> state), axe, focus, teleports }. Only players with something under way are in it. */
const sessions = new Map();

function sessionOf(player) {
  let session = sessions.get(player);
  if (!session) sessions.set(player, session = { trees: new Map(), axe: null, focus: null, teleports: player.getTeleportSerial() });
  return session;
}

function treeState(session, index) {
  let state = session.trees.get(index);
  if (!state) session.trees.set(index, state = { chopped: 0, sap: 0, wound: 0, open: 0, bar: null });
  return state;
}

const sendVarbit = (player, name, value) => player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(name), value);
const sendTreeVarbit = (player, name, index, value) => sendVarbit(player, `${VARBITS[name]}${index + 1}`, value);
const animate = (player, name) => player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(name)));

const bucketAt = (player, index) => player.getAttribute(BUCKETS_ATTRIBUTE)?.[index] ?? BUCKET.NONE;

function setBucket(player, index, value) {
  const buckets = TREES.map((_, i) => bucketAt(player, i));
  buckets[index] = value;
  player.setAttribute(BUCKETS_ATTRIBUTE, buckets);
  sendTreeVarbit(player, "bucket", index, value);
}

function spawnOwn(player, id, x, y) {
  const npc = api.spawnNpc({ id, x, y, z: player.getLocation().getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
  npc?.setFlag?.("combat:no-retaliate");
  npc?.getMovementQueue?.().setBlockMovement(true);
  return npc;
}

function faceTree(player, index) {
  const { x, y } = TREES[index];
  player.setMobileInteraction(null);
  player.forcePositionToFace(new core.Location(x, y, player.getLocation().getZ()));
}

// ---- The bar over a tree ----

function showTreeBar(player, index, state) {
  state.bar ??= spawnOwn(player, NPC.BAR, TREES[index].x, TREES[index].y);
  if (state.wound > 0) {
    const fill = (sap) => (sap * TREE_BAR.width) / SAP_PER_TAP;
    state.bar?.showHeadbar(TREE_BAR.id, { fill: fill(state.wound), endFill: 0, duration: state.wound * CYCLES_PER_TICK });
  } else if (state.sap <= 0) {
    state.bar?.showHeadbar(TREE_BAR.id, { fill: (state.chopped * TREE_BAR.width) / CHOPPED });
  }
}

function forgetTree(player, session, index) {
  const state = session.trees.get(index);
  if (!state) return;
  if (state.bar) api.removeNpc(state.bar);
  session.trees.delete(index);
  if (session.focus?.index === index) session.focus = null;
}

/** Undoes what was done to a tree; its bucket stays. */
function resetTree(player, session, index) {
  if (session.axe?.index === index) dropAxe(player, session);
  forgetTree(player, session, index);
  for (const name of ["chopped", "sap", "clot", "visual"]) sendTreeVarbit(player, name, index, 0);
}

// ---- The axe over the player ----

/** The axe shown in the player's hands, which need not be the worn one (Wiki: Axe (Bloodwood tree)). */
function showInHands(player, axe) {
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const twoHanded = core.ItemDefinition.forId(axe.id)?.isDoubleHanded?.() === true;
  player.setDisplayedEquipment({ [WEAPON_SLOT]: axe.id, ...(twoHanded ? { [SHIELD_SLOT]: -1 } : {}) });
}

function raiseAxe(player, session, index, axe) {
  dropAxe(player, session);
  const at = player.getLocation().clone();
  const npc = spawnOwn(player, NPC.AXE, at.getX(), at.getY());
  if (!npc) return;
  session.axe = { index, npc, at, axe, pulls: 0, pulledTick: -1, choppedTick: -1 };
  sendVarbit(player, AXE_VARBIT, 1);
  showInHands(player, axe);
}

function dropAxe(player, session) {
  if (!session.axe) return;
  api.removeNpc(session.axe.npc);
  session.axe = null;
  sendVarbit(player, AXE_VARBIT, 0);
  player.setDisplayedEquipment(null);
}

/**
 * "The highest tier axe present, rather than prioritising an equipped axe" (Wiki: Axe (Bloodwood tree)): crystal before
 * infernal, unlike at other trees. Within a tier the felling axe, which needs no rations here. Without any, whatever
 * stands in for an axe at other trees.
 */
function bestAxe(player) {
  const better = (axe, best) => (tierStep(axe) - tierStep(best) || Number(axe.felling === true) - Number(best.felling === true)) > 0;
  const [first, ...rest] = helpers.usableAxes(player);
  return first ? rest.reduce((best, axe) => (better(axe, best) ? axe : best), first) : helpers.findBestUsableAxe(player);
}

/** The best axe carried or worn; the one in the player's hands follows it. Says so and returns null without one. */
function usableAxe(player, session) {
  const axe = bestAxe(player);
  if (!axe) {
    player.sendMessage(helpers.noAxeMessage);
    dropAxe(player, session);
    return null;
  }
  if (session.axe && session.axe.axe.id !== axe.id) {
    session.axe.axe = axe;
    showInHands(player, axe);
  }
  return axe;
}

function letAxeGo(axe) {
  axe.npc.showHeadbar(AXE_BAR.id, { fill: axe.pulls * (AXE_BAR.width / PULLS), endFill: 0, duration: AXE_BAR.chopCycles });
  axe.pulls = 0;
}

function pullBack(event) {
  const { player, npc, clickType } = event;
  const session = sessions.get(player);
  const axe = session?.axe;
  if (!axe || axe.npc !== npc || clickType !== 1) return;
  event.handled = true;
  faceTree(player, axe.index);
  if (!usableAxe(player, session)) return;
  // Too early on the chop's own tick, the axe still being in the tree; and two pulls are as far as it goes.
  if (axe.choppedTick === tick || axe.pulls >= PULLS) return;
  axe.pulls++;
  if (axe.pulls === 1) animate(player, ANIMATIONS.firstPull);
  else animate(player, axe.pulledTick === tick ? ANIMATIONS.bothPulls : ANIMATIONS.secondPull);
  const step = AXE_BAR.width / PULLS;
  const from = axe.pulledTick === tick ? 0 : (axe.pulls - 1) * step;
  axe.npc.showHeadbar(AXE_BAR.id, { fill: from, endFill: axe.pulls * step, duration: AXE_BAR.pullCycles });
  axe.pulledTick = tick;
}

/** The axe stands on the player's own tile, which only a longer reach counts as beside them. */
function reachAxe(event) {
  if (sessions.get(event.player)?.axe?.npc !== event.npc) return;
  event.range = 2;
  event.ignoreProjectileClip = true;
}

/**
 * A click on the tree being chopped counts where the player stands, in its turn among the tick's clicks: a pull-back
 * after it on the same tick is only too early for the next chop and doesn't take the chop's place.
 */
function reachTree(event) {
  const axe = sessions.get(event.player)?.axe;
  if (axe && TREE_INDEX.get(event.objectId) === axe.index && axe.at.equals(event.player.getLocation())) event.approachRange = 1;
}

// ---- Chopping ----

function questDone(player) {
  const request = { player, key: QUEST, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Whether the player may chop here, with the one line that says why not. */
function mayChop(player) {
  if (!questDone(player)) {
    player.sendMessage(NEED_QUEST);
    return false;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING) < REQUIRED_LEVEL) {
    player.sendMessage(helpers.levelMessage({ requiredLevel: REQUIRED_LEVEL }));
    return false;
  }
  return true;
}

/** What an axe of this tier adds to the bar at level 99, before a felling axe's extra. */
function tierStep(axe) {
  const { CRYSTAL_AXE, CRYSTAL_FELLING_AXE } = core.ItemIdentifiers;
  const crystal = axe.id === CRYSTAL_AXE || axe.id === CRYSTAL_FELLING_AXE;
  return crystal ? CRYSTAL_STEP : STEP_BY_TIER[axe.tier] ?? STEP_BY_TIER[0];
}

function chopStep(player, axe) {
  const step = tierStep(axe) + (axe.felling ? FELLING_STEP : 0);
  return Math.max(1, Math.round((step * player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING)) / TABLE_LEVEL));
}

function rollChopXp() {
  let roll = Math.random();
  for (const [xp, share] of CHOP_XP) if ((roll -= share) < 0) return xp;
  return CHOP_XP.at(-1)[0];
}

function landChop(player, session, index, axe) {
  const state = treeState(session, index);
  const held = session.axe;
  letAxeGo(held);
  held.choppedTick = tick;
  player.performAnimation(new core.Animation(axe.animationId));
  state.chopped = Math.min(CHOPPED, state.chopped + chopStep(player, axe));
  const { CRYSTAL_AXE, CRYSTAL_FELLING_AXE } = core.ItemIdentifiers;
  if ((axe.id === CRYSTAL_AXE || axe.id === CRYSTAL_FELLING_AXE) && Math.random() < CRYSTAL_CHARGE_CHANCE) {
    helpers.useCrystalCharge(player, axe.id);
  }
  player.getSkillManager().addExperiences(core.Skill.WOODCUTTING, rollChopXp());
  api.emitCustomEvent("pets:skilling-roll", { player, skill: core.Skill.WOODCUTTING, petBase: PET_BASE, handled: false });
  if (state.chopped < CHOPPED) {
    sendTreeVarbit(player, "chopped", index, state.chopped);
    showTreeBar(player, index, state);
    return;
  }
  state.chopped = 0;
  state.sap = SAP;
  sendTreeVarbit(player, "chopped", index, 0);
  sendTreeVarbit(player, "sap", index, SAP);
  dropAxe(player, session);
  openWound(player, index, state);
}

function chop(player, index) {
  const session = sessionOf(player);
  const { inventory, bucketId } = pack(player);
  if (bucketAt(player, index) === BUCKET.FULL) return takeBucket(player, index);
  if (!mayChop(player)) return;
  const axe = usableAxe(player, session);
  if (!axe) return;
  const placing = bucketAt(player, index) === BUCKET.NONE;
  if (placing) {
    if (!inventory.contains(bucketId)) {
      player.sendMessage(NEED_BUCKET);
      return;
    }
    inventory.deleteNumber(bucketId, 1);
    setBucket(player, index, BUCKET.PLACED);
  }
  setFocus(player, session, index);
  const held = session.axe;
  if (placing || held?.index !== index) {
    raiseAxe(player, session, index, axe);
    showTreeBar(player, index, treeState(session, index));
    return;
  }
  if (held.choppedTick === tick) return;
  if (held.pulls >= PULLS && held.pulledTick < tick) return landChop(player, session, index, axe);
  if (held.pulls > 0) letAxeGo(held);
  animate(player, ANIMATIONS.failed);
  player.sendMessage(PULL_FURTHER);
}

// ---- Sap ----

function pack(player) {
  return { inventory: player.getInventory(), bucketId: core.ItemIdentifiers.BUCKET, sapId: core.ItemIdentifiers.BUCKET_OF_BLOODWOOD_SAP };
}

/** The tree last worked on, while the player still stands where they did it. */
function setFocus(player, session, index) {
  session.focus = { index, at: player.getLocation().clone() };
}

const focusedOn = (player, session, index) => session.focus?.index === index && session.focus.at.equals(player.getLocation());

function openWound(player, index, state) {
  state.wound = Math.min(SAP_PER_TAP, state.sap);
  state.open = 0;
  sendTreeVarbit(player, "clot", index, 0);
  sendTreeVarbit(player, "visual", index, VISUAL.OPEN);
  showTreeBar(player, index, state);
}

function tap(player, index) {
  const session = sessions.get(player);
  const state = session?.trees.get(index);
  if (!state || state.sap <= 0) return;
  setFocus(player, session, index);
  if (state.wound > 0 && state.open < RETAP_AFTER) return;
  dropAxe(player, session);
  animate(player, ANIMATIONS.tap);
  openWound(player, index, state);
  player.getSkillManager().addExperiences(core.Skill.WOODCUTTING, state.wound * XP_PER_SAP);
}

/** One sap a tick out of an open wound. */
function drip(player, session, index, state) {
  if (state.wound <= 0) return;
  state.wound--;
  state.sap--;
  state.open++;
  sendTreeVarbit(player, "sap", index, state.sap);
  sendTreeVarbit(player, "clot", index, state.sap > 0 ? state.open : 0);
  if (state.wound > 0) return;
  if (state.sap > 0) {
    sendTreeVarbit(player, "visual", index, VISUAL.CLOTTED);
    return;
  }
  sendTreeVarbit(player, "visual", index, VISUAL.WHOLE);
  setBucket(player, index, BUCKET.FULL);
  if (state.bar) api.removeNpc(state.bar);
  session.trees.delete(index);
}

/**
 * Takes the full bucket. Still on that tree from a tap, the player puts the next empty one in its place at once, which
 * also makes room for the full one in a full pack.
 */
function takeBucket(player, index) {
  if (bucketAt(player, index) !== BUCKET.FULL) return;
  const session = sessionOf(player);
  const { inventory, bucketId, sapId } = pack(player);
  const slot = inventory.getItems().findIndex((item) => item?.getId() === bucketId);
  const swap = slot >= 0 && focusedOn(player, session, index);
  if (!swap && inventory.getFreeSlots() <= 0) {
    player.sendMessage(NO_ROOM);
    return;
  }
  if (swap) inventory.setItem(slot, new core.Item(sapId, 1)).refreshItems();
  else inventory.adds(sapId, 1);
  setBucket(player, index, swap ? BUCKET.PLACED : BUCKET.NONE);
  setFocus(player, session, index);
  if (!swap || !questDone(player)) return;
  const axe = bestAxe(player);
  if (!axe || player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING) < REQUIRED_LEVEL) return;
  raiseAxe(player, session, index, axe);
  showTreeBar(player, index, treeState(session, index));
}

// ---- Events ----

function clickTree(event, action) {
  const index = TREE_INDEX.get(event.object.getId());
  if (index === undefined) return false;
  event.player.getSkillManager().stopSkillable?.();
  faceTree(event.player, index);
  action(event.player, index);
  return true;
}

function clickToChop(event) {
  return clickTree(event, chop);
}

function clickToTap(event) {
  return clickTree(event, tap);
}

/** The full bucket's own object is nameless, so its Take comes in by id. */
function clickBucket(event) {
  const index = BUCKET_INDEX.get(event.object?.getId?.());
  if (index === undefined || event.clickType !== 1) return;
  event.handled = true;
  takeBucket(event.player, index);
}

function away(player, index) {
  const at = player.getLocation();
  const tree = TREES[index];
  return at.getZ() !== 0 || Math.max(Math.abs(at.getX() - tree.x), Math.abs(at.getY() - tree.y)) > LEAVE_DISTANCE;
}

/**
 * A death ends everything at the trees, before the sap of that tick runs. So does a teleport, however short: "teleporting or
 * walking away far enough" (Wiki). The server takes no clicks on the tick of either.
 */
const isOver = (player, session) => player.getHitpoints() <= 0 || player.getTeleportSerial() !== session.teleports;

function processPlayer(player, session) {
  if (!player.isRegistered() || isOver(player, session)) return end({ player });
  for (const [index, state] of [...session.trees]) {
    if (away(player, index)) resetTree(player, session, index);
    else drip(player, session, index, state);
  }
  const axe = session.axe;
  if (axe) {
    if (!player.getLocation().equals(axe.at)) dropAxe(player, session);
    else {
      if (axe.pulls > 0 && tick - axe.pulledTick >= HOLD_TICKS) {
        letAxeGo(axe);
        player.sendMessage(HELD_TOO_LONG);
      } else if (axe.pulls > 0 && axe.pulledTick < tick) {
        axe.npc.showHeadbar(AXE_BAR.id, { fill: axe.pulls * (AXE_BAR.width / PULLS) });
      }
      const state = session.trees.get(axe.index);
      if (state) showTreeBar(player, axe.index, state);
    }
  }
  if (session.focus && !focusedOn(player, session, session.focus.index)) session.focus = null;
  if (!session.axe && !session.focus && session.trees.size === 0) sessions.delete(player);
}

function processTick() {
  tick++;
  for (const [player, session] of [...sessions]) processPlayer(player, session);
}

/** Attacking or being drawn into a fight takes the axe away, so the weapon in use is the one seen. */
function interrupted({ player, reason }) {
  const session = sessions.get(player);
  if (session && reason === "attack") dropAxe(player, session);
}

function end({ player }) {
  const session = sessions.get(player);
  if (!session) return;
  for (const index of [...session.trees.keys()]) resetTree(player, session, index);
  dropAxe(player, session);
  sessions.delete(player);
}

function restore({ player }) {
  TREES.forEach((_, index) => {
    if (bucketAt(player, index) !== BUCKET.NONE) sendTreeVarbit(player, "bucket", index, bucketAt(player, index));
  });
}

function startTicking() {
  core.TaskManager.submit(new (class BloodwoodTask extends core.Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      processTick();
    }
  })());
}

/** `woodcutting`: { findBestUsableAxe(player), usableAxes(player), levelMessage(tree), noAxeMessage, useCrystalCharge(player, axeId) }. */
function attach(pluginApi, woodcutting) {
  api = pluginApi;
  core = pluginApi.core;
  helpers = woodcutting;
  pluginApi.persistAttribute(BUCKETS_ATTRIBUTE, []);
  pluginApi.onServerStartup(startTicking);
  pluginApi.onObjectInteraction(TREE_NAME, { Chop: clickToChop, Tap: clickToTap });
  pluginApi.onObjectInteraction(clickBucket);
  pluginApi.onObjectRoute(reachTree);
  pluginApi.onNpcRoute(reachAxe);
  pluginApi.onNpcInteraction(pullBack);
  pluginApi.onCustomEvent("player:interaction-cleared", interrupted);
  pluginApi.onPlayerDisconnect(end);
  pluginApi.onPlayerLogin(restore);
}

module.exports = {
  attach,
  questDone,
  REQUIRED_LEVEL,
  NEED_QUEST,
  NEED_BUCKET,
  _test: { TREES, sessions, BUCKETS_ATTRIBUTE, PULL_FURTHER, HELD_TOO_LONG, NO_ROOM, HOLD_TICKS, LEAVE_DISTANCE },
};
