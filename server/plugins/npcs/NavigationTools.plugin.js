/**
 * The Treasure Trail navigation tools' first two steps (Wiki: Chart, Sextant): the Observatory professor's
 * chart, then Murphy's sextant. Brother Kojo's watch, for a player carrying both, is ClockTower.Quest's.
 * One recording follows the whole chain (rsprox 229/02597): the chart arrives as its item box opens (tick
 * 2459) and Murphy, talked to next, gives his old sextant the same way (tick 2595). Later the professor
 * replaces a lost chart and Murphy a lost sextant (Wiki transcripts).
 */
const CHART_ATTRIBUTE = "navigation-tools:chart-received";
const SEXTANT_ATTRIBUTE = "navigation-tools:sextant-received";
const PROFESSOR = "Observatory professor";
const MURPHY = "Murphy";
const TRAILS = "Talk about Treasure Trails.";
const PROFESSOR_FIRST = "standard-dialogue-before-observatory-quest";
const PROFESSOR_AGAIN = "standard-dialogue-before-observatory-quest-talking-to-him-after-claiming-a-chart-once";
const MURPHY_FIRST_SEXTANT = "standard-dialogue-first-time-obtaining-the-sextant";
const MURPHY_AGAIN = "standard-dialogue-subsequent-conversations";

let api;
const ids = () => api.core.ItemIdentifiers;

/** Carried or banked. */
function owns(player, itemId) {
  return player.getInventory().contains(itemId) || player.getBanks().some((bank) => bank?.contains?.(itemId));
}

/** Message step -> what its item box hands over. */
const GIVES = {
  dZ3Yhh: { page: PROFESSOR, item: "CHART", received: CHART_ATTRIBUTE },
  r5bAf6: { page: PROFESSOR, item: "CHART", received: CHART_ATTRIBUTE },
  DSSeCY: { page: MURPHY, item: "SEXTANT", received: SEXTANT_ATTRIBUTE },
  WQCxcH: { page: MURPHY, item: "SEXTANT", received: SEXTANT_ATTRIBUTE },
};

const hasSpace = (player) => player.getInventory().getFreeSlots() > 0;
const CONDITIONS = {
  qOLtp6: hasSpace, dGMRH3: (player) => !hasSpace(player),
  xTzmIM: hasSpace, "7Fowtu": (player) => !hasSpace(player),
  "l-Tv7D": (player) => owns(player, ids().CHART), iV6yIF: (player) => !owns(player, ids().CHART),
  "5T1fJB": (player) => !owns(player, ids().SEXTANT), "m-SEEQ": (player) => owns(player, ids().SEXTANT),
};

/** The steps under the page's "Talk about Treasure Trails." option. */
const trailSteps = (steps) => steps.flatMap((step) => step.options ?? []).find(({ text }) => text === TRAILS)?.steps ?? [];

/**
 * Before, during and after the Observatory Quest his first menu offers Treasure Trails, but the quest's own
 * pages leave the option empty and the page after it always repeats the first talk. His own page has both talks.
 */
function onChoice(event) {
  const { player, npc, npcId, option } = event;
  const { OBSERVATORY_PROFESSOR, OBSERVATORY_PROFESSOR_2 } = api.core.NpcIdentifiers;
  if (!player || option !== TRAILS || (npcId !== OBSERVATORY_PROFESSOR && npcId !== OBSERVATORY_PROFESSOR_2)) return;
  const variant = player.getAttribute(CHART_ATTRIBUTE) === true ? PROFESSOR_AGAIN : PROFESSOR_FIRST;
  const request = { player, npc, npcId, variant: { page: PROFESSOR, variant }, exact: true, select: trailSteps, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) event.end = true;
}

/** Port Khazard's Murphy, once the professor has sent the player to him; aboard the trawler he keeps his own lines. */
function selectVariant({ player, npcId }) {
  if (!player || npcId !== api.core.NpcIdentifiers.MURPHY) return null;
  if (player.getAttribute(CHART_ATTRIBUTE) !== true || owns(player, ids().SEXTANT)) return null;
  return { page: MURPHY, variant: player.getAttribute(SEXTANT_ATTRIBUTE) === true ? MURPHY_AGAIN : MURPHY_FIRST_SEXTANT };
}

function onAction(event) {
  const { player, stepId } = event;
  const gift = Object.hasOwn(GIVES, stepId ?? "") ? GIVES[stepId] : null;
  if (!player || !gift || event.kind !== "message" || event.playing?.page !== gift.page) return;
  if (!hasSpace(player)) {
    event.handled = event.end = true;
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  const itemId = ids()[gift.item];
  player.getInventory().adds(itemId, 1);
  player.setAttribute(gift.received, true);
  event.box = { items: [itemId] };
}

module.exports = {
  name: "NavigationTools",
  description: "The Observatory professor's chart and Murphy's sextant, handed over in their dialogue and replaced when lost.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(CHART_ATTRIBUTE, false);
    api.persistAttribute(SEXTANT_ATTRIBUTE, false);
    api.onNpcDialogueVariant(selectVariant);
    api.onCustomEvent("npc-dialogue:choice", onChoice);
    api.onNpcDialogueCondition(({ player, stepId }) => (player && Object.hasOwn(CONDITIONS, stepId ?? "") ? CONDITIONS[stepId](player) : null));
    api.onCustomEvent("npc-dialogue:action", onAction);
  },
};
