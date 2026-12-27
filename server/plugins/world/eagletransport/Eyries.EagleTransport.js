/**
 * Getting into the three far eyries on foot (Wiki: Eagle_transport_system, Growing_vine):
 * - each has a cave in and a cave out: the line and the move a tick after reaching it (the Eagles' Peak capture).
 *   Its big opening, the eagles' way, is only the player's "big drop" line (t2855, t2934, t2977);
 * - Feldip's entrance is up a vine: a garden cane, thatching spar or teasing stick stuck in by the
 *   young vine guides it, and after about 40 minutes it is tall enough to climb ("Those vines
 *   should be worth checking on now."). Its cave's Enter needs the same tall vine (Wiki: Cave
 *   (Feldip Hills eagle transport)); the cave's exit leads down by it whenever;
 * - Uzer's eagles are behind a boulder: from the cave's side, 45 Strength (boosts count) pushes it out of the way
 *   as the capture plays it; from the eagles' side it doesn't move. NPCs don't block players here, so its tiles
 *   are clipped where it stands;
 * - Rellekka's cliff is an Agility shortcut (plugins/skills/data/agility-shortcuts.json).
 * The vine grows while the player is logged in, counted in game ticks and banked every so often
 * (and at logout), so a server restart loses little of it.
 */
const Common = require("./Common.EagleTransport");

const VINE_ATTRIBUTE = "eagle-transport:vine";
const DESERT_ATTRIBUTE = "eagle-transport:unblocked-desert";

const cycle = () => Common.core.World.getProcessCycle();

// --- Caves

function caveFor(objectId, end) {
  const { ids, data } = Common;
  return Object.values(data.eyries).find((eyrie) => ids.locs[eyrie[end]] === objectId) ?? null;
}

/** Through a cave: the line and the move together, a tick after reaching it, with no fade. */
function throughCave(player, tile, line) {
  Common.travel(player, tile, Common.data.caveTicks,
    () => player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, Common.message(line)), { fade: false });
}

function enterCave({ player, objectId }) {
  const eyrie = caveFor(objectId, "enter");
  if (!eyrie) return false;
  // The Feldip cave's mouth is at the foot of the cliff, under the vine (Wiki:
  // Cave (Feldip Hills eagle transport)): both the cave's Enter and the vine's Climb need the tall vine.
  if (eyrie === Common.data.eyries.jungle && !jungleVineOpen(player)) return true;
  throughCave(player, eyrie.inside, "caveEnter");
  return true;
}

function exitCave({ player, objectId }) {
  const drop = caveFor(objectId, "drop");
  if (drop) {
    bigDrop(player);
    return true;
  }
  const eyrie = caveFor(objectId, "exit");
  if (!eyrie) return false;
  throughCave(player, eyrie.outside, "caveExit");
  return true;
}

