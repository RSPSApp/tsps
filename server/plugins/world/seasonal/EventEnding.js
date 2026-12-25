"use strict";

// How a holiday event starts and ends: its chat lines, and the scroll with its jingle.
const { questLink } = require("../../quests/QuestRuntime");
const { RECEIVED, red, announceItem } = require("../holidayrewards/Messages.HolidayRewards");
const scrolls = new WeakSet();

/** `event` is { holiday, title }: "Christmas", "A Change of Claus". */
function started(player, { holiday, title }) {
  player.sendMessage(`You've started the ${holiday} event: ${questLink(player, title)}`);
}
function received(api, player, ids) { for (const id of ids) announceItem(api, player, RECEIVED, id); }
function completed(player, { holiday, title }) {
  player.sendMessage(`You've completed the ${holiday} event: ${questLink(player, title)}`);
  player.sendMessage(red(`All current and previous ${holiday} event rewards have been unlocked at Diango in Draynor village.`));
}

/** A colour as IF_SETCOLOUR packs it: RGB555. */
function packed(hex) {
  const rgb = parseInt(hex, 16);
  return (rgb >> 19 & 31) << 10 | (rgb >> 11 & 31) << 5 | rgb >> 3 & 31;
}
function component(cache, name) { return cache.getComponentId("eventscroll:" + name); }
/** `event` also has the scroll's titleColour, lines, farewell, models ({ symbol, amount }) and jingle.
 *  The client sizes both models by the item, whatever amount it is sent. */
function show(api, player, { title, titleColour, scroll, farewell, model, typeModel, jingle }) {
  const cache = api.core.CacheDefinitions, sender = player.getPacketSender(), at = component.bind(null, cache);
  sender.sendInterface(cache.getInterfaceId("eventscroll"));
  sender.sendString(title, at("event_title"));
  sender.sendInterfaceColour(at("event_title"), packed(titleColour));
  sender.sendString(scroll.map(name => "- " + name).join("<br>"), at("event_rewards"));
  sender.sendString(farewell, at("event_farewell_text"));
  for (const [name, { symbol, amount = 1 }] of [["event_model", model], ["event_type_model", typeModel]]) {
    sender.sendItemOnInterfaces(at(name), cache.getObjId(symbol), amount);
  }
  sender.sendJingle(jingle);
  scrolls.add(player);
}
/** onInterfaceActionClick: the scroll's own close button. */
function close(api, event) {
  const { player } = event, cache = api.core.CacheDefinitions;
  if (!scrolls.has(player) || player.getInterfaceId() !== cache.getInterfaceId("eventscroll") ||
    event.buttonId !== component(cache, "close_button")) return;
  event.handled = true;
  if ((event.opId ?? event.action) !== 1) return;
  scrolls.delete(player);
  player.getPacketSender().sendInterfaceRemoval();
}

module.exports = { started, received, completed, show, close };
