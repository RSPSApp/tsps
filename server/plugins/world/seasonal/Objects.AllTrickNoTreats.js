"use strict";

// Smashing the jack-o'-lanterns, the crate of old onions, and coating them in sugar.
const Cookers = require("../../skills/cooking/Cookers.Cooking");
const Progress = require("./Progress.AllTrickNoTreats");
const Scene = require("./Scene.AllTrickNoTreats");
const Dialogue = require("./Dialogue.AllTrickNoTreats");
const { sounds, seqs, smash: smashing } = require("./data/halloween-2026-scene.json");
const { bundle } = require("./data/halloween-2026-archive.json");
const { STAGE, SUGAR, MOLTEN_SUGAR, OLD_ONION, CANDY_ONION } = Progress;
const LANTERN = "hw26_jackolantern_", CRATE = "hw26_onion_crate";
const ADULTS = "dealing-with-the-adults-", FULL = ADULTS + "attempting-to-take-an-old-onion-with-a-full-inventory";
const LAST_LANTERN = "starting-off-after-smashing-the-last-jack-o-lantern";
// The event's foods, by the ids the cache leaves empty while its archive is not installed.
const FOODS = new Set(bundle.definitions.filter(row => row.kind === "obj" && [SUGAR, MOLTEN_SUGAR, OLD_ONION, CANDY_ONION].includes(row.symbol)).map(row => row.id));
let lanterns = null;

function lanternIndex(api, objectId) {
  lanterns ??= Array.from({ length: Progress.LANTERNS }, (_, index) => api.core.CacheDefinitions.getLocId(LANTERN + (index + 1)));
  return lanterns.indexOf(objectId);
}
function free(player) { return player.isRegistered() && player.getHitpoints() > 0 && !player.busy(); }
function animate({ core }, player, seq) { player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(seq))); }

/** onBeforeObjectInteraction: Smash on a lantern, Take-from on the crate. */
function interact(api, event) {
  if (!Scene.active()) return;
  const { player } = event, objectId = event.object.getId(), index = lanternIndex(api, objectId);
  if (index >= 0) {
    event.handled = true;
    if (free(player)) smash(api, player, index, event.object);
  } else if (objectId === api.core.CacheDefinitions.getLocId(CRATE)) {
    event.handled = true;
    if (free(player)) takeOnion(api, player);
  }
}
function takeOnion(api, player) {
  if (!Progress.give(api, player, OLD_ONION)) return Dialogue.start(api, { player, variant: FULL });
  animate(api, player, seqs.crate);
  player.getPacketSender().sendSound(sounds.crate, 1, 0);
}
/** The player kicks the lantern, and it breaks a tick later. */
function smash(api, player, index, lantern) {
  const { CacheDefinitions, CountdownTask, Graphic, TaskManager } = api.core, { stage, smashed } = Progress.read(player);
  if (stage === STAGE.NEW) return Dialogue.say(player, "before-starting-the-event-attempting-to-smash-a-jack-o-lantern");
  if (stage !== STAGE.SMASHING || Progress.has(smashed, index)) return;
  animate(api, player, seqs.smash);
  player.getPacketSender().sendSound(sounds.smash, 1, smashing.delay)
    .sendGraphic(Graphic.delayed(CacheDefinitions.getSpotanimId(smashing.spotanim), smashing.delay), lantern.getLocation());
  TaskManager.submit(new CountdownTask(player, smashing.ticks, () => {
    if (!Scene.active() || !player.isRegistered() || !Progress.smash(api, player, index)) return;
    if (Progress.read(player).stage === STAGE.SMASHED && !Dialogue.occupied(player)) Dialogue.start(api, { player, variant: LAST_LANTERN });
  }));
}
/** onItemOnObject: sugar melts on any fire or range, with the fire's animation on either. */
function melt(api, event) {
  const { player, itemId, itemSlot, object } = event;
  if (!Scene.active() || itemId !== Progress.itemId(api, SUGAR)) return;
  if (!Cookers.isCooker(event.definition ?? object.getDefinition())) return;
  event.handled = true;
  if (!free(player) || !Progress.turn(api, player, itemSlot, SUGAR, MOLTEN_SUGAR)) return;
  animate(api, player, seqs.melt);
  Dialogue.say(player, ADULTS + "melting-the-sugar");
}
/** onItemOnItem: an old onion takes a coat of molten sugar, which is not used up (Wiki, Molten sugar). */
function coat(api, event) {
  if (!Scene.active()) return;
  const { player } = event, onion = Progress.itemId(api, OLD_ONION);
  const pair = [[event.usedItemId, event.usedItemSlot], [event.usedWithItemId, event.usedWithItemSlot]];
  const used = pair.find(([id]) => id === onion), other = pair.find(row => row !== used)?.[0];
  if (!used || (other !== Progress.itemId(api, SUGAR) && other !== Progress.itemId(api, MOLTEN_SUGAR))) return;
  event.handled = true;
  if (!free(player)) return;
  if (other === Progress.itemId(api, SUGAR)) return Dialogue.say(player, ADULTS + "using-unmelted-sugar-on-an-old-onion");
  if (!Progress.turn(api, player, used[1], OLD_ONION, CANDY_ONION)) return;
  player.getPacketSender().sendSound(sounds.dip, 1, 0);
  Dialogue.say(player, ADULTS + "using-molten-sugar-on-an-old-onion");
}
/** Outside the event the foods are nameless "Null" items here: any left over, carried, banked or in a grave, are taken. */
function sweep(api, { player }) {
  if (Scene.active()) return;
  const { Bank } = api.core, tabs = player.getBanks().slice(0, Bank.BANK_SEARCH_TAB_INDEX);
  if (empty(player.getInventory())) player.getInventory().refreshItems();
  const changed = tabs.filter(tab => tab && empty(tab));
  for (const tab of changed) tab.sortItems();
  if (changed.length && Bank.isOpen(player)) player.getBank(player.getCurrentBankTab()).refreshItems();
  api.emitCustomEvent("gravestones:discard", { player, itemIds: [...FOODS] });
}
/** Clears each food, or its placeholder, from a container; whether there were any. */
function empty(container) {
  const found = container.getItems().filter(item => item && FOODS.has(item.getId()));
  for (const item of found) item.setAmount(0).setMeta(null).setId(-1);
  return found.length > 0;
}

module.exports = { interact, melt, coat, sweep };
