/**
 * Transmute (https://oldschool.runescape.wiki/w/Transmute_(Demonic_Pacts_League)), Demonic Pacts'
 * tier 4 relic. The client itself puts Alchemic Divergence and Alchemic Convergence (spellbook
 * 218:199 and 218:200) in the alchemy spells' places for the relic's owner (script3159, the
 * cache's spell overrides) and draws them as the alchemy spells while the alchemy toggle is off;
 * this unit answers their casts (`onSpellOnItem`, by the spell objs' names):
 *
 * - Toggle off: the alchemy spell it stands in for, as core casts it (237/01102: High Level
 *   Alchemy's own animation from 218:199).
 * - Toggle on: up to 10 of an item one tier up or down its row of the cache's `transmutation`
 *   table (the Wiki's lists are that table), 10 Magic XP an item, no level, no runes (Wiki:
 *   Alchemic Divergence costs none, 6 May 2026), every 5 ticks (`skills:action-interval`, kind
 *   `transmute`: Flow State's 2), a click during a cast waiting for it. As recorded (237/01102, 01106, 238/04211): a stack, noted or stackable, gives 10 of the
 *   next tier in the same form (noted stays noted) and is cast on again every 5 ticks while its
 *   slot holds it, with the graphic alone; loose items convert up to 10 of those held, in place,
 *   the first 10 by slot, so they never need a free slot: 237/01106 (16 April 2026, tick 1690)
 *   holds 13 mithril ore with 6 free and a click on slot 5 turns slots 4-9 and 11-14 to coal at
 *   1694; 237/01102 turns 10 uncut rubies with none free in their own slots. Launch day refused
 *   more than 10 held without a free slot for each (237/01102, 15 April 2026: the red no-room line
 *   at 23 held with 0 free, 16 with 0, 15 with 1, 11 with 5); Jagex fixed that the next day
 *   (r/2007scape, 16 April 2026, "You do not have inventory space for anymore transmuted items of
 *   that type.", JagexHusky: "It'll be fixed shortly"; players then: "it has been fixed now"), and
 *   no later recording shows the line (37 recordings with casts, 16 April-2 June). With
 *   the bank toggle on a stack's products go to the bank.
 *   The lines: "Nothing interesting happens." for an item no row has, an item box for the lowest
 *   tier, the red no-room line, each word for word.
 * - The ledger (`TRANSMUTATION_LEDGER`), carried or worn in the shield slot, is an endless source
 *   of nature runes for every spell (`onSpellRuneBypass`; the client's magic_runecount counts it
 *   so).
 * - Low and High Level Alchemy cost nature runes only while the relic is active, waiving their 3
 *   or 5 fire runes (`onSpellRuneBypass`, the same hook). The relic's own description (rev 243,
 *   struct 6446 param 880): "Normal Alchemy spells will not automatically re-cast and will only
 *   cost 1 Nature rune."; the spellbook shows them so for the relic's owner. Rev 237's text
 *   (237/01102) said only "Alchemy spells will not automatically re-cast" and had the transmute
 *   spells cost a nature rune; the relic was changed after.
 * - An item used on the ledger opens the journal scroll with its row: the row's name, its tiers
 *   numbered, its own in red with " (Current)" (the Wiki's screenshot); an item no row has gets the
 *   item box "The book doesn't react to that item.".
 *
 * - Read: the item box "The book eminates energy, using items on it will show you more about your
 *   new found power." (Wiki, Transcript:Transmutation ledger, spelling as recorded there).
 *
 * Not here, and why: Divergence on the highest tier (nothing records the answer; the cast does
 * nothing), and which skilling actions pause the automatic casts (the Wiki's strategy notes only).
 */
const Common = require("./Common.LeagueRelics");
const Toggles = require("./Toggles.LeagueRelics");
const { restricted, plainAmount, takePlain, PRESET_TEXT } = require("../../items/PoweredStaff");

