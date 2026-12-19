/**
 * Zahur's "Make unfinished potion(s)" in Nardah (https://oldschool.runescape.wiki/w/Zahur):
 * after the hard Desert Diary, or while wearing a Herblore cape (or max cape), she makes every
 * clean herb and vial of water or blood the player carries - noted or not - into unfinished potions for
 * 200 coins each, as many as they can pay for. Noted pairs come back noted. The option is only
 * on her right-click menu; its messages have no capture.
 *
 * "Clean" (rsprox captures, recordings 333, 1834, 3159; Wiki): "Clean all your herbs at 200 coins
 * each?", then every grimy herb she can be paid for, with no XP; noted ones only after the hard
 * Desert Diary. Her chatheads are the recorded ones: chathap1 for "There, all done." (230/00333.txt:36800), chatsad1
 * for "I didn't find anything..." (230/00333.txt:28944), chatneu1 for "I'll want 200 coins..." (232/03159.txt:6112).
 */
const COST = 200;
/** Ours: no capture shows her with a full inventory. */
const NO_SPACE = "You don't have enough inventory space.";

let api;
let core;

function hardDiary(player) {
  const diary = { player, diary: "desert", tier: "hard", complete: false };
  api.emitCustomEvent("diary:is-complete", diary);
  return diary.complete === true;
}

function unlocked(player) {
  const cape = { player, skill: "HERBLORE", result: false };
  api.emitCustomEvent("skillcape:has-perk", cape);
  return cape.result === true || hardDiary(player);
}

function cleanFor(grimyId) {
  const request = { grimyId, clean: null };
  api.emitCustomEvent("herblore:clean", request);
  return request.clean;
}

/** One line from Zahur; `chathead` is the recorded chathead seq's gameval name (calm when not given). */
function say(player, npcId, text, chathead) {
  const { DialogueChainBuilder, NpcDialogue, CacheDefinitions } = core;
  const expression = chathead ? CacheDefinitions.getSeqId(chathead) ?? undefined : undefined;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text, undefined, expression)));
}

/**
 * How many of `count` outputs fit once the payment has gone, worked out on a copy of the inventory: a
 * stack used up in full frees its slot, and a stack near the cap holds only what it has room for.
 */
function fitting(player, payment, output, count) {
  const { Inventory, Item } = core;
  const plan = new Inventory(player).setItems(player.getInventory().getCopiedItems());
  for (const [id, amount] of payment) plan.deleted(id, amount, false);
  return plan.getAddableAmount(new Item(output, count));
}

/** Preset, untradeable and unbankable copies keep their restrictions: she never turns one into a plain herb. */
function restricted(item) {
  const { Item } = core;
  return item?.isPresetItem?.() === true
    || item?.getMetaValue?.(Item.PRESET_META) === true
    || item?.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item?.getMetaValue?.(Item.UNBANKABLE_META) === true;
}

/** How many of `id` the inventory holds as unrestricted copies. */
function plainAmount(inventory, id) {
  return inventory.getItems().reduce((sum, item) => (item && item.getId() === id && !restricted(item) ? sum + item.getAmount() : sum), 0);
}

/** Takes `count` unrestricted copies of `id`, by slot, so a restricted copy of the same id stays put. */
function takePlain(inventory, id, count) {
  let left = count;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || !item || item.getId() !== id || restricted(item)) return;
    const take = Math.min(item.getAmount(), left);
    inventory.deleteAtSlot(slot, take, false);
    left -= take;
  });
}

/** Cleans every grimy herb she is paid for, unnoted first, then noted after the hard Desert Diary. */
function cleanAll(player, npcId) {
  const inventory = player.getInventory();
  const { ItemIdentifiers } = core;
  const notes = hardDiary(player);
  let affordable = Math.floor(inventory.getAmount(ItemIdentifiers.COINS) / COST);
  let cleaned = 0;
  let refused = false;
  for (const item of [...inventory.getItems()]) {
    const id = item?.getId?.() ?? -1;
    if (id <= 0 || affordable <= 0) continue;
    const definition = core.ItemDefinition.forId(id);
    if (definition.isNoted() && !notes) continue;
    const clean = cleanFor(definition.isNoted() ? definition.unNote() : id);
    const wanted = Math.min(plainAmount(inventory, id), affordable);
    if (!clean || wanted <= 0) continue;
    const output = definition.isNoted() ? notedOf(clean) : clean;
    const count = fitting(player, [[id, wanted], [ItemIdentifiers.COINS, wanted * COST]], output, wanted);
    if (count < wanted) refused = true;
    if (count <= 0) continue;
    takePlain(inventory, id, count);
    inventory.deleteNumber(ItemIdentifiers.COINS, count * COST);
    inventory.adds(output, count);
    affordable -= count;
    cleaned += count;
  }
  if (refused) player.sendMessage(NO_SPACE);
  if (cleaned > 0) say(player, npcId, "There, all done.", "chathap1");
  else if (!refused) say(player, npcId, "I didn't find anything that I could clean.", "chatsad1");
  // The easy Desert Diary's "Have the Nardah Herbalist clean a Herb for you" (talking to her).
  if (cleaned > 0) api.emitCustomEvent("diary:task", { player, diary: "desert", task: "have-the-nardah-herbalist-clean-a-herb-for-you" });
}

