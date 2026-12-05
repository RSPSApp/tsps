/**
 * Native tanner324. The tanners' own option opens it (Ellis, Tanner, Sbott, Chouani, Eodan), as do
 * their Talk-to transcripts' "(Tanning interface opens.)" once the player carries hides (and the
 * Leatherworker's, who has no Trade option), and a hide used on Ellis. Other content
 * requests it through tanning:open after checking access. tanning.json "prices" lists tanners who
 * charge more than the default, per hide row. Ellis and the Crafting Guild tanner are
 * free-to-play (https://oldschool.runescape.wiki/w/Tanning), so the plugin is not members-only;
 * the members tanners stand in members areas. A tan closes the interface (docs/tanning.md).
 */
const data = require('./data/tanning.json');
const GROUP = 324;
// Current-cache gamevals: tanning_a_all through tanning_h_1; native IF1 buttons say Tan All/X/5/1.
const CLOSE = (GROUP << 16) | 90; // IF1 close button; 91 is its hover layer.
const BUTTONS = Array.from({ length:32 }, (_, index) => (GROUP << 16) | (124 + index));
const opened = new WeakMap();
/** NPC names whose own transcripts open the tanning interface (Transcript:Ellis, Tanner (Crafting Guild), ...). */
const TANNERS = new Set(['Ellis', 'Tanner', 'Sbott', 'Chouani', 'Eodan', 'Leatherworker']);
/** The transcripts' open_interface targets: "(Tanning interface opens.)" or "(Tanner interface opens.)". */
const TANNING_TARGETS = new Set(['Tanning', 'Tanner']);
/** Talk-to variants for a player carrying hides; the transcripts' defaults are the no-hides ones. */
const HIDES_VARIANTS = {
  Ellis: 'with-one-or-more-hides-in-the-inventory',
  Tanner: 'with-one-or-more-hides-in-the-inventory',
  Sbott: 'standard-dialogue-with-hides-in-inventory',
};
/** The transcripts' hide conditions, by how many tannable hides the player carries. */
const HIDE_CONDITIONS = new Map([
  ['If one hide in the inventory:', count => count === 1],
  ['If more than one hide in the inventory:', count => count > 1],
  ['If player has hides:', count => count > 0],
  ['If player has no hides:', count => count === 0],
  ['if the player has tannable hides in their inventory', count => count > 0],
]);
/** Ellis's "Using items on Ellis" variants: an untanned hide opens the interface, the rest are lines. */
const ELLIS_LEATHER_VARIANT = 'using-items-on-ellis-using-any-tanned-leather';
const ELLIS_OTHER_ITEM_VARIANT = 'using-items-on-ellis-using-any-other-item';
const RAW_HIDES = new Set(data.hides.map(hide => hide.raw));
const LEATHERS = new Set(data.hides.map(hide => hide.product));
let api = null;

function openTanning(event) {
  if (!event.player || event.handled) return;
  const { player, npc } = event;
  const context = { npc, origin: player.getLocation().clone(), prices: event.prices ?? null };
  event.handled = true;
  player.getPacketSender().sendInterface(GROUP);
  opened.set(player, context);
  for (const [index, hide] of data.hides.entries()) {
    const price = priceOf(context, index);
    player.getPacketSender().sendItemOnInterfaces((GROUP << 16) | (100 + index), hide.product, 250)
      .sendString(hide.name, (GROUP << 16) | (108 + index))
      .sendString(`${price} coin${price === 1 ? "" : "s"}`, (GROUP << 16) | (116 + index));
  }
}

function priceOf(context, index) {
  return context.prices?.[index] ?? data.hides[index].price;
}

/**
 * Eodan (Forthos Dungeon) tans at 10 times the normal price, 8, 6, 4 and 2 times with the Kourend & Kebos diary's easy,
 * medium, hard and elite tiers (Elise's rewards, rsprox_transcripts/234/00787.txt; Wiki: Eodan).
 */
const EODAN_MULTIPLIERS = [["elite", 2], ["hard", 4], ["medium", 6], ["easy", 8]];

function eodanPrices(player) {
  let multiplier = 10;
  for (const [tier, value] of EODAN_MULTIPLIERS) {
    const request = { player, diary: "kourend", tier, complete: false };
    api?.emitCustomEvent?.("diary:is-complete", request);
    if (request.complete) { multiplier = value; break; }
  }
  return data.hides.map((hide) => hide.price * multiplier);
}

function pricesFor(name, player) {
  return name === "Eodan" ? eodanPrices(player) : data.prices?.[name];
}

