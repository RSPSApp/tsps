/**
 * The Elite Void Knight (NPC 5513, the Void Knights' Outpost) upgrades a Void knight top or robe to the
 * elite one for 200 Commendation points (https://oldschool.runescape.wiki/w/Elite_Void_Knight_equipment),
 * once the Hard Western Provinces diary is done. Her talk-to conversation and the lines for each kind
 * of item used on her are the transcript in npc-dialogues.json; this plugin answers its conditions and
 * performs the upgrade at its "The Elite Void Knight upgrades your armour." step.
 *
 * Captured (rsprox 4016, rev 237.1): the menu and lines, an elite top used on her ("I'm afraid that
 * cannot be upgraded."), another item ("No thank you."). NOT captured: a successful upgrade, the diary
 * refusal, and too few points. So the confirmation, the points sum, the diary check and the success line
 * are the transcript's and the Wiki's; the result keeps the used item's slot (the item is changed in
 * place); and the shortfall message reuses the Void Knights' reward interface's own wording. The void
 * orb for Guthixian paint swap is the transcript's own step: the orb becomes one bucket, and later
 * talks can ask for more. The first matching diary condition wins, so the plain "after the diary"
 * branch is only while the orb has not been exchanged.
 *
 * The item upgraded is the one that was used: it is refused when it is a preset, untradeable or
 * unbankable copy, checked again when the player confirms (it must still be that item in that slot, and
 * the points still there), and nothing is taken until then. Nothing is refunded: there is no way back.
 * A successful upgrade is recorded in the collection log (collection-log:obtain); only a successful one.
 */
const PestRewards = require("../minigames/pestcontrol/Rewards.PestControl");

const COST = 200;
const DIARY = "western";
const TIER = "hard";
const CONDITION_BEFORE = "Before finishing the Hard Western Provinces Diary:";
const CONDITION_AFTER = "After finishing the Hard Western Provinces Diary:";
const CONDITION_AFTER_PAINT = "After finishing the Hard Western Provinces Diary and exchanging void orb for guthixian paint:";
const PAINT_ATTRIBUTE = "elite-void:guthixian-paint";
const ITEM_VARIANT = "using-items-on-the-elite-void-knight-using-";
const ORB_VARIANT = `${ITEM_VARIANT}void-orb`;
const ORB_SWAP_STEP = "7bSFhn";
const PAINT_QUANTITY_STEP = "9DuzIZ";
const DIARY_REFUSAL_STEP = "DmH4rh";
const TALK_VARIANT = "standard-dialogue";
const VARIANT_ORNAMENTED = `${ITEM_VARIANT}ornamented-void-items-elite-void-top-or-elite-void-bottom`;
const VARIANT_OTHER = `${ITEM_VARIANT}any-other-item`;
const PRESET_TEXT = "Preset items cannot be used for this.";
const SHORT_TEXT = `You need ${COST} points to claim that reward.`;
const NUMBER_PLACEHOLDER = "[number]";

let api = null;
let core = null;
/** Upgrade by plain item id: { elite, variant, stepId }. Built by register. */
let upgrades = new Map();
let byStepId = new Map();
let notUpgradable = new Set();
const pending = new WeakMap();

