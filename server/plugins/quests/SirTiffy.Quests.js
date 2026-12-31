/**
 * Sir Tiffy's common post-quest conversation. Quest selectors register first:
 * training, Wanted!, Slug Menace and Devious Minds retain their own stage windows.
 * Words and shop actions come from the existing Wiki transcript, not a second shop.
 */
const { startTranscript } = require("./QuestRuntime");

const PAGE = "Sir Tiffy Cashien";
const RECRUITMENT_DRIVE = "recruitment_drive";
const WANTED = "wanted";
const SLUG_MENACE = "the_slug_menace";
let pluginApi;

function complete(player, key) {
  const request = { player, key, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function commonVariant(player) {
  if (complete(player, SLUG_MENACE)) return "after-slug-menace";
  return complete(player, WANTED) ? "after-wanted" : "after-recruitment-drive";
}

function selectVariant({ player, npcId }) {
  if (!player || npcId !== pluginApi.core.NpcIdentifiers.SIR_TIFFY_CASHIEN) return null;
  if (!complete(player, RECRUITMENT_DRIVE)) return null;
  return { page: PAGE, variant: commonVariant(player) };
}

/** Quest-page common options reuse Sir Tiffy's canonical menu and purchase branch. */
function chooseCommonTopic(event) {
  const { player, npcId, option, pages } = event;
  if (!player || npcId !== pluginApi.core.NpcIdentifiers.SIR_TIFFY_CASHIEN) return;
  if (!pages?.some(({ page }) => ["Wanted!", "The Slug Menace", "Devious Minds"].includes(page))) return;
  if (!complete(player, RECRUITMENT_DRIVE)) return;
  const variant = commonVariant(player);
  if (option === "Something else.") {
    // From Devious Minds' menu his common menu opens at once: he has greeted them already (RSProx local 1003239).
    const fromMenu = (steps) => steps.slice(steps.findIndex((step) => step.type === "choice"));
    const greeted = pages.some(({ page }) => page === "Devious Minds");
    event.end = startTranscript(pluginApi, player, npcId, PAGE, variant, greeted ? fromMenu : undefined, event.npc);
    return;
  }
  if (option !== "Ask about buying armour" && option !== "Ask about buying armour." && option !== "Can I buy some armour?") return;
  event.end = startTranscript(pluginApi, player, npcId, PAGE, variant, (steps) =>
    steps.find((step) => step.type === "choice")?.options
      ?.find((entry) => entry.text === "Can I buy some armour?")?.steps ?? [], event.npc);
}

const SEALED_NOTES = 11842;
const OPENED_NOTES = 11843;

/** Knight's notes used on him: the talk differs by whether the seal was broken first. */
function useNotes(event) {
  const { player, itemId, slot } = event;
  const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
  if (!player || event.handled || npcId !== pluginApi.core.NpcIdentifiers.SIR_TIFFY_CASHIEN) return;
  if (itemId !== SEALED_NOTES && itemId !== OPENED_NOTES) return;
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (item?.getId() !== itemId) return;
  const variant = itemId === OPENED_NOTES
    ? "using-knight-s-notes-on-him-if-the-notes-were-opened"
    : "using-knight-s-notes-on-him-if-the-notes-were-not-opened";
  if (startTranscript(pluginApi, player, npcId, PAGE, variant, null, event.target ?? event.npc ?? null) === false) return;
  event.handled = true;
  inventory.deleteAtSlot(slot, 1);
}

module.exports = function attachSirTiffy(api) {
  // This module is attached after the quest selectors, only on a members world.
  pluginApi = api;
  api.onNpcDialogueVariant(selectVariant);
  api.onItemOnNpc(useNotes);
  api.onCustomEvent("npc-dialogue:choice", chooseCommonTopic);
};