/** Talk-to offers herb cleaning as a choice as well as the right-click Clean option. */
function onDialogueChoice(event) {
  const { player, npcId, option } = event;
  if (npcId !== core.NpcIdentifiers.ZAHUR || option !== "Please clean all my herbs.") return;
  event.end = true;
  if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < COST) {
    say(player, npcId, `I'll want ${COST} coins to clean each herb.`, "chatneu1");
    return;
  }
  cleanAll(player, npcId);
}
function cleanHerbs(event) {
  const { player, npcId } = event;
  if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < COST) {
    say(player, npcId, `I'll want ${COST} coins to clean each herb.`, "chatneu1");
    return true;
  }
  api.sendMultiChatboxPrompt(player, `Clean all your herbs at ${COST} coins each?`,
    "Yes", () => cleanAll(player, npcId), "No", () => {});
  return true;
}

/** Wiki: "vials of water or vials of blood" (blood since 5 July 2018); water first when a herb takes both. */
function bases() {
  return [core.ItemIdentifiers.VIAL_OF_WATER, core.CacheDefinitions.getObjId("vial_blood")];
}

function unfinishedFor(player, herbId, baseId) {
  const request = { herbId, baseId, player, potion: null };
  api.emitCustomEvent("herblore:unfinished", request);
  return request.potion;
}

function notedOf(id) {
  return core.ItemDefinition.forId(id)?.getNoteId?.() ?? -1;
}

/** Each kind of carried clean herb with its unfinished potion per base (`potions`: base id -> potion), and counts. */
function herbsCarried(player) {
  const inventory = player.getInventory();
  const herbs = new Map();
  for (const item of inventory.getItems()) {
    const id = item?.getId?.() ?? -1;
    if (id <= 0) continue;
    const definition = core.ItemDefinition.forId(id);
    const herbId = definition.isNoted() ? definition.unNote() : id;
    if (herbs.has(herbId)) continue;
    const potions = new Map();
    for (const baseId of bases()) {
      const potion = unfinishedFor(player, herbId, baseId);
      if (potion) potions.set(baseId, potion);
    }
    const unnoted = plainAmount(inventory, herbId);
    const noted = plainAmount(inventory, notedOf(herbId));
    if (potions.size && unnoted + noted > 0) herbs.set(herbId, { potions, unnoted, noted });
  }
  return herbs;
}

function makeUnfinished(event) {
  const { player, npcId } = event;
  if (!unlocked(player)) {
    player.sendMessage("Zahur will only do that for those who have completed the hard Desert Diary.");
    return true;
  }
  const inventory = player.getInventory();
  const { ItemIdentifiers } = core;
  const vials = new Map(bases().map((id) => [id, { unnoted: plainAmount(inventory, id), noted: plainAmount(inventory, notedOf(id)) }]));
  let affordable = Math.floor(inventory.getAmount(ItemIdentifiers.COINS) / COST);
  // rsprox_transcripts/232/03159.txt: Zahur's own refusals, as dialogue, for what is missing (no herbs, no vials, no
  // coins; 16028, 12090, 15340, with the chatsad1, chatsad2 and chatsad2 chatheads), and nothing said when she makes
  // them (15767: only the inventory and the coins change).
  const carried = herbsCarried(player);
  if (carried.size === 0) { say(player, npcId, "You don't have anything for me to combine.", "chatsad1"); return true; }
  // Only a base some carried herb combines with counts (guam with vials of blood alone has none).
  const usable = [...carried.values()].some((herb) => [...herb.potions.keys()].some((base) => vials.get(base).unnoted + vials.get(base).noted > 0));
  if (!usable) { say(player, npcId, "You need to bring along a base for me to make unfinished potions with.", "chatsad2"); return true; }
  if (affordable <= 0) { say(player, npcId, `I don't offer this service for free or at a discount. You'll need at least ${COST} coins.`, "chatsad2"); return true; }
  let made = 0;
  let refused = false;
  for (const [herbId, herb] of carried) {
    for (const [vial, potion] of herb.potions) {
      const held = vials.get(vial);
      for (const kind of ["unnoted", "noted"]) {
        const wanted = Math.min(herb[kind], held[kind], affordable);
        if (wanted <= 0) continue;
        const noted = kind === "noted";
        const herbItem = noted ? notedOf(herbId) : herbId;
        const vialItem = noted ? notedOf(vial) : vial;
        const output = noted ? notedOf(potion) : potion;
        const count = fitting(player, [[herbItem, wanted], [vialItem, wanted], [ItemIdentifiers.COINS, wanted * COST]], output, wanted);
        if (count < wanted) refused = true;
        if (count <= 0) continue;
        takePlain(inventory, herbItem, count);
        takePlain(inventory, vialItem, count);
        inventory.deleteNumber(ItemIdentifiers.COINS, count * COST);
        inventory.adds(output, count);
        held[kind] -= count;
        herb[kind] -= count;
        affordable -= count;
        made += count;
      }
    }
  }
  if (refused) player.sendMessage(NO_SPACE);
  // Leagues' "Have Zahur make 1,000 Unfinished Potions" adds up what he made (ours: no recording has the task).
  if (made > 0) api.emitCustomEvent("zahur:unfinished-made", { player, amount: made });
  return true;
}

module.exports = {
  name: "Zahur",
  description: "Zahur in Nardah makes unfinished potions from clean herbs and vials of water or blood for 200 coins each, after the hard Desert Diary or with a Herblore cape.",
  members: true,
  _test: { makeUnfinished, unlocked, herbsCarried, cleanHerbs, cleanAll },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onNpcInteraction("Zahur", { "Make unfinished potion(s)": makeUnfinished, Clean: cleanHerbs });
    api.onCustomEvent("npc-dialogue:choice", onDialogueChoice);
  },
};