function diaryDone(player) {
  const request = { player, diary: DIARY, tier: TIER, complete: null };
  api.emitCustomEvent("diary:is-complete", request);
  if (request.complete === true) return true;
  // A game mode may drop the requirement (permanent Deadman).
  const rule = { player, waived: false };
  api.emitCustomEvent("elite-void:diary-waived", rule);
  return rule.waived === true;
}

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never convert. */
function restricted(item) {
  const Item = core.Item;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

/** The transcript's "If/Before/After ..." conditions for her talk-to conversation. */
function condition({ player, npcId, text }) {
  if (npcId !== core.NpcIdentifiers.ELITE_VOID_KNIGHT) return null;
  if (text === CONDITION_BEFORE) return !diaryDone(player);
  if (text === CONDITION_AFTER) return diaryDone(player) && !paintExchanged(player);
  if (text === CONDITION_AFTER_PAINT) return diaryDone(player) && paintExchanged(player);
  return null;
}

function paintExchanged(player) {
  return player.getAttribute(PAINT_ATTRIBUTE) === true;
}

function play(player, event, variant) {
  const request = { player, npc: event.target, npcId: event.npcId, variant, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

function slotOf(player, item, slot) {
  const items = player.getInventory().getItems();
  return Number.isInteger(slot) && items[slot] === item ? slot : items.indexOf(item);
}

/** An item used on the knight. */
function useOnKnight(event) {
  const { player, item, itemId } = event;
  if (event.npcId !== core.NpcIdentifiers.ELITE_VOID_KNIGHT) return;
  if (itemId === core.ItemIdentifiers.VOID_ORB) {
    event.handled = play(player, event, ORB_VARIANT);
    return;
  }
  const upgrade = upgrades.get(itemId);
  if (!upgrade) {
    event.handled = play(player, event, notUpgradable.has(itemId) ? VARIANT_ORNAMENTED : VARIANT_OTHER);
    return;
  }
  event.handled = true;
  if (!diaryDone(player)) {
    play(player, event, TALK_VARIANT);
    return;
  }
  if (restricted(item)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (PestRewards.getPoints(player) < COST) {
    player.sendMessage(SHORT_TEXT);
    return;
  }
  pending.set(player, { item, slot: slotOf(player, item, event.slot), itemId, upgrade });
  play(player, event, upgrade.variant);
}

/** The transcript's "The Elite Void Knight upgrades your armour..." step is where the upgrade happens. */
function upgradeOnConfirm(action) {
  const { player } = action;
  const upgrade = byStepId.get(action.stepId);
  if (action.kind !== "message" || action.npcId !== core.NpcIdentifiers.ELITE_VOID_KNIGHT || !upgrade) return;
  const request = pending.get(player);
  pending.delete(player);
  const inventory = player.getInventory();
  const stillThere = request?.upgrade === upgrade && request.slot >= 0
    && inventory.getItems()[request.slot] === request.item && request.item.getId() === request.itemId;
  if (!stillThere || !diaryDone(player) || restricted(request.item)) {
    action.end = true;
    return;
  }
  if (PestRewards.getPoints(player) < COST) {
    player.sendMessage(SHORT_TEXT);
    action.end = true;
    return;
  }
  PestRewards.setPoints(player, PestRewards.getPoints(player) - COST);
  request.item.setId(upgrade.elite);
  inventory.refreshItems();
  // The elite top and robe are in the Wiki's Pest Control collection log, and this is now the way to get them.
  api.emitCustomEvent("collection-log:obtain", { player, itemId: upgrade.elite, amount: 1 });
  // The transcript step is sent as it is unless taken over here: it names the points that are left.
  action.handled = true;
  player.sendMessage(String(action.text).replace(NUMBER_PLACEHOLDER, String(PestRewards.getPoints(player))));
}

function givePaint(player, amount) {
  const count = Math.floor(Number(amount) || 0);
  if (count <= 0) return 0;
  const inventory = player.getInventory();
  const paint = core.ItemIdentifiers.GUTHIXIAN_PAINT;
  const room = inventory.getAddableAmount(new core.Item(paint, count));
  if (room <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return 0;
  }
  inventory.adds(paint, Math.min(count, room));
  return Math.min(count, room);
}

/** The transcript's orb swap, and "Do you have any more paint?" */
function paintOnTalk(action) {
  if (action.npcId !== core.NpcIdentifiers.ELITE_VOID_KNIGHT) return;
  const { player } = action;
  if (action.kind === "message" && action.stepId === ORB_SWAP_STEP) {
    const inventory = player.getInventory();
    const orb = core.ItemIdentifiers.VOID_ORB;
    if (!inventory.contains(orb)) {
      action.end = true;
      return;
    }
    inventory.deleteNumber(orb, 1);
    if (givePaint(player, 1) <= 0) {
      inventory.adds(orb, 1);
      action.end = true;
      return;
    }
    player.setAttribute(PAINT_ATTRIBUTE, true);
    action.handled = true;
    player.sendMessage(String(action.text));
    return;
  }
  if (action.kind === "message" && action.stepId === DIARY_REFUSAL_STEP && !diaryDone(player) && paintExchanged(player)) {
    // Wiki, 11 March 2026: more paint does not need the diary. The transcript has no page for
    // that case, so the paint option from the diary branch is offered after the refusal.
    action.steps = [
      { type: "message", text: action.text, id: "elite-void:diary-note" },
      {
        type: "choice",
        options: [{
          text: "Do you have any more paint?",
          steps: [
            { player: "Do you have any more paint?" },
            { npc: "Certainly. How much do you want?" },
            { type: "action", action: "open_interface", text: "Opens quantity selection screen.", id: PAINT_QUANTITY_STEP },
            { type: "message", text: "The Elite Void Knight hands you over some paint.", id: "fNLILH" },
          ],
        }],
      },
    ];
    return;
  }
  if (action.action === "open_interface" && action.stepId === PAINT_QUANTITY_STEP && paintExchanged(player)) {
    // The transcript continues into its close, and that close drops an amount prompt opened
    // here. Hold the close until the paint has been given.
    action.wait = (resume) => {
      player.setEnteredAmountAction({
        execute(amount) {
          if (givePaint(player, amount) > 0) resume();
          else player.getPacketSender().sendInterfaceRemoval();
        },
      });
      player.getPacketSender().sendEnterAmountPrompt("How much do you want?");
    };
  }
}

function logout({ player }) {
  pending.delete(player);
}

function definePieces() {
  const I = core.ItemIdentifiers;
  upgrades = new Map([
    [I.VOID_KNIGHT_TOP, { elite: I.ELITE_VOID_TOP, variant: `${ITEM_VARIANT}the-void-knight-top`, stepId: "UjckMU" }],
    [I.VOID_KNIGHT_ROBE, { elite: I.ELITE_VOID_ROBE, variant: `${ITEM_VARIANT}the-void-knight-robe`, stepId: "VI-1el" }],
  ]);
  byStepId = new Map([...upgrades.values()].map((upgrade) => [upgrade.stepId, upgrade]));
  // Elite pieces (every variant) and the ornamented plain ones cannot be upgraded.
  notUpgradable = new Set([
    "ELITE_VOID_TOP", "ELITE_VOID_TOP_L_", "ELITE_VOID_TOP_OR_", "ELITE_VOID_TOP_L_OR_",
    "ELITE_VOID_ROBE", "ELITE_VOID_ROBE_L_", "ELITE_VOID_ROBE_OR_", "ELITE_VOID_ROBE_L_OR_",
    "VOID_KNIGHT_TOP_OR_", "VOID_KNIGHT_TOP_L_OR_", "VOID_KNIGHT_ROBE_OR_", "VOID_KNIGHT_ROBE_L_OR_",
  ].map((name) => I[name]).filter(Number.isInteger));
}

module.exports = {
  name: "EliteVoidKnight",
  description: "Lets the Elite Void Knight upgrade a Void knight top or robe to the elite version for 200 Commendation points, after the Hard Western diary.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    definePieces();
    api.persistAttribute(PAINT_ATTRIBUTE, false);
    api.onNpcDialogueCondition(condition);
    api.onItemOnNpc(useOnKnight, { noted: false });
    api.onCustomEvent("npc-dialogue:action", upgradeOnConfirm);
    api.onCustomEvent("npc-dialogue:action", paintOnTalk);
    api.onPlayerLogout(logout);
  },
};
