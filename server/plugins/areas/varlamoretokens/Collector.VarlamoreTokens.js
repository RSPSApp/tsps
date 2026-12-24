/**
 * The Collector in Civitas illa Fortis' Grand Museum (Wiki, The Collector): he appears to a player who yawns there wearing
 * one or two, not all three, of the "Yawn in the Fortis Grand Museum" clue's items, and trades the seven red tokens for a
 * nice key. The words are his Wiki transcript's "Varlamore token dialogue" (npc-dialogues.json).
 *
 * Ours: only the player who called him sees him; he stands beside them until spoken to, up to a minute, or until they
 * leave the building; he is gone two ticks after his wave; and another yawn while he is there calls nobody else.
 */
const Common = require("./Common.VarlamoreTokens");

const PAGE = "The Collector";
const TALK = { page: PAGE, variant: "varlamore-token-dialogue" };
const YAWN = 11; // the Emotes tab's slot for Yawn, looped or not
const WAVE = 863; // emote_wave, the Wave emote's
const CLUE_ITEMS = ["Emerald necklace", "Blue skirt", "Turquoise robe top"];
/** The building inside its walls, on all its floors; its front is set back between the two wings. */
const MUSEUM = { x: [1702, 1722], y: [3155, 3168], maxZ: 2 };
const PORCH = { x: [1707, 1717], y: [3155, 3158] };
const STAY_TICKS = 100;
const LEAVE_TICKS = 2;
const GONE = "The Collector waves at the player and disappears.";
const SHOWN = "MekO3c";
const HANDED_OVER = "s5VzWW";

/** Step id -> how many different red tokens that branch is for. */
const BRANCHES = new Map([
  ["ua2Xgo", (count) => count === 0],
  ["1GeQ_S", (count) => count > 0 && count < Common.RED.length],
  ["2WC63K", (count) => count === Common.RED.length],
]);

/** Player -> the Collector they called: { npc, task, leaving }. */
const visits = new WeakMap();

const within = (value, [low, high]) => value >= low && value <= high;

function inMuseum(player) {
  const at = player.getLocation();
  const [x, y] = [at.getX(), at.getY()];
  return at.getZ() <= MUSEUM.maxZ && within(x, MUSEUM.x) && within(y, MUSEUM.y) && !(within(x, PORCH.x) && within(y, PORCH.y));
}

function clueItemsWorn(player) {
  const { ItemDefinition } = Common.core();
  const items = player.getEquipment().getItems().filter((item) => item?.getId() > 0);
  const worn = new Set(items.map((item) => ItemDefinition.forId(item.getId()).getName()));
  return CLUE_ITEMS.filter((name) => worn.has(name)).length;
}

function dismiss(player) {
  const visit = visits.get(player);
  if (!visit) return;
  visits.delete(player);
  visit.task.stop();
  Common.api().removeNpc(visit.npc);
}

function tileBeside(player) {
  const { Location } = Common.core();
  const region = Common.api().getRegionManager();
  const at = player.getLocation();
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .find((tile) => !region.blocked(tile, null) && region.canMovestart(at, tile, 1, 1, null));
}

/** His stay: he goes when it runs out, unless he is mid-talk, or when his player leaves the building. */
function stay(player) {
  const { Task, TaskManager } = Common.core();
  let left = STAY_TICKS;
  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      left -= 1;
      const talking = player.getDialogueManager().getCurrent() != null;
      if (!player.isRegistered() || !inMuseum(player) || (left <= 0 && !talking)) dismiss(player);
    }
  })();
  TaskManager.submit(task);
  return task;
}

function onEmote({ player, slot }) {
  if (slot !== YAWN || visits.has(player) || player.getPrivateArea() || !inMuseum(player)) return;
  const worn = clueItemsWorn(player);
  if (worn === 0 || worn === CLUE_ITEMS.length) return;
  const tile = tileBeside(player);
  if (!tile) return;
  const npc = Common.api().spawnNpc({
    id: Common.core().NpcIdentifiers.THE_COLLECTOR, x: tile.getX(), y: tile.getY(), z: tile.getZ(),
    owner: player, ownerOnly: true, wanderRadius: 0,
  });
  if (!npc) return;
  npc.setPositionToFace(player.getLocation());
  visits.set(player, { npc, task: stay(player), leaving: false });
}

const isVisitor = (player, npc) => npc != null && visits.get(player)?.npc === npc;

/** Returns false for the Varrock Museum's own Collector, who has other things to say. */
function talkTo({ player, npc, npcId }) {
  if (!isVisitor(player, npc)) return false;
  if (visits.get(player).leaving) return true;
  Common.api().emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: TALK, exact: true, whileTalking: true });
  return true;
}

function answerBranch({ player, stepId, playing }) {
  const branch = playing?.page === PAGE ? BRANCHES.get(stepId) : null;
  return branch ? branch(Common.different(player, Common.RED)) : null;
}

/** The seven tokens for the key: they free the room it needs. */
function handOver(event) {
  const { player } = event;
  if (Common.different(player, Common.RED) < Common.RED.length) { event.end = true; return; }
  const key = Common.core().ItemIdentifiers.A_NICE_KEY;
  const inventory = player.getInventory();
  for (const id of Common.RED) inventory.deleteNumber(id, 1);
  inventory.add(new (Common.core().Item)(key, 1), true);
  event.box = { items: [Common.RED[0], key] };
}

function waveGoodbye(player, visit) {
  if (visit.leaving) return;
  visit.leaving = true;
  visit.npc.performAnimation(new (Common.core().Animation)(WAVE));
  const { TaskManager, CountdownTask } = Common.core();
  TaskManager.submit(new CountdownTask(player, LEAVE_TICKS, () => { if (visits.get(player) === visit) dismiss(player); }));
}

function onTalkAction(event) {
  const { player, npc, playing, stepId } = event;
  if (event.handled || playing?.page !== PAGE || !(stepId === SHOWN || stepId === HANDED_OVER || event.text === GONE)) return;
  if (!isVisitor(player, npc)) { event.end = true; return; }
  if (stepId === SHOWN) event.box = { items: [Common.RED[0], Common.RED[0]] };
  else if (stepId === HANDED_OVER) handOver(event);
  else if (event.text === GONE) { event.handled = true; waveGoodbye(player, visits.get(player)); }
}

function onLogout({ player }) {
  dismiss(player);
}

function attach(api) {
  api.onCustomEvent("player:emote", onEmote);
  api.onNpcInteraction(PAGE, { "Talk-to": talkTo });
  api.onNpcDialogueCondition(answerBranch);
  api.onCustomEvent("npc-dialogue:action", onTalkAction);
  api.onPlayerLogout(onLogout);
}

module.exports = { attach, visits, inMuseum, STAY_TICKS, LEAVE_TICKS };
