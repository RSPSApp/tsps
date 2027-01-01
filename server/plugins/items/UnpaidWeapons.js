/**
 * A revenant weapon whose activation ether was never paid through it carries a mark, and Dismantle gives a marked weapon no
 * ether. The weapon's own plugin sets the mark, on the item's data, which trades, banks and banknotes keep. This file keeps
 * the rule in the rest:
 * - combined with its boss's drop by hand, the new weapon carries the mark on ("item:remade");
 * - shops and the Grand Exchange don't take a marked one.
 */
// Ours: live has no such weapon. Dismantle's refusal has the same words.
const NOT_SOLD_TEXT = "Your weapon was never activated with ether, so it cannot be sold.";

const marked = (key, item) => item?.getMetaValue?.(key) === true;

function carryOver(key, { from, made }) {
  if (from.some((item) => marked(key, item))) made.setMetaValue(key, true);
}

function refuseShop(key, request) {
  if (marked(key, request.item)) request.sellable = false;
}

function refuseExchange(key, request) {
  if (!marked(key, request.item)) return;
  request.allowed = false;
  request.message = NOT_SOLD_TEXT;
}

/** Keeps the mark `key` on the weapons of the plugin that sets it. */
function register(api, key) {
  api.onCustomEvent("item:remade", carryOver.bind(null, key));
  api.onCustomEvent("shop:can-sell", refuseShop.bind(null, key));
  api.onCustomEvent("grand-exchange:can-sell", refuseExchange.bind(null, key));
}

module.exports = { register };