/** The journal scroll, as the diaries open it (Journal.AchievementDiaries.js). */
const JOURNAL_SCROLL = 741;
const SCROLL_TITLE = 2;
const SCROLL_FIRST_LINE = 4;
const MAIN_MODAL = (161 << 16) | 16;
const PAGEPOS_VARP = 334;
const BUSY_VARBIT = 12393;
const SCRIPT_JOURNAL_RESET = 6844;
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_JOURNAL_SHOW = 6845;
const MAGIC_TAB = 6;
/** 218:199 and 218:200's tenth cache op. */
const SPELL_BUTTONS = [(218 << 16) | 199, (218 << 16) | 200];
const SWAP_EFFECT_OP = 10;

let core;
let effect;
/** Unnoted item id -> { row: { name, items }, index }, from the cache's table. */
let tiers = null;
/** Per player: { readyAt (process cycle), task (the cast waiting, if any) }. */
const casts = new WeakMap();

function active(player) {
  return Common.effectActive(player, effect);
}

function unnoted(itemId) {
  const definition = core.ItemDefinition.forId(itemId);
  return definition?.isNoted?.() ? definition.getNoteId() : itemId;
}

/** The cast's pace: 5 ticks unless content lowers it ("skills:action-interval", Flow State's 2). */
function pace(player) {
  const request = { player, skill: core.Skill.MAGIC, kind: "transmute", ticks: effect.castTicks };
  Common.api.emitCustomEvent("skills:action-interval", request);
  return Math.max(1, request.ticks | 0);
}

function stacks(itemId) {
  return core.ItemDefinition.forId(itemId)?.isStackable?.() === true;
}

/** Every row of the cache's table: its tiers lowest first (each listed twice there) and its name. */
function table() {
  if (tiers) return tiers;
  const { CacheDefinitions } = core;
  const id = CacheDefinitions.getDbTableId(effect.table);
  const items = CacheDefinitions.getDbColumn(id, effect.tierColumn);
  const name = CacheDefinitions.getDbColumn(id, effect.nameColumn);
  tiers = new Map();
  for (const dbRow of CacheDefinitions.getDbTableRows(id)) {
    const row = { name: dbRow.string(name), items: dbRow.column(items).filter((value, index) => index % 2 === 0) };
    row.items.forEach((itemId, index) => tiers.set(itemId, { row, index }));
  }
  return tiers;
}

function lookup(itemId) {
  return table().get(unnoted(itemId)) ?? null;
}

function state(player) {
  if (!casts.has(player)) casts.set(player, { readyAt: 0, task: null });
  return casts.get(player);
}

function later(player, ticks, fn) {
  const own = state(player);
  own.task?.stop?.();
  own.task = new core.CountdownTask(player, Math.max(1, ticks), () => {
    own.task = null;
    if (player.isRegistered?.() !== false) fn();
  });
  core.TaskManager.submit(own.task);
}

function interfaceOpen(player) {
  const sender = player.getPacketSender?.();
  return player.getDialogueManager?.()?.isActive?.() === true || sender?.hasInterruptibleInterface?.() === true
    || sender?.hasInputPrompt?.() === true;
}

function lowestTier(player, itemId) {
  const { ItemStatementDialogue, DialogueChainBuilder } = core;
  const chain = new DialogueChainBuilder();
  chain.add(new ItemStatementDialogue(0, itemId, effect.messages.lowest));
  player.getDialogueManager().startDialogues(chain);
}

