"use strict";

/**
 * Juna combines a Guthixian icon and a Staff of the Dead into a staff of balance, for nothing and for good (Wiki: Staff
 * of balance; Transcript:Juna). She does it from "Can you do something with this icon?" and when either item is used on
 * her. With several pairs she asks how many.
 *
 * Ours: the amount prompt's words, and a worn Staff of the Dead turning into the new staff where it is worn. Her page
 * lets a worn staff count, and says no more.
 */
const { loadTranscripts } = require("../../quests/QuestRuntime");
const { isJuna } = require("./Juna.TearsOfGuthix");

const PAGE = "Juna";
const USING = "using-items-on-juna-";
const USED = {
  both: `${USING}guthixian-icon-or-a-staff-of-the-dead-while-having-both`,
  staffOnly: `${USING}staff-of-the-dead-without-having-a-guthixian-icon`,
  iconOnly: `${USING}guthixian-icon-without-having-a-staff-of-the-dead`,
  iconOtherWorn: `${USING}guthixian-icon-while-having-any-other-bladed-staff-equipped`,
  iconOtherCarried: `${USING}guthixian-icon-while-having-any-other-bladed-staff-in-the-inventory`,
  balance: `${USING}staff-of-balance`,
  otherWithIcon: `${USING}staff-of-light-toxic-staff-uncharged-or-toxic-staff-of-the-dead-with-a-guthixian-icon-in-the-inventory`,
};
const ONE_MESSAGES = new Set(["XInw5V", "aM72oH"]);
const MANY_MESSAGES = new Set(["fk092Y", "hGGu8j"]);
/** "Juna examines your Guthixian icon.", with the icon in its box (Transcript:Juna). */
const EXAMINES = new Set(["IGBeWC", "3o1XqI", "o6ozV9", "SPDiUl"]);
/** The Wiki's notes about the amount prompt, no words of hers: a message, then the prompt. */
const PROMPT_NOTES = new Set(["toQoNi", "doOOQI"]);
const PROMPTS = new Set(["8i5UKd", "SFShll"]);

const ONE_MADE = "Juna combines your icon and staff to make a staff of balance.";
const BRING_ONE = "I would be happy to honour the dead by combining such an icon with a Staff of the Dead, if you bring one to me.";

let api = null;
/** player -> how many staffs they asked for. */
const amounts = new WeakMap();