/** The eagles' big opening: the player's own line, and they stay (t2848-2859). */
function bigDrop(player) {
  const { DialogueChainBuilder, PlayerDialogue, EndDialogue } = Common.core;
  const chain = new DialogueChainBuilder();
  chain.add(new PlayerDialogue(0, Common.message("drop"), Common.ids.seqs.dropChat));
  chain.add(new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

// --- The Feldip vine

/** { grown, since, notified }: ticks grown before `since` (the cycle it was last counted from). */
function vineState(player) {
  const state = player.getAttribute(VINE_ATTRIBUTE);
  return state && typeof state === "object" && Number.isFinite(state.grown) ? state : null;
}

function vineTicks(player) {
  const state = vineState(player);
  if (!state) return -1;
  return state.grown + Math.max(0, cycle() - (Number(state.since) || cycle()));
}

function vineStage(player) {
  const ticks = vineTicks(player);
  const { vine } = Common.data;
  if (ticks < 0) return 0;
  if (ticks >= vine.tallTicks) return vine.stages.tall;
  if (ticks >= vine.growingTicks) return vine.stages.growing;
  return vine.stages.guided;
}

function sendVine(player) {
  player.getPacketSender().sendVarbit(Common.ids.varbits.vine, vineStage(player));
}

const guideItems = () => {
  const { objs } = Common.ids;
  return [objs.gardenCane, objs.sparLight, objs.sparMedium, objs.sparDense, objs.teasingStick];
};

/** An item used on the young vine: stuck in to guide its growth (used up). */
function guideVine(event) {
  const { player } = event;
  if (event.objectId !== Common.ids.locs.vine || !guideItems().includes(event.itemId)) return;
  event.handled = true;
  if (!Common.questComplete(player)) return;
  if (vineState(player)) {
    player.sendMessage(Common.message("vineAlready"));
    return;
  }
  player.getInventory().delete(event.itemId, 1);
  player.setAttribute(VINE_ATTRIBUTE, { grown: 0, since: cycle(), notified: false });
  sendVine(player);
  const name = Common.core.ItemDefinition.forId(event.itemId)?.getName?.() ?? "stick";
  player.sendMessage(Common.message("vineGuided", { item: name.toLowerCase() }));
}

/** The Feldip eyrie's one entrance gate: the vine must be tall (the cave Enter and vine Climb share it). */
function jungleVineOpen(player) {
  if (vineStage(player) === Common.data.vine.stages.tall) return true;
  player.sendMessage(Common.message("vineNotReady"));
  return false;
}

function climbVine({ player, objectId }) {
  if (objectId !== Common.ids.locs.vine) return false;
  if (!jungleVineOpen(player)) return true;
  Common.travel(player, Common.data.eyries.jungle.inside, Common.data.vineClimbTicks);
  return true;
}

/** The vine's stage on the player's tick: the varbit as it changes, and the line once it's tall. */
function tendVine({ player }) {
  const state = vineState(player);
  if (!state || state.notified === true) return;
  if (Number.isFinite(state.since) && cycle() - state.since >= Common.data.vine.bankEveryTicks) {
    player.setAttribute(VINE_ATTRIBUTE, { ...state, grown: vineTicks(player), since: cycle() });
    return tendVine({ player });
  }
  const stage = vineStage(player);
  if (stage === state.sentStage) return;
  state.sentStage = stage;
  sendVine(player);
  if (stage === Common.data.vine.stages.tall) {
    state.notified = true;
    player.setAttribute(VINE_ATTRIBUTE, { ...state });
    player.sendMessage(Common.message("vineGrown"));
  }
}

/** Logging out banks the growth so far; logging in counts on from now. */
function vineLogout({ player }) {
  const state = vineState(player);
  if (!state) return;
  player.setAttribute(VINE_ATTRIBUTE, { grown: vineTicks(player), since: null, notified: state.notified === true });
}

function vineLogin({ player }) {
  const state = vineState(player);
  if (state) player.setAttribute(VINE_ATTRIBUTE, { grown: state.grown, since: cycle(), notified: state.notified === true });
  sendVine(player);
  player.getPacketSender().sendVarbit(Common.ids.varbits.unblockedDesert, player.getAttribute(DESERT_ATTRIBUTE) === true ? 1 : 0);
}

// --- The Uzer boulder

/** The one boulder: its NPC once seen, whether it stands pushed, and the watch that puts it back. */
const boulder = { npc: null, pushed: false, watching: false };

const boulderTiles = (pushed) => {
  const shift = pushed ? Common.data.boulder.steps : 0;
  return Common.data.boulder.tiles.map(([x, y]) => [x, y + shift]);
};

/** Its tiles block the passage where it stands (the Wiki's rule): Push is the way past. */
function clipBoulder() {
  const { RegionManager } = Common.core;
  for (const [x, y] of boulderTiles(boulder.pushed)) RegionManager.addClipping(x, y, 0, RegionManager.BLOCKED_TILE, null);
}

function unclipBoulder() {
  const { RegionManager } = Common.core;
  for (const [x, y] of boulderTiles(boulder.pushed)) RegionManager.removeClipping(x, y, 0, RegionManager.BLOCKED_TILE, null);
}

/** Moves the boulder's clipping with it: pushed out of the passage, or back into it. */
function setPushed(pushed) {
  if (boulder.pushed === pushed) return;
  unclipBoulder();
  boulder.pushed = pushed;
  clipBoulder();
}

/**
 * Push, from the cave's side only (t3186-3193): the player slides five tiles north on the click's tick, the
 * boulder goes a tile north a tick, and eaglepeak_unblocked_desert is set as the push ends. From the eagles' side,
 * or once it is already out of the way, it is the wrong-side line (t2942; the second is Ours).
 */
function pushBoulder({ player, npc }) {
  const { ids, data, core } = Common;
  if (npc?.getId?.() !== ids.npcs.boulder) return false;
  if (player.__eagleTravelling) return true;
  if (boulder.pushed || player.getLocation().getY() > data.boulder.south) {
    player.sendMessage(Common.message("boulderWrongSide"));
    return true;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.STRENGTH) < data.boulder.strength) {
    player.sendMessage(Common.message("boulderWeak"));
    return true;
  }
  boulder.npc = npc;
  setPushed(true);
  slidePast(player);
  const [x, y, z] = data.boulder.home;
  for (let step = 1; step <= data.boulder.steps; step++) {
    Common.later(step, () => npc.teleportInView?.(new core.Location(x, y + step, z)));
  }
  watchBoulder();
  return true;
}

/** The player's side of the push: on the landing tile at once, the slide drawn from where they stood. */
function slidePast(player) {
  const { ids, data, core } = Common;
  const { slide } = data.boulder;
  const from = player.getLocation().clone();
  const to = Common.toLocation(data.boulder.landing);
  const trip = {};
  const movement = player.getMovementQueue();
  player.__eagleTravelling = trip;
  movement.setBlockMovement?.(true);
  movement.reset?.();
  player.moveTo(to);
  // Saved with the move, so a logout mid-push still counts as past the boulder (boulderLogin); the varbit is live's,
  // sent as the push ends.
  player.setAttribute(DESERT_ATTRIBUTE, true);
  const move = new core.ForceMovement(from, new core.Location(to.getX() - from.getX(), to.getY() - from.getY()),
    slide.startCycle, slide.endCycle, 0, -1);
  player.setForceMovement?.(move);
  player.performAnimation(new core.Animation(ids.seqs.push, slide.seqDelay));
  Common.later(data.boulder.endTicks, () => {
    if (player.getForceMovement?.() === move) player.setForceMovement(null);
    if (player.__eagleTravelling !== trip) return;
    player.__eagleTravelling = null;
    movement.setBlockMovement?.(false);
    player.performAnimation(new core.Animation(-1));
    player.getPacketSender().sendVarbit(ids.varbits.unblockedDesert, 1);
  });
}

/** Once nobody is left in the eyrie, the boulder goes back across the passage (Ours: live's is a copy per visit). */
function watchBoulder() {
  if (boulder.watching) return;
  boulder.watching = true;
  const check = () => {
    let occupied = false;
    Common.core.World.getPlayers().forEach((other) => {
      if (other && Common.inBox(other.getLocation(), Common.data.eyries.desert.box)) occupied = true;
    });
    if (occupied) {
      Common.later(Common.data.boulder.resetCheckTicks, check);
      return;
    }
    boulder.watching = false;
    resetBoulder();
  };
  Common.later(Common.data.boulder.endTicks + Common.data.boulder.resetCheckTicks, check);
}

/** The boulder's NPC: the one pushed this run, else the spawn on its home tile (after a restart). */
function findBoulder() {
  if (boulder.npc?.isRegistered?.() !== false && boulder.npc) return boulder.npc;
  const [x, y, z] = Common.data.boulder.home;
  for (const npc of [...Common.core.World.getNpcs()]) {
    const at = npc?.getLocation?.();
    if (npc?.getId?.() === Common.ids.npcs.boulder && at?.getX() === x && at?.getY() === y && at?.getZ() === z) return npc;
  }
  return null;
}

/**
 * Logging in past the boulder: live's eyrie is the player's own copy, so whoever got past it would still find it out
 * of the way. Here the one boulder may have gone back while they were away, which would shut them in, so it is
 * pushed again (Ours). That holds for anyone north of it, whether they pushed it, walked through someone else's push
 * or came by eagle, as the shared boulder is already passable to anyone while pushed.
 */
function boulderLogin({ player }) {
  const { data } = Common;
  if (boulder.pushed) return;
  const at = player.getLocation();
  if (!Common.inBox(at, data.eyries.desert.box) || at.getY() <= data.boulder.south) return;
  const npc = findBoulder();
  if (!npc) return;
  boulder.npc = npc;
  setPushed(true);
  const [x, y, z] = data.boulder.home;
  npc.moveTo?.(new Common.core.Location(x, y + data.boulder.steps, z));
  watchBoulder();
}

function resetBoulder() {
  setPushed(false);
  boulder.npc?.moveTo?.(Common.toLocation(Common.data.boulder.home));
}

function attach(api) {
  api.onServerStartup(clipBoulder);
  api.onRegionLoaded(({ regionId }) => {
    const [x, y] = Common.data.boulder.tiles[0];
    if (regionId === ((x >> 6) << 8 | (y >> 6))) clipBoulder();
  });
  api.persistAttribute(VINE_ATTRIBUTE, null);
  api.persistAttribute(DESERT_ATTRIBUTE, false);
  api.onObjectInteraction("Cave", { Enter: enterCave, Exit: exitCave });
  for (const name of ["Young vine", "Growing vine", "Tall vine"]) api.onObjectInteraction(name, { Climb: climbVine });
  api.onItemOnObject(guideVine, { noted: false });
  api.onNpcInteraction("Boulder", { Push: pushBoulder });
  api.onPlayerProcess(tendVine);
  api.onPlayerLogout(vineLogout);
  api.onPlayerLogin(vineLogin);
  api.onPlayerLogin(boulderLogin);
}

module.exports = {
  attach, clipBoulder, resetBoulder, enterCave, exitCave, guideVine, climbVine, tendVine, vineStage, vineTicks, vineLogout, vineLogin,
  pushBoulder, boulderLogin, boulder,
  VINE_ATTRIBUTE, DESERT_ATTRIBUTE,
};