/** How many to take and where the products go, or null with the reason said. */
function plan(player, item, productId) {
  const inventory = player.getInventory();
  const itemId = item.getId();
  const stack = itemId !== unnoted(itemId) || stacks(itemId);
  // Loose copies: only the plain ones convert; a preset copy in another slot would come back plain.
  const held = stack ? item.getAmount() : plainAmount(inventory, itemId);
  const amount = Math.min(effect.perCast, held);
  if (stack && Toggles.on(player, effect.bankToggle) && Common.bankHasRoom(player, unnoted(productId))) {
    const bank = player.getBank(core.Bank.getTabForItem(player, unnoted(productId)));
    if (bank.getAddableAmount(new core.Item(unnoted(productId), amount)) >= amount) {
      return { stack, amount, bank: true };
    }
  }
  // Loose: each product takes the slot of the item it replaces, so it always fits (a stackable
  // product still needs room for its stack). A stack's product is plain, so it merges only into a plain stack of it (a preset stack of the
  // same id does not count), or takes a free slot.
  let room;
  if (stack) {
    // Reclaim the selected input slot, but still respect a matching product stack's cap.
    const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
    preview.deleteAtSlot(inventory.getItems().indexOf(item), amount, false);
    room = preview.getAddableAmount(new core.Item(productId, amount)) >= amount;
  } else {
    room = true;
    if (stacks(productId)) {
      const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
      takePlain(preview, itemId, amount);
      room = preview.getAddableAmount(new core.Item(productId, amount)) >= amount;
    }
  }
  return room ? { stack, amount, bank: false } : null;
}

/** Replace loose resources in their own slots without moving unrelated inventory items. */
function replaceLoose(inventory, itemId, productId, amount) {
  let left = amount;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || item?.getId() !== itemId || restricted(item)) return;
    inventory.setItem(slot, new core.Item(productId, 1));
    left--;
  });
  inventory.refreshItems();
  Common.api.emitCustomEvent("inventory:acquired", { player: inventory.getPlayer(), itemId: productId, amount });
}

/** One cast on the item in `slot`; `clicked` is false for a recast (graphic only, no tab). */
function cast(player, spellName, slot, itemId, clicked) {
  const spell = effect.spells[spellName];
  const now = core.World.getProcessCycle();
  const own = state(player);
  if (now < own.readyAt) {
    later(player, own.readyAt - now, () => {
      // A click waiting for the cast is dropped if a dialogue, menu or prompt opened meanwhile (as core's queued
      // alch): under a hand-in's dialogue it would convert the item the dialogue had checked.
      if (clicked && interfaceOpen(player)) return;
      cast(player, spellName, slot, itemId, clicked);
    });
    return;
  }
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (!item || item.getId() !== itemId) return;
  // A preset copy (PvP presets on a league world) would come back as a plain, tradeable product.
  if (restricted(item)) {
    if (clicked) player.sendMessage(PRESET_TEXT);
    return;
  }
  if (clicked) player.getPacketSender().sendTab(MAGIC_TAB);
  const found = lookup(itemId);
  if (!found) {
    if (clicked) player.sendMessage(effect.messages.nothing);
    return;
  }
  const target = found.row.items[found.index + spell.step];
  if (target === undefined) {
    if (clicked && spell.step < 0) lowestTier(player, itemId);
    return;
  }
  const noted = itemId !== unnoted(itemId);
  const productId = noted ? Common.noted(target) : target;
  const how = plan(player, item, productId);
  if (!how) {
    if (clicked) player.sendMessage(effect.messages.noRoom);
    return;
  }
  if (!how.stack && !stacks(productId)) {
    replaceLoose(inventory, itemId, productId, how.amount);
  } else {
    if (how.stack) inventory.deleteAtSlot(slot, how.amount);
    else takePlain(inventory, itemId, how.amount);
    if (how.bank) Common.bank(player, target, how.amount);
    else inventory.adds(productId, how.amount);
  }
  player.getSkillManager().addExperiences(core.Skill.MAGIC, effect.xpPerItem * how.amount);
  const { CacheDefinitions, Animation, Graphic } = core;
  if (clicked) player.performAnimation(new Animation(CacheDefinitions.getSeqId(spell.animation)));
  player.performGraphic(new Graphic(CacheDefinitions.getSpotanimId(spell.graphic)));
  const ticks = pace(player);
  own.readyAt = now + ticks;
  if (how.stack && inventory.getItems()[slot]?.getId() === itemId) {
    later(player, ticks, () => cast(player, spellName, slot, itemId, false));
  }
}

