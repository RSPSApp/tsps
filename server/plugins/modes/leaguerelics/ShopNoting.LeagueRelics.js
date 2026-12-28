/**
 * The noted-purchases toggle of the relics whose coin shops sell noted (Fire Sale, Golden God). Leagues V
 * recordings (227/00067-00090, about 120 shop opens): the cache's shop_main_init (script 1074) draws the
 * shop's "Noted items" / "Toggle" button on shopmain:note_button (300:17) through script 2461, but only
 * when its relic check (script 2288) finds a relic in the cache's league relic varbits. A league's are this
 * server's catalog (virtual structs), which it cannot see (Grid Master's perks it can), so the server runs
 * script 2461 itself (it clears the button first) each time the shop interface is sent, after 1074, with the button's op1 event (live:
 * `if_setevents shopmain:note_button 1..10 [OP1]`). Each send, a refresh after a purchase too, clears the
 * client's events on the group, so they go again with it ("shop:interface-drawn"). The button shows varbit
 * league_shop_noted_items_disabled (17300): 0, the starting value, notes; a click flips it and says so:
 * 1 -> 0 "You will now <col=ff3045>receive items in noted form</col> when buying from select shops.",
 * 0 -> 1 "You will <col=ff3045>no longer receive items in noted form</col> when buying from select shops."
 * Live then redraws the button: script 2460 [shopmain:note_button, false] (227/00070 ticks 13406, 13416).
 * The omnishops draw the same button on omnishop_main:note_button_layer where the client sees the relic
 * itself, so on Grid Master; live sends its op1 event on opening (234/00821, 234/03276). No recording clicks it, nor
 * shows it change a purchase, so there it only flips the shared setting.
 * The relics' `shop:delivery` asks `noting(player)`. Which shops note stays the relics' own rule (coin shops).
 */
const Common = require("./Common.LeagueRelics");

const DISABLED_ATTRIBUTE = "league:shop-noted-disabled";
const DISABLED_VARBIT = "league_shop_noted_items_disabled";
const BUTTON_COMPONENT = "shopmain:note_button";
const OMNISHOP_BUTTON_COMPONENT = "omnishop_main:note_button_layer";
/** Script 2461 (component, hovered): the cache's own button, drawn from varbit 17300 (2460 redraws it on hover). */
const BUTTON_DRAW_SCRIPT = 2461;
/** Script 2460 (component, hovered): the button's redraw, sent after the varbit on a click. */
const BUTTON_REDRAW_SCRIPT = 2460;
/** The button's sub-components (live's setevents range) and its one op (Toggle). */
const BUTTON_SLOTS = [1, 10];
const OP1_FLAG = 1 << 1;

const ON_MESSAGE = "You will now <col=ff3045>receive items in noted form</col> when buying from select shops.";
const OFF_MESSAGE = "You will <col=ff3045>no longer receive items in noted form</col> when buying from select shops.";

let core;
let effects;

function ids() {
  const { CacheDefinitions } = core;
  return { varbit: CacheDefinitions.getVarbitId(DISABLED_VARBIT), button: CacheDefinitions.getComponentId(BUTTON_COMPONENT), omnishopButton: CacheDefinitions.getComponentId(OMNISHOP_BUTTON_COMPONENT) };
}

/** Whether the player holds a relic with the toggle. */
function holds(player) {
  return effects.some((effect) => effect && Common.effectActive(player, effect));
}

function disabled(player) {
  return Number(player.getAttribute(DISABLED_ATTRIBUTE)) === 1;
}

/** Whether the player's purchases come noted: the toggle's own state, on until turned off. */
function noting(player) {
  return !disabled(player);
}

function shopDrawn({ player }) {
  if (!player || !holds(player)) return;
  const { varbit, button } = ids();
  if (!Number.isInteger(varbit) || !Number.isInteger(button)) return;
  player.getPacketSender()
    .sendVarbit(varbit, disabled(player) ? 1 : 0)
    .sendInterfaceFlagsRange(button, BUTTON_SLOTS[0], BUTTON_SLOTS[1], OP1_FLAG)
    .sendInterfaceScript(BUTTON_DRAW_SCRIPT, [button, 0]);
}

function omnishopDrawn({ player }) {
  if (!player || !holds(player)) return;
  const { varbit, omnishopButton } = ids();
  if (!Number.isInteger(varbit) || !Number.isInteger(omnishopButton)) return;
  player.getPacketSender()
    .sendVarbit(varbit, disabled(player) ? 1 : 0)
    .sendInterfaceFlagsRange(omnishopButton, BUTTON_SLOTS[0], BUTTON_SLOTS[1], OP1_FLAG);
}

/** "player:widget-action": Toggle on the button, while its shop is open and the relic held. */
function widgetAction(event) {
  const { player, packet } = event;
  if (!player || !packet) return;
  const { button, omnishopButton } = ids();
  const omnishop = packet.widgetId === omnishopButton;
  if (!omnishop && packet.widgetId !== button) return;
  const open = omnishop ? player.getInterfaceId() === omnishopButton >>> 16 : core.ShopManager.getOpenShop(player);
  if (!open || !holds(player)) return;
  event.handled = true;
  if (packet.buttonNum !== 1) return;
  const off = !disabled(player);
  player.setAttribute(DISABLED_ATTRIBUTE, off ? 1 : 0);
  player.getPacketSender()
    .sendVarbit(ids().varbit, off ? 1 : 0)
    .sendInterfaceScript(BUTTON_REDRAW_SCRIPT, [packet.widgetId, 0]);
  player.sendMessage(off ? OFF_MESSAGE : ON_MESSAGE);
}

function attach(api) {
  core = api.core;
  effects = [Common.data.effects.fireSale, Common.data.effects.goldenGod];
  api.persistAttribute(DISABLED_ATTRIBUTE, 0);
  api.onCustomEvent("shop:interface-drawn", shopDrawn);
  api.onCustomEvent("omnishop:drawn", omnishopDrawn);
  api.onCustomEvent("player:widget-action", widgetAction);
}

module.exports = Object.assign(attach, { noting, DISABLED_ATTRIBUTE });
