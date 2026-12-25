"use strict";

// Marika's field: harvesting the pumpkins the crows moved and throwing them to her, the storage bin, the carving table,
// the scarecrow, and planting the right seeds. Ticks, animations, sounds and flights are live's
// (server/docs/halloween-2024-source.md).
const Progress = require("./Progress.PumpkinByNumbers");
const Scene = require("./Scene.PumpkinByNumbers");
const Actors = require("./Actors.PumpkinByNumbers");
const Dialogue = require("./Dialogue.PumpkinByNumbers");
const Sync = require("./Sync.PumpkinByNumbers");
const MapWindow = require("./MapWindow.PumpkinByNumbers");
const { VARIANTS, MESSAGES, conversation, message } = require("./Transcript.PumpkinByNumbers");
const { harvest: HARVEST, menus: MENUS, carve: CARVE, affix: AFFIX, plant: PLANT } = require("./data/halloween-2024-scene.json");
const { STAGE, COLOURS, PIXELS, SEEDS, PUMPKIN } = Progress;
const PIXEL = "hw24_pixel_", PLANTS = "hw24_pumpkin_plant_", BIN = "hw24_storage_bin", TABLE = "hw24_carving_table_multi", SCARECROW = "hw24_scarecrow_multi";
/** The scenery's own pumpkins leave Marika one of these to say to somebody she hasn't asked for help; an event one. */
const EVENT_PUMPKIN = 2;
const TOO_EARLY = "You don't need to be using this yet.", NO_PUMPKIN = "You don't have a pumpkin to carve.";
const ALREADY_CARVED = "You've already carved this. Now isn't the time to make pumpkin pie.";
const CARVE_FIRST = "You will need to carve that pumpkin on the pumpkin carving table first.";
/** Ours: the bin has no line for a full inventory. */
const NO_SPACE = "You don't have enough inventory space.";
/** The chatbox's content, and the "What would you like to …?" menu there (`sendCreationMenu`). */
const CHAT = (162 << 16) | 568, MENU_GROUP = 270;
/** The seed packet's Destroy (Wiki, Seed packets). Not in destroy-notes.json: outside the event the item is blank. */
const DESTROY_SEEDS = "You can get another one from Marika.";
/** player -> their latest click on a patch, which replaces one whose pumpkin is not picked yet. */
const picking = new WeakMap();
let scenery = null;
/** This window of the event and the menus opened in it. Its end replaces it, so nothing begun in it goes on in the next. */
let current = { menus: new WeakSet() };

/** What an event object is, by its id on the map: { act, index? }. */
function part(api, objectId) {
  if (!scenery) {
    const id = symbol => api.core.CacheDefinitions.getLocId(symbol);
    scenery = new Map([
      ...PIXELS.map((_, index) => [id(PIXEL + String(index).padStart(2, "0")), { act: patch, index }]),
      ...COLOURS.map(({ key }) => [id(PLANTS + key), { act: plantClicked }]),
      [id(BIN), { act: bin }], [id(TABLE), { act: table }],
    ]);
  }
  return scenery.get(objectId);
}
function free(player) { return player.isRegistered() && player.getHitpoints() > 0 && !player.busy(); }
/** onBeforeObjectInteraction: every option of the event's objects. */
function interact(api, event) {
  const found = Scene.active() ? part(api, event.object.getId()) : null;
  if (!found) return;
  event.handled = true;
  if (free(event.player)) found.act(api, event.player, found.index);
}
/** What Marika calls across the field. */
function call(api, player, variant, select) { return Dialogue.start(api, { player, variant, select }); }
/** One given alternative of a variant that picks one at random. */
function only(index) { return steps => steps.find(step => step.type === "random").options[index].steps; }

function plantClicked(api, player) {
  if (Progress.read(player).stage < STAGE.HARVESTING) return call(api, player, VARIANTS.THIEF, steps => steps.filter(step => step.type === "random"));
  call(api, player, VARIANTS.WRONG_PATCH);
}
function patch(api, player, index) {
  const state = Progress.read(player), shown = Progress.pixel(state, index);
  if (shown === 0) return state.stage === STAGE.PLANTING ? choosePlant(api, player, index) : Dialogue.box(api, player, message(MESSAGES.NOT_NOW));
  if (shown <= COLOURS.length) return call(api, player, VARIANTS.SEEDLING);
  if (state.stage < STAGE.HARVESTING) return call(api, player, VARIANTS.THIEF, only(EVENT_PUMPKIN));
  if (state.stage > STAGE.HARVESTING) return call(api, player, VARIANTS.WRONG_PATCH);
  harvest(api, player, index);
}