function spellOnItem(event) {
  const spell = effect.spells[event.spellName];
  if (!spell || event.handled || !active(event.player)) return;
  event.handled = true;
  const { player, itemId, slot } = event;
  if (!Toggles.on(player, effect.alchemyToggle)) {
    core.castAlchemy(player, spell.alchemy, itemId, slot);
    return;
  }
  cast(player, event.spellName, slot, itemId, true);
}

/** The two spells' "Swap-Effect" menu op: the same flip as the relic interface's alchemy toggle. */
function swapEffect(event) {
  if (event.action !== SWAP_EFFECT_OP || !active(event.player)) return false;
  Toggles.flip(event.player, core.CacheDefinitions.getDbRowId(effect.alchemyToggle));
  return true;
}

function holdsLedger(player) {
  const id = core.ItemIdentifiers[effect.ledger];
  return player.getInventory().contains(id) || player.getEquipment().get(core.Equipment.SHIELD_SLOT)?.getId?.() === id;
}

/** Low (1162) and High (1178) Level Alchemy, as MagicOnItemPacketListener casts them. */
const ALCHEMY_SPELL_IDS = new Set([1162, 1178]);

function natureRunes(event) {
  if (!event.player?.isPlayer?.()) return;
  if (event.runeId === core.ItemIdentifiers.NATURE_RUNE && holdsLedger(event.player)) event.bypass = true;
  // The relic's alchemy costs 1 nature rune only (its rev 243 description), as its owner's spellbook shows it.
  else if (event.runeId === core.ItemIdentifiers.FIRE_RUNE && ALCHEMY_SPELL_IDS.has(event.spellId) && active(event.player)) event.bypass = true;
}

/** The journal scroll: a title and its lines. */
function showScroll(player, title, lines) {
  const sender = player.getPacketSender();
  sender.sendConfig(PAGEPOS_VARP, lines.length);
  sender.sendVarbit(BUSY_VARBIT, 1);
  sender.sendInterfaceScript(SCRIPT_JOURNAL_RESET);
  sender.sendString(title, (JOURNAL_SCROLL << 16) | SCROLL_TITLE);
  lines.forEach((line, index) => sender.sendString(line, (JOURNAL_SCROLL << 16) | (SCROLL_FIRST_LINE + index)));
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(JOURNAL_SCROLL);
  sender.sendSubInterface(MAIN_MODAL, JOURNAL_SCROLL, 0);
  sender.sendInterfaceScript(SCRIPT_JOURNAL_SHOW, [1, lines.length]);
}

/** With the item's row, its own tier in red. */
function showRow(player, itemId) {
  const found = lookup(itemId);
  const names = found.row.items.map((id) => core.ItemDefinition.forId(id).getName());
  showScroll(player, found.row.name, names.map((name, index) => (index === found.index
    ? `<col=${effect.currentColour}>${index + 1}. ${name}${effect.messages.current}</col>`
    : `${index + 1}. ${name}`)));
}

/** An item box beside the ledger: the Wiki's transcript lines for Read and for an item it does not react to. */
function ledgerBox(player, text) {
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.ItemStatementDialogue(0, core.ItemIdentifiers[effect.ledger], text));
  player.getDialogueManager().startDialogues(chain);
}

function readLedger(player) {
  ledgerBox(player, effect.messages.read);
  return true;
}

function itemOnLedger(event) {
  const ledger = core.ItemIdentifiers[effect.ledger];
  const other = event.usedItemId === ledger ? event.usedWithItemId : event.usedWithItemId === ledger ? event.usedItemId : -1;
  if (other < 0) return;
  event.handled = true;
  if (lookup(other)) showRow(event.player, other);
  else ledgerBox(event.player, effect.messages.noReact);
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.transmute;
  api.onSpellOnItem(spellOnItem);
  api.onInterfaceActionButton(SPELL_BUTTONS, swapEffect);
  api.onSpellRuneBypass(natureRunes);
  api.onItemOnItem(itemOnLedger);
  api.onItemAction("Transmutation ledger", { Read: ({ player }) => readLedger(player) });
};

Object.assign(module.exports, { lookup, cast });
