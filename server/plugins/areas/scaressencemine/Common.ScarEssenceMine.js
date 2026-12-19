"use strict";

/** What the Scar essence mine's units share: the plugin api, the data, the saved state and the chat boxes. */
const data = require("../data/scar-essence-mine.json");

/** 0: never met Hagus; 1: spoken to; 2: he has explained the coffer, so the mine may be used. */
const PERMISSION_ATTRIBUTE = "scar-essence-mine:permission";
const ESSENCE_ATTRIBUTE = "scar-essence-mine:tainted-essence";
const COFFER_ATTRIBUTE = "scar-essence-mine:coffer";
const WRATH_RUNES_ATTRIBUTE = "scar-essence-mine:wrath-runes-given";
const MET = 1, PERMITTED = 2;
// Cache: the essence held (20 bits) and the coffer. No interface or script reads either; they are kept in step for the client.
const ESSENCE_VARBIT = "scar_essencemine_chunks_deposited";
const COFFER_VARP = 4002;
const COFFER_FEATURE = "scar-essence-mine-coffer";
const INTERACTING = "interacting-with-the-mine-before-finishing-the-tutorial-before-";
const NO_ROOM = "You don't have enough inventory space.";

const Common = { data, MET, PERMITTED, COFFER_ATTRIBUTE, ESSENCE_ATTRIBUTE, WRATH_RUNES_ATTRIBUTE, NO_ROOM, api: null, core: null };

const read = (player, key) => Math.max(0, Math.floor(Number(player.getAttribute(key)) || 0));
Common.permission = (player) => read(player, PERMISSION_ATTRIBUTE);
Common.essence = (player) => read(player, ESSENCE_ATTRIBUTE);
Common.coffer = (player) => read(player, COFFER_ATTRIBUTE);
Common.wrathRunes = (player) => read(player, WRATH_RUNES_ATTRIBUTE);
Common.held = (player, itemId) => player.getInventory().getAmount(itemId);
Common.coins = (player) => Common.held(player, Common.core.ItemIdentifiers.COINS);
Common.number = (value) => Number(value).toLocaleString("en-US");
Common.refund = (extract, amount = 1) => Math.floor((extract.cost * data.refundPercent) / 100) * amount;

/** Permission only ever goes up. */
Common.permit = (player, stage) => {
  if (Common.permission(player) < stage) player.setAttribute(PERMISSION_ATTRIBUTE, stage);
};

Common.sync = (player) => {
  const sender = player.getPacketSender();
  const varbit = Common.core.CacheDefinitions.getVarbitId(ESSENCE_VARBIT);
  if (varbit != null) sender.sendVarbit(varbit, Common.essence(player));
  sender.sendConfig(COFFER_VARP, Common.coffer(player));
};

Common.setEssence = (player, amount) => {
  player.setAttribute(ESSENCE_ATTRIBUTE, amount);
  Common.sync(player);
};

Common.setCoffer = (player, amount) => {
  player.setAttribute(COFFER_ATTRIBUTE, amount);
  Common.sync(player);
};

Common.give = (player, itemId, amount) => player.getInventory().addItem(new Common.core.Item(itemId, amount));
Common.roomFor = (player, itemId, amount) => player.getInventory().getAddableAmount(new Common.core.Item(itemId, amount));

Common.statement = (player, text) => {
  const { DialogueChainBuilder, StatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
};

Common.itemBox = (player, itemId, text) => {
  const { DialogueChainBuilder, ItemStatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
};

Common.hagusSays = (player, text) => {
  const { DialogueChainBuilder, NpcDialogue, NpcIdentifiers } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, NpcIdentifiers.HAGUS, text)));
};

Common.askAmount = (player, title, then) => {
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredAmountAction({ execute: (amount) => then(player, Math.floor(Number(amount)) || 0) });
  player.getPacketSender().sendEnterAmountPrompt(title);
};

Common.playHagus = (player, variant, npc = null) => {
  Common.api.emitCustomEvent("npc-dialogue:start", {
    player, npc, npcId: Common.core.NpcIdentifiers.HAGUS, variant, exact: true, handled: false,
  });
};

/** Whether Hagus lets the player use the mine; if not, his line for how far their talk got. */
Common.allowed = (player) => {
  const stage = Common.permission(player);
  if (stage >= PERMITTED) return true;
  Common.playHagus(player, INTERACTING + (stage >= MET ? "progressing-through-all-his-standard-dialogue" : "talking-to-him-at-all"));
  return false;
};

/** False while a locked Bank PIN is asked for; the right one runs `resume`. */
Common.cofferUnlocked = (player, resume) => {
  const pin = { player, feature: COFFER_FEATURE, resume };
  Common.api.emitCustomEvent("bank-pin:guard", pin);
  return !pin.locked;
};

Common.attach = (api) => {
  Common.api = api;
  Common.core = api.core;
  Common.extracts = data.extracts.map((extract) => ({ ...extract, itemId: api.core.ItemIdentifiers[extract.item] }));
  for (const key of [PERMISSION_ATTRIBUTE, ESSENCE_ATTRIBUTE, COFFER_ATTRIBUTE, WRATH_RUNES_ATTRIBUTE]) api.persistAttribute(key, 0);
};

module.exports = Common;