function later({ core }, player, ticks, run) {
  const begun = current;
  core.TaskManager.submit(new core.CountdownTask(player, ticks, () => { if (current === begun && player.isRegistered() && player.getHitpoints() > 0) run(); }));
}
function animate({ core }, player, seq, delay = 0) {
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(seq), delay));
}
/** The player picks the pumpkin, then throws it to Marika, who drops it in the bin; the scene shows that a moment later. */
function harvest(api, player, index) {
  const { pick, throw: thrown, fly } = HARVEST, colour = PIXELS[index].wrong, from = player.getLocation().clone(), click = {};
  const begun = current, sender = player.getPacketSender(), still = () => picking.get(player) === click && player.getLocation().equals(from);
  picking.set(player, click);
  later(api, player, pick.tick, () => {
    if (!still()) return;
    animate(api, player, pick.seq);
    sender.sendSound(pick.sound, 1, 0);
  });
  later(api, player, HARVEST.harvested, () => {
    if (!still()) return;
    picking.delete(player);
    Sync.hold(player);
    if (!Progress.harvest(api, player, index)) return Sync.release(api, player);
    const state = Progress.read(player), marika = Actors.marika();
    player.sendMessage(message(MESSAGES.HARVEST).replace("[number]", Progress.count(state.harvested)));
    player.setPositionToFace(marika.getLocation());
    // Someone who teleports off meanwhile leaves the throw behind; the pumpkin counts all the same.
    later(api, player, thrown.tick - HARVEST.harvested, () => {
      if (!Actors.onField(player)) return;
      animate(api, player, thrown.seqs + colour, thrown.delay);
      sender.sendSound(thrown.sound, 1, 0);
    });
    later(api, player, fly.tick - HARVEST.harvested, () => { if (Actors.onField(player)) throwPumpkin(api, player, colour); });
    api.core.TaskManager.submit(new api.core.CountdownTask({}, HARVEST.shownAfter, () => settle(api, player, state.stage, begun)));
  });
}
/** The pumpkin has landed: the bin shows it, and Marika calls the player over after the last one, then turns back. */
function settle(api, player, stage, begun) {
  Sync.release(api, player);
  if (current !== begun || stage !== STAGE.HARVESTED) return;
  restAfter(api, HARVEST.restAfter);
  if (player.isRegistered() && Actors.onField(player) && !Dialogue.occupied(player)) call(api, player, VARIANTS.HARVESTED);
}
/** Marika, who may still face someone's patch, turns back to her field; between two throws live leaves her as she is. */
function restAfter(api, ticks) { api.core.TaskManager.submit(new api.core.CountdownTask({}, ticks, () => Actors.rest(api))); }
/** Its flights and Marika's part in them, for this player alone: others see their own field. */
function throwPumpkin(api, player, colour) {
  const { Animation, CacheDefinitions, Location } = api.core, { fly, catch: caught, bin: binned } = HARVEST;
  const marika = Actors.marika(), sender = player.getPacketSender(), from = player.getLocation(), to = marika.getLocation();
  const pumpkin = CacheDefinitions.getSpotanimId("pumpkin_" + colour + "_travel");
  const end = fly.start + fly.perTile * Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  const act = (seq, delay = 0) => sender.sendNpcAnimationSpecific(marika, new Animation(CacheDefinitions.getSeqId(seq), delay));
  animate(api, player, fly.seq);
  marika.setPositionToFace(from);
  for (const sound of fly.sounds) sender.sendSound(sound, 1, 0);
  sender.sendSound(caught.sound, 1, Math.max(0, end - caught.soundBefore));
  sender.sendProjectile(from, to, 0, end, pumpkin, fly.height, fly.height, marika, fly.start, fly.angle, fly.progress);
  act(caught.seq, Math.max(0, end - caught.before));
  later(api, player, Math.max(1, Math.floor(end / 30)), () => {
    const [dx, dy] = binned.to;
    act(binned.seq);
    sender.sendSound(binned.sound, 1, binned.soundDelay);
    sender.sendProjectile(to, new Location(to.getX() + dx, to.getY() + dy, 0), 0, binned.end, pumpkin, fly.height, fly.height, null, binned.start, binned.angle, binned.progress);
  });
}