const ids = () => api.core.ItemIdentifiers;
const worn = (player) => player.getEquipment().get(api.core.Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
const carried = (player, id) => player.getInventory().getAmount(id);
const otherBladed = () => [ids().STAFF_OF_LIGHT, ids().TOXIC_STAFF_UNCHARGED_, ids().TOXIC_STAFF_OF_THE_DEAD];
const otherWorn = (player) => [ids().STAFF_OF_BALANCE, ...otherBladed()].includes(worn(player));
const otherCarried = (player) => [ids().STAFF_OF_BALANCE, ...otherBladed()].some((id) => carried(player, id) > 0);
const staffs = (player) => carried(player, ids().STAFF_OF_THE_DEAD) + (worn(player) === ids().STAFF_OF_THE_DEAD ? 1 : 0);
const pairs = (player) => Math.min(carried(player, ids().GUTHIXIAN_ICON), staffs(player));

const one = (player) => pairs(player) === 1;
const many = (player) => pairs(player) > 1;
const wearsBalance = (player) => worn(player) === ids().STAFF_OF_BALANCE;
const wearsOther = (player) => otherBladed().includes(worn(player));
const choseAny = (player) => (amounts.get(player) ?? 0) > 0;
const CONDITIONS = {
  U8Pzvq: (player) => staffs(player) > 0,
  NKpdaS: (player) => staffs(player) === 0,
  iZ0SBE: otherWorn,
  "2Zaz3u": wearsBalance, ERZR97: wearsOther,
  "2bysEi": (player) => !otherWorn(player) && otherCarried(player),
  "mkXJ-n": one, teUNwO: many, "5hkK9_": one, "5UziJM": many,
  // One of several pairs: that branch only points back at the single pair's message, so the other one says it.
  Wvzo6L: () => false, NydUBg: () => false, K97feQ: choseAny, AnD2k0: choseAny,
  _rhkzf: wearsBalance, "A-16Hc": wearsOther,
};

function answer({ player, playing, stepId }) {
  return player && playing?.page === PAGE && Object.hasOwn(CONDITIONS, stepId ?? "") ? CONDITIONS[stepId](player) : null;
}

/**
 * With no bladed staff at all the player answers her request. The page has that as a branch beside the request's own
 * (l-n8xW), and only one of two such branches plays.
 */
function onLine(event) {
  const { player, playing } = event;
  if (!player || playing?.page !== PAGE || event.text !== BRING_ONE || /^using/.test(playing.variant ?? "")) return;
  if (!otherWorn(player) && !otherCarried(player)) event.steps = [{ player: "A Staff of the Dead, you say? Okay, thanks." }, { type: "end" }];
}

/** Makes this many; each takes one icon and one staff, a carried one before the worn one. */
function combine(player, count) {
  const inventory = player.getInventory(), { STAFF_OF_THE_DEAD, STAFF_OF_BALANCE, GUTHIXIAN_ICON } = ids();
  const fromBag = Math.min(count, carried(player, STAFF_OF_THE_DEAD));
  inventory.deleteNumber(GUTHIXIAN_ICON, count);
  if (fromBag > 0) {
    inventory.deleteNumber(STAFF_OF_THE_DEAD, fromBag);
    inventory.adds(STAFF_OF_BALANCE, fromBag);
  }
  if (fromBag === count) return;
  player.getEquipment().get(api.core.Equipment.WEAPON_SLOT).setId(STAFF_OF_BALANCE);
  player.getEquipment().refreshItems();
  api.core.BonusManager.update(player);
  player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
  // As equipping it would: an Arceuus autocast the new staff can't have goes too.
  api.core.EquipPacketListener.resetWeapon(player, false);
}

function askAmount(event) {
  const { player } = event, most = pairs(player);
  event.handled = true;
  amounts.delete(player);
  event.wait = (resume) => {
    player.setEnteredAmountAction({
      acceptsZero: true,
      execute: (value) => {
        amounts.set(player, Math.max(0, Math.min(most, Math.floor(Number(value) || 0))));
        resume();
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(`How many staves of balance would you like to make? (0 - ${most})`);
  };
}

function onAction(event) {
  const { player, playing, step } = event;
  if (!player || playing?.page !== PAGE || !step || event.handled) return;
  if (PROMPT_NOTES.has(step.id)) { event.handled = true; return; }
  if (PROMPTS.has(step.id)) { askAmount(event); return; }
  if (EXAMINES.has(step.id)) { event.box = { items: [ids().GUTHIXIAN_ICON] }; return; }
  const isMany = MANY_MESSAGES.has(step.id);
  // Message steps are emitted twice (as an action, then as kind "message"); act once.
  if (event.kind !== "message" || !(isMany || ONE_MESSAGES.has(step.id))) return;
  const count = isMany ? amounts.get(player) ?? 0 : 1;
  amounts.delete(player);
  // The items may have gone while the chatbox was open.
  if (count < 1 || pairs(player) < count) { event.handled = event.end = true; return; }
  combine(player, count);
  event.box = { items: [ids().STAFF_OF_BALANCE] };
  if (isMany) event.text = count === 1 ? ONE_MADE : `Juna combines your icons and staffs to make ${count} Staffs of Balance.`;
}

function usedVariant(player, itemId) {
  const { GUTHIXIAN_ICON, STAFF_OF_THE_DEAD, STAFF_OF_BALANCE } = ids();
  const hasIcon = carried(player, GUTHIXIAN_ICON) > 0;
  if (itemId === STAFF_OF_BALANCE) return USED.balance;
  if (itemId === STAFF_OF_THE_DEAD) return hasIcon ? USED.both : USED.staffOnly;
  if (otherBladed().includes(itemId)) return hasIcon ? USED.otherWithIcon : null;
  if (itemId !== GUTHIXIAN_ICON) return null;
  if (staffs(player) > 0) return USED.both;
  if (otherWorn(player)) return USED.iconOtherWorn;
  return otherCarried(player) ? USED.iconOtherCarried : USED.iconOnly;
}

/** Juna is scenery, so an item is used on an object. */
function useOnJuna(event) {
  const { player, itemId } = event;
  if (!player || event.handled || !isJuna(event)) return;
  const variant = usedVariant(player, itemId);
  if (!variant || !loadTranscripts(api)?.[PAGE]?.variants?.[variant]) return;
  const request = { player, npcId: api.core.NpcIdentifiers.JUNA, variant: { page: PAGE, variant }, exact: true };
  api.emitCustomEvent("npc-dialogue:start", request);
  event.handled = request.handled === true;
}

module.exports = function registerStaffOfBalance(pluginApi) {
  api = pluginApi;
  api.onNpcDialogueCondition(answer);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onItemOnObject(useOnJuna);
};