function canTanWith(player, name) {
  if (name !== "Chouani") return true;
  const request = { player, key: "children_of_the_sun", complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function tradeWithTanner(event) {
  const name = event.definition?.getName?.() ?? event.npc?.getDefinition?.()?.getName?.();
  if (canTanWith(event.player, name)) openTanning({ player: event.player, npc: event.npc, prices: pricesFor(name, event.player) });
}

function hidesHeld(player) {
  let count = 0;
  for (const item of player.getInventory().getItems()) if (item && RAW_HIDES.has(item.getId())) count += item.getAmount();
  return count;
}

function hidesVariant(event) {
  const variant = HIDES_VARIANTS[event.definition?.getName?.()];
  return variant && hidesHeld(event.player) > 0 ? variant : null;
}

function hideCondition(event) {
  const holds = HIDE_CONDITIONS.get(event.text);
  if (!holds || !TANNERS.has(event.definition?.getName?.())) return null;
  return holds(hidesHeld(event.player));
}

/** A tanner transcript's "(Tanning interface opens.)" ends the conversation in the interface. */
function openFromDialogue(action) {
  const name = action.definition?.getName?.();
  if (action.handled || action.action !== "open_interface" || !TANNING_TARGETS.has(action.target) || !TANNERS.has(name)) return;
  action.handled = true;
  // No current dialogue tells transcript playback to stop here.
  action.player.getDialogueManager().reset();
  action.player.getPacketSender().sendInterfaceRemoval();
  if (canTanWith(action.player, name)) openTanning({ player: action.player, npc: action.npc, prices: pricesFor(name, action.player) });
}

/** Transcript:Ellis "Using items on Ellis": an untanned hide opens the interface; leather and anything else get a line. */
function useItemOnEllis(event) {
  if (event.handled || event.definition?.getName?.() !== "Ellis") return;
  event.handled = true;
  if (RAW_HIDES.has(event.itemId)) return openTanning({ player: event.player, npc: event.target });
  const variant = LEATHERS.has(event.itemId) ? ELLIS_LEATHER_VARIANT : ELLIS_OTHER_ITEM_VARIANT;
  api.emitCustomEvent("npc-dialogue:start", { player: event.player, npc: event.target, npcId: event.npcId, variant, exact: true, handled: false });
}

function tan(player, index, requested, context) {
  const hide = data.hides[index], price = priceOf(context, index);
  if (opened.get(player) !== context || !Number.isSafeInteger(requested) || requested < 1) return 0;
  const at = player.getLocation();
  if (at.getZ() !== context.origin.getZ() || Math.max(Math.abs(at.getX() - context.origin.getX()), Math.abs(at.getY() - context.origin.getY())) > 8
    || context.npc?.isRegistered?.() === false) return 0;
  const inventory = player.getInventory(), held = inventory.getAmount(hide.raw);
  if (held === 0) { player.sendMessage("You don't have any suitable hides to tan."); return 0; }
  const count = Math.min(requested, held, Math.floor(inventory.getAmount(data.coins) / price));
  if (count === 0) { player.sendMessage("You don't have enough coins to pay for tanning."); return 0; }
  inventory.deleteNumber(data.coins, count * price);
  inventory.deleteNumber(hide.raw, count);
  inventory.adds(hide.product, count);
  if (hide.hide) player.sendMessage(count === 1 ? `The tanner tans your ${hide.hide}.` : `The tanner tans ${count} ${hide.hide}s for you.`);
  opened.delete(player);
  player.getPacketSender().sendInterfaceRemoval();
  api?.emitCustomEvent('tanning:done', { player, itemId: hide.raw, tanner: context.npc?.getCurrentDefinition?.()?.getName?.() ?? context.npc?.getDefinition?.()?.getName?.(), count });
  return count;
}

function click(event) {
  const { player, buttonId } = event, context = opened.get(player);
  if (!context) return;
  if (buttonId === CLOSE) { event.handled = true; opened.delete(player); player.getPacketSender().sendInterfaceRemoval(); return; }
  const index = (buttonId & 0xffff) - 124;
  if (buttonId >>> 16 !== GROUP || index < 0 || index >=32) return;
  event.handled = true;
  const row = index % 8, option = Math.floor(index / 8);
  if (option === 1) {
    player.setEnteredAmountAction({ execute: amount => tan(player, row, amount, context) });
    player.getPacketSender().sendEnterAmountPrompt('How many would you like to tan?');
  } else tan(player, row, option === 0 ? 0x7fffffff : option === 2 ? 5 : 1, context);
}

function close({ player, interfaceId }) {
  if (interfaceId === GROUP) opened.delete(player);
}

function logout({ player }) { opened.delete(player); }

module.exports = {
  name: 'Tanning',
  description: 'Opens the tanning interface from Ellis, Tanner, Sbott, Chouani, Eodan and the Leatherworker, with per-tanner price overrides.',
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent('tanning:open', openTanning);
    api.onNpcsInteraction(['Ellis', 'Tanner', 'Sbott', 'Chouani'], { Trade: tradeWithTanner });
    api.onNpcInteraction('Eodan', { 'Tan-hides': tradeWithTanner });
    api.onNpcDialogueVariant(hidesVariant);
    api.onNpcDialogueCondition(hideCondition);
    api.onCustomEvent('npc-dialogue:action', openFromDialogue);
    api.onItemOnNpc(useItemOnEllis);
    api.onInterfaceActionButton([CLOSE, ...BUTTONS], click);
    api.onCustomEvent('interface:closed', close);
    api.onPlayerLogout(logout);
  },
};