/** Opens a "What would you like to …?" menu; `choose(index, amount)` gets the row picked, if the player still stands there in this window. */
function menu(api, player, { title, mode }, rows, choose, maxAmount = 1) {
  const items = rows.map(row => Progress.itemId(api, row.symbol)), at = player.getLocation().clone(), begun = current;
  const creation = new api.core.CreationMenu(title, items, {
    execute(itemId, amount) {
      player.getPacketSender().closeCreationMenu();
      if (current === begun && player.getHitpoints() > 0 && player.getLocation().equals(at)) choose(items.indexOf(itemId), amount);
    },
  }, { labels: rows.map(row => row.label), maxAmount, lastAmount: maxAmount, mode });
  current.menus.add(creation);
  player.getPacketSender().sendCreationMenu(creation);
}
/** The window ends: its menus close, and an answer or a harvest still to come does nothing, also if the event opens again. */
function end({ core }) {
  const { menus } = current;
  current = { menus: new WeakSet() };
  for (const player of core.World.getPlayers()) {
    if (!player || !menus.has(player.getCreationMenu())) continue;
    const sender = player.getPacketSender();
    // A box that has taken the menu's place in the chat stays.
    if (sender.getSubInterfaceAt(CHAT)?.groupId === MENU_GROUP) sender.closeCreationMenu(); else player.setCreationMenu(null);
  }
}
const pumpkinRows = () => COLOURS.map(({ key, name }) => ({ symbol: PUMPKIN + key, label: name + " pumpkin" }));

function bin(api, player) {
  const { stage } = Progress.read(player), inventory = player.getInventory();
  if (stage < STAGE.CARVING) return stage === STAGE.HARVESTED ? call(api, player, VARIANTS.TOO_EARLY) : undefined;
  if (!inventory.getFreeSlots()) return player.sendMessage(NO_SPACE);
  const mode = stage === STAGE.COMPLETE ? MENUS.bin.afterMode : MENUS.bin.mode;
  menu(api, player, { ...MENUS.bin, mode }, pumpkinRows(), (row, amount) => {
    const taken = Math.min(amount, inventory.getFreeSlots());
    if (taken > 0) inventory.addItem(new api.core.Item(Progress.itemId(api, PUMPKIN + COLOURS[row].key), taken));
  }, stage === STAGE.COMPLETE ? inventory.getFreeSlots() : 1);
}
/** The table's own option takes the first uncarved pumpkin in the pack. */
function table(api, player) {
  if (Progress.read(player).stage < STAGE.CARVING) return player.sendMessage(TOO_EARLY);
  const slot = player.getInventory().getItems().findIndex(item => item && Progress.pumpkin(api, item.getId())?.face === null);
  if (slot < 0) return player.sendMessage(NO_PUMPKIN);
  chooseFace(api, player, slot);
}
function chooseFace(api, player, slot) {
  const inventory = player.getInventory(), itemId = inventory.get(slot).getId(), { colour } = Progress.pumpkin(api, itemId);
  const rows = MENUS.carve.faces.map(([face, label]) => ({ symbol: PUMPKIN + colour + "_" + face, label }));
  menu(api, player, MENUS.carve, rows, row => {
    animate(api, player, CARVE.seq);
    player.getPacketSender().sendSound(CARVE.sound, 1, 0);
    later(api, player, 1, () => {
      if (inventory.get(slot)?.getId() !== itemId) return;
      inventory.setItem(slot, new api.core.Item(Progress.itemId(api, rows[row].symbol), 1)).refreshItems();
      Progress.advance(api, player, STAGE.CARVING, STAGE.CARVED);
    });
  });
}
/** onItemOnObject: a pumpkin on the carving table or the scarecrow. */
function useItem(api, event) {
  const { player, itemId, itemSlot } = event, pumpkin = Scene.active() ? Progress.pumpkin(api, itemId) : null;
  if (!pumpkin) return;
  const objectId = event.object.getId(), is = symbol => objectId === api.core.CacheDefinitions.getLocId(symbol);
  if (!is(TABLE) && !is(SCARECROW)) return;
  event.handled = true;
  if (!free(player)) return;
  if (Progress.read(player).stage < STAGE.CARVING) return player.sendMessage(TOO_EARLY);
  if (is(SCARECROW)) return pumpkin.face ? affix(api, player, itemSlot, pumpkin) : Dialogue.box(api, player, CARVE_FIRST);
  if (pumpkin.face) return player.sendMessage(ALREADY_CARVED);
  chooseFace(api, player, itemSlot);
}
function affix(api, player, slot, pumpkin) {
  const first = Progress.read(player).stage < STAGE.HEAD;
  if (!Progress.affix(api, player, Progress.headValue(pumpkin))) return;
  player.getInventory().deleteAtSlot(slot, 1);
  player.getPacketSender().sendSound(AFFIX.sound, 1, 0);
  player.sendMessage(first ? "You affix the pumpkin to the scarecrow." : "You replace the pumpkin on the scarecrow.");
  if (first) Actors.lead(api, player, AFFIX.walkTo, () => { if (!Dialogue.occupied(player)) Dialogue.talk(api, player); });
}

function choosePlant(api, player, index) {
  if (!Progress.holds(api, player, SEEDS)) return Dialogue.box(api, player, message(MESSAGES.NO_SEEDS), SEEDS);
  const rows = COLOURS.map(({ key, name }) => ({ symbol: PUMPKIN + key, label: name + " pumpkin" }));
  menu(api, player, MENUS.plant, rows, row => {
    const { right } = PIXELS[index], chosen = COLOURS[row];
    if (!Progress.holds(api, player, SEEDS)) return;
    if (chosen.key !== right) return call(api, player, VARIANTS.WRONG_SEED, steps => wrongSeed(steps, chosen, right));
    if (!Progress.plant(api, player, index)) return;
    const { planted, stage } = Progress.read(player);
    animate(api, player, PLANT.seq);
    for (const [sound, delay] of PLANT.sounds) player.getPacketSender().sendSound(sound, 1, delay);
    player.sendMessage(`You plant a pumpkin. (${Progress.count(planted)}/${PIXELS.length})`);
    if (stage !== STAGE.PLANTED) return;
    restAfter(api, PLANT.restAfter);
    Dialogue.start(api, { player, npc: Actors.marika(), variant: VARIANTS.PLANTED, select: () => conversation(VARIANTS.PLANTED) });
  });
}
/** One of Marika's remarks: the first names the seed held, the others the one the patch needs. */
function wrongSeed(steps, chosen, right) {
  const needed = COLOURS.find(({ key }) => key === right), { options } = steps.find(step => step.type === "random");
  const pick = Math.floor(Math.random() * options.length), named = pick === 0 ? chosen : needed;
  return options[pick].steps.map(step => ({ ...step, text: step.text.replace("[colour]", named.name.toLowerCase()).replace("[x]", Progress.number(right)) }));
}

/** The picture map's Look-at. */
function look({ player }) { if (Scene.active()) MapWindow.open(player); }

/** destroy-item:prompt: what the seed packet's says. */
function destroying(api, prompt) {
  if (Scene.active() && prompt.item.getId() === Progress.itemId(api, SEEDS)) prompt.warning = DESTROY_SEEDS;
}

/** Outside the event its items are nameless here: any left over, carried, banked or in a grave, are taken. */
function sweep(api, { player }) {
  if (Scene.active()) return;
  const { Bank } = api.core, tabs = player.getBanks().slice(0, Bank.BANK_SEARCH_TAB_INDEX), items = Progress.items(api);
  if (empty(player.getInventory(), items)) player.getInventory().refreshItems();
  const changed = tabs.filter(tab => tab && empty(tab, items));
  for (const tab of changed) tab.sortItems();
  if (changed.length && Bank.isOpen(player)) player.getBank(player.getCurrentBankTab()).refreshItems();
  api.emitCustomEvent("gravestones:discard", { player, itemIds: [...items] });
}
/** The event is over: nobody keeps the map open or its items, and those lying on the ground go too. */
function clearAway(api) {
  const { ItemOnGroundManager, World } = api.core, items = Progress.items(api);
  for (const player of World.getPlayers()) {
    if (!player?.isRegistered()) continue;
    MapWindow.close(player);
    sweep(api, { player });
  }
  for (const ground of [...World.getItems()]) if (ground && items.has(ground.getItem().getId()) && !ground.isPendingRemoval()) ItemOnGroundManager.deregister(ground);
}
/** Clears each event item, or its placeholder, from a container; whether there were any. */
function empty(container, items) {
  const found = container.getItems().filter(item => item && items.has(item.getId()));
  for (const item of found) item.setAmount(0).setMeta(null).setId(-1);
  return found.length > 0;
}

module.exports = { interact, useItem, look, destroying, end, sweep, clearAway };
