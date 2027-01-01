/**
 * Riding the Keldagrim minecarts (Wiki: Keldagrim_minecart_system; rsprox recordings, see
 * plugins/world/data/keldagrim-minecarts.json):
 * - Keldagrim Carts' station: Ride on the front cart of a track - Ice Mountain on track 1,
 *   White Wolf Mountain on track 4 (each needs its ticket, taken as the player boards), the
 *   Grand Exchange on track 3 (free). Any other cart: "You should take the cart at the front of
 *   the queue."; the wrong ticket: "You don't have an appropriate ticket for these carts."; the
 *   fourth row's tunnel is closed, unless a quest answers `minecarts:closed-tunnel` with the
 *   `entry` the ride leads to (Forgettable Tale...). The cart rolls out along its track, the screen fades, and the
 *   player is at the destination.
 * - Ice Mountain and White Wolf Mountain: Ride needs the ticket to Keldagrim ("You must purchase
 *   a ticket..."), taken as the screen fades.
 * - The Grand Exchange trapdoor: Inspect is the conductor's call up ("Would you like to ride our
 *   minecart to Keldagrim? It's free."); "Yes please." or Travel ride it.
 * - Into Keldagrim the screen comes back on the station's track, the cart rolls in, and the player
 *   steps off beside it.
 * Riding, the player is held still, sits in a cart (the riding stance) and the client shows no
 * weapon, shield or boots (the worn items are untouched). One ride at a time. Logging out mid-ride finishes it (the save is at the
 * destination), and so does a server stop; a death ends it where the player is, with nothing more taken. A save made
 * on the rails (an autosave's, or a server stop's as the rider dies) has the player beside them: some of their tiles have no way off.
 * Any ride needs The Giant Dwarf started (the Wiki).
 * The station's carts are not in the map: they are placed here.
 */
const Common = require("./Common.KeldagrimMinecarts");
const { maySetOff, tileOf } = require("../LastClick");

const CART_AWAY = 1602, CART_DELAY = 30, CART_TURN = 1113, CART_MOVE = 1112;
const CART_SHAPE = 10;
/** ForceMovement directions 0-3 are compass indices (PlayerSession): a raw angle 0 is index 2. */
const ANGLE_ZERO_INDEX = 2;
const TRAPDOOR_YES = "Yes please.";
const TRAPDOOR_VARIANT = "inspecting-the-trapdoor-at-the-grand-exchange";
/** His transcript's line for a player with a follower out: no question, so no ride. */
const TRAPDOOR_FOLLOWER_VARIANT = "inspecting-the-trapdoor-at-the-grand-exchange-inspecting-the-trapdoor-at-the-grand-exchange-with-a-follower";
/** The Pets plugin's following pet (the only follower visible from here). */
const PET_ATTRIBUTE = "pets:current";
const HAPPY_CONDUCTOR = 568, HAPPY_REPLY = 567;
const CHAT = (162 << 16) | 568;
/** How far from the trapdoor a "Yes please." still rides. */
const TRAPDOOR_REACH = 2;

/** Players mid-ride -> their ride. */
const rides = new Map();
/** Only continuing the final player line boards the cart. */
const trapdoorAsked = new Map();
let shutdowns = 0;
/** A rider's tile after the last glide, taken up as the next one starts (or the ride lands). */
const glidingTo = new WeakMap();
/** Players on the station's rails, riding or fallen there -> the tile beside them: where they boarded, or step off. */
const onRails = new WeakMap();
let placedCarts = [];

function riding(player) {
  return rides.has(player);
}

function canBoard(player) {
  return !riding(player) && player.isRegistered() && !player.isLeavingWorld?.() && !player.isLoggingOut?.() && !dying(player)
    && !player.isTeleportingReturn() && !player.getForceMovement() && !player.getMovementQueue().isMovementBlocked();
}

function tile([x, y]) {
  return new Common.core.Location(x, y, 0);
}

function cartAt([x, y], id = Common.ids.locs.hubCart) {
  const { GameObject } = Common.core;
  return new GameObject(id, tile([x, y]), CART_SHAPE, 0, null);
}

function hasTicket(player, ticket) {
  return player.getInventory().contains(Common.ids.objs[ticket]);
}

function takeTicket(player, ticket) {
  if (!ticket) return true;
  if (!hasTicket(player, ticket)) return false;
  player.getInventory().delete(Common.ids.objs[ticket], 1);
  player.getInventory().refreshItems?.();
  return true;
}

/**
 * The worn weapon, shield and boots shown empty (or back), on the model and in the worn view, and the
 * cart (the feet identity kit) with the riding stance (human_minecart_anim on every stance slot) while
 * they are hidden.
 */
function hideWorn(player, hidden) {
  const equipment = player.getEquipment();
  player.setRenderAnimations?.(hidden ? Array(7).fill(Common.ids.seqs.ridingStance) : null);
  const { ridingKits } = Common.data;
  const male = player.getAppearance?.()?.isMale?.() !== false;
  player.setDisplayedKits?.(hidden ? { [Common.core.Appearance.FEET]: male ? ridingKits.male : ridingKits.female } : null);
  if (!hidden) {
    player.setDisplayedEquipment(null);
    equipment.sendWornInventory?.();
    return;
  }
  const slots = Common.data.wornHidden;
  player.setDisplayedEquipment(Object.fromEntries(slots.map((slot) => [slot, -1])));
  const items = equipment.getItems().map((item, slot) =>
    !slots.includes(slot) && item && item.getId() > 0 && item.getAmount() > 0 ? { id: item.getId(), amount: item.getAmount() } : null);
  player.getPacketSender().sendInventory(Common.core.Equipment.WORN_INVENTORY_ID, equipment.capacity(), items);
}

/**
 * One recorded step: the glide from `from` to `to` over its client cycles. The recordings put
 * the player on the step's tile as it starts; here, as the engine's forced movement expects
 * (MagicCarpets), the glide starts from the tile the player is on and they are put on the step's
 * tile as the next one starts - every recorded glide starts on the tile the one before left the
 * player on, so the client draws the same path.
 */
function glide(player, [, onto, [fromX, fromY, startCycle, toX, toY, endCycle, angle]]) {
  const { ForceMovement, Location } = Common.core;
  settle(player);
  player.setForceMovement(new ForceMovement(
    new Location(fromX, fromY, 0),
    new Location(toX - fromX, toY - fromY),
    startCycle,
    endCycle,
    angle === 0 ? ANGLE_ZERO_INDEX : angle,
    -1,
  ));
  glidingTo.set(player, onto);
}

function dying(player) {
  return player.isDyingReturn?.() === true || player.getHitpoints?.() <= 0;
}

/** The last glide over: on its tile. */
function settle(player) {
  const onto = glidingTo.get(player);
  if (!onto) return;
  glidingTo.delete(player);
  player.setForceMovement(null);
  player.moveTo(tile(onto));
}

/** Off the glide, wherever the ride puts the player instead. */
function place(player, at) {
  unglide(player);
  player.moveTo(tile(at));
}

function unglide(player) {
  glidingTo.delete(player);
  onRails.delete(player);
  player.setForceMovement(null);
}

/**
 * Plays `steps` (tick -> actions) on the player's ticks from now, the player held still. `land`
 * puts a rider who logs out, or whom a server stop saves, where the ride ends; `cleanup` runs however it ends.
 */
function run(player, steps, { last, land, cleanup, releaseBusy }) {
  const { Task, TaskManager } = Common.core;
  const movement = player.getMovementQueue?.();
  movement?.setBlockMovement?.(true);
  movement?.reset?.();
  const generation = movement.getBlockMovementGeneration();
  const starts = player.getTeleportStarts?.();
  const ride = { tick: 0, done: false, display: Common.display(player, releaseBusy) };
  const ownHold = () => generation === movement.getBlockMovementGeneration();
  const interrupted = () => dying(player) || player.isTeleportingReturn() || starts !== player.getTeleportStarts?.()
    || (player.getForceMovement() && player.getForceMovement() !== ride.glide);
  rides.set(player, ride);
  const finish = (completed) => {
    if (ride.done) return;
    ride.done = true;
    rides.delete(player);
    glidingTo.delete(player);
    if (player.getForceMovement() === ride.glide) player.setForceMovement(null);
    if (!completed && !dying(player)) {
      // A bare task cancellation must not strand a rider on an enclosed rail.
      const beside = onRails.get(player);
      if (beside && ownHold() && !interrupted() && ride.at.equals(player.getLocation())) player.moveTo(beside);
      onRails.delete(player);
    }
    hideWorn(player, false);
    if (ownHold()) movement.setBlockMovement(false);
    ride.display.close();
    cleanup?.(completed);
  };
  ride.fastForward = (leaving = false) => {
    ride.leaving = leaving;
    if (ride.done) return;
    if (interrupted()) return finish(false);
    land();
    finish(true);
  };
  function play(tick) {
    for (const step of steps.get(tick) ?? []) step(ride.display);
    ride.glide = player.getForceMovement();
    ride.at = player.getLocation().clone();
  }
  play(0);
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, player, false);
    }
    execute() {
      if (ride.done) return this.stop();
      if (!player.isRegistered() || player.isLoggingOut?.() || !Common.core.World.isPlayerSessionConnected(player)) {
        ride.fastForward(true);
        return this.stop();
      }
      if (interrupted() || !ownHold()) return this.stop();
      ride.tick++;
      play(ride.tick);
      if (ride.tick >= last) {
        finish(true);
        this.stop();
      }
    }
    stop() {
      super.stop();
      if (!ride.done) finish(false);
    }
  })());
  return ride;
}

function cartSound(player, sound, delay = 0) {
  player.getPacketSender().sendSoundEffect(sound, 1, delay, 127);
}

function addStep(steps, tick, action) {
  if (!steps.has(tick)) steps.set(tick, []);
  steps.get(tick).push(action);
}

/** Into Keldagrim from an outstation or the trapdoor: from the fade to stepping off. */
function arrive(player, ticket = null, question = null) {
  if (!canBoard(player)) return false;
  const { arrival } = Common.data;
  const steps = new Map();
  if (!takeTicket(player, ticket)) return false;
  addStep(steps, 0, (display) => display.darken());
  addStep(steps, arrival.landTick, () => {
    onRails.set(player, tile(arrival.off));
    player.moveTo(tile(arrival.land));
  });
  // All three inspected trapdoor rides in 3038ef54 wait one extra tick after the rebuild.
  const delay = question ? 1 : 0;
  addStep(steps, arrival.blankTick + delay, () => hideWorn(player, true));
  const first = arrival.fadeInTick + delay;
  addStep(steps, first, () => cartSound(player, CART_AWAY, CART_DELAY));
  addStep(steps, first, (display) => display.lift());
  // Both ends of each bend sound, including two on the shared middle tick.
  for (const offset of [0, 1, 1, 2]) addStep(steps, first + offset, () => cartSound(player, CART_TURN));
  for (const step of arrival.steps) addStep(steps, step[0] + delay, () => glide(player, step));
  addStep(steps, arrival.offTick + delay, () => {
    place(player, arrival.off);
    player.getPacketSender().sendObject?.(cartAt(arrival.unridable, Common.ids.locs.unridable));
  });
  run(player, steps, {
    last: arrival.offTick + delay, releaseBusy: question?.release,
    land: () => place(player, arrival.off),
  });
  return true;
}

/** Out of the station on `track`, its ticket taken as the player boards. */
function depart(player, track, entry = null) {
  if (!canBoard(player)) return false;
  if (!takeTicket(player, track.ticket)) return false;
  const front = cartAt(track.front);
  const land = () => {
    if (!entry) return place(player, track.to);
    unglide(player);
    entry.land();
  };
  const steps = new Map();
  let cartGone = false;
  const cartBack = () => {
    if (!cartGone) return;
    cartGone = false;
    player.getPacketSender().sendObject?.(front);
  };
  addStep(steps, 0, () => {
    onRails.set(player, player.getLocation().clone());
    player.moveTo(tile(track.front));
    hideWorn(player, true);
    player.getPacketSender().sendObjectRemoval?.(front);
    cartGone = true;
  });
  for (const step of track.steps) addStep(steps, step[0], () => glide(player, step));
  addStep(steps, track.steps[0][0], () => cartSound(player, CART_AWAY, CART_DELAY));
  for (const tick of track.turnSounds ?? []) addStep(steps, tick, () => cartSound(player, CART_TURN));
  if (track.moveSound) addStep(steps, track.fadeTick, () => cartSound(player, CART_MOVE));
  addStep(steps, track.fadeTick, (display) => display.darken());
  addStep(steps, track.cartBackTick, cartBack);
  addStep(steps, track.landTick, (display) => {
    if (entry) display.tunnel();
    land();
    hideWorn(player, false);
  });
  addStep(steps, track.fadeInTick, (display) => display.lift());
  const ride = run(player, steps, {
    last: track.closeTick,
    // Logged out after landing, the player is where the ride left them already.
    land: () => { if (!entry || ride.tick < track.landTick) land(); },
    cleanup: (completed) => {
      cartBack();
      // Not for one who left or died on the way; a rider landed by a server stop hears it in case the stop is called off.
      if (completed && entry && !ride.leaving && !dying(player) && player.isLoggingOut?.() !== true && player.isRegistered?.() !== false) entry.arrived();
    },
  });
  return true;
}

function startedGiantDwarf(player) {
  if (Common.questStarted(player, "giant_dwarf")) return true;
  player.sendMessage(Common.data.messages.giantDwarf);
  return false;
}

/** Ride on a station cart: the track is the row clicked; only its front cart leaves. */
function rideHubCart(player, location) {
  const { messages, tracks } = Common.data;
  const track = tracks.find((entry) => entry.y === location.y);
  if (!track) return false;
  const asked = { player, entry: null };
  if (track.closed) Common.api.emitCustomEvent("minecarts:closed-tunnel", asked);
  if (track.closed && !asked.entry) {
    player.sendMessage(messages.closed);
    return true;
  }
  if (location.x !== track.front[0]) {
    Common.statement(player, messages.front);
    return true;
  }
  if (track.ticket && !hasTicket(player, track.ticket)) {
    Common.statement(player, messages.wrongTicket);
    return true;
  }
  if (!startedGiantDwarf(player)) return true;
  if (track.ticket && !Common.routeAvailable(player, track.ticket)) return unavailableRoute(player);
  depart(player, track, asked.entry);
  return true;
}

function unavailableRoute(player) {
  player.sendMessage(Common.data.messages.wolfQuests);
  return true;
}

function rideOutstation(player, outstation) {
  if (!hasTicket(player, outstation.ticket)) {
    Common.statement(player, Common.data.messages.noTicket);
    return;
  }
  if (!startedGiantDwarf(player)) return;
  if (!Common.routeAvailable(player, outstation.ticket)) return unavailableRoute(player);
  arrive(player, outstation.ticket);
}

function rideCart({ player, objectId, location }) {
  if (riding(player)) return true;
  const { locs } = Common.ids;
  if (objectId === locs.hubCart) return rideHubCart(player, location ?? { x: -1, y: -1 });
  const outstation = Common.data.outstations.find((entry) => locs[entry.loc] === objectId);
  if (!outstation) return false;
  rideOutstation(player, outstation);
  return true;
}

function hasFollower(player) {
  return player.getAttribute?.(PET_ATTRIBUTE)?.isRegistered?.() === true;
}

/**
 * Inspect: the conductor below calls up (his transcript's trapdoor variant). With a follower out
 * he only says "Ahoy up there! You'd better pick up your follower before you come down here and
 * ride the minecart." (the transcript's follower variant).
 */
function inspectTrapdoor({ player, objectId }) {
  if (objectId !== Common.ids.locs.trapdoor) return false;
  if (riding(player)) return true;
  interrupt({ player });
  if (hasFollower(player)) {
    Common.api.emitCustomEvent("npc-dialogue:start", { player, npcId: Common.ids.npcs.trapdoor, variant: TRAPDOOR_FOLLOWER_VARIANT, exact: true, handled: false });
    return true;
  }
  const start = { player, npcId: Common.ids.npcs.trapdoor, variant: TRAPDOOR_VARIANT, exact: true, handled: false };
  const question = {
    start, from: tileOf(player), shutdowns, serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.(),
    generation: player.getMovementQueue().getBlockMovementGeneration(), opens: player.getInterfaceOpens?.(),
  };
  start.beforeSelect = () => {
    if (currentQuestion(player, question)) return true;
    if (trapdoorAsked.get(player) === question) interrupt({ player });
    return false;
  };
  Common.api.emitCustomEvent("npc-dialogue:start", start);
  if (start.handled) {
    question.owner = player.getPacketSender().getChatboxOwner?.();
    trapdoorAsked.set(player, question);
    Common.later(1, () => watchQuestion(player, question));
  }
  return true;
}

function travelTrapdoor({ player, objectId }) {
  if (objectId !== Common.ids.locs.trapdoor) return false;
  if (riding(player)) return true;
  if (hasFollower(player)) return inspectTrapdoor({ player, objectId });
  if (startedGiantDwarf(player)) arrive(player);
  return true;
}

function watchQuestion(player, question) {
  if (trapdoorAsked.get(player) !== question) return;
  if (player.getPacketSender().getChatboxOwner?.() !== question.owner || !currentQuestion(player, question)) {
    interrupt({ player });
    return;
  }
  if (!question.checked) {
    question.checked = true;
    question.release = Common.holdBusy(player);
  }
  Common.later(1, () => watchQuestion(player, question));
}

function currentQuestion(player, question) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  return trapdoorAsked.get(player) === question && shutdowns === question.shutdowns
    && canBoard(player) && !hasFollower(player) && byTrapdoor(player) && !sender.hasInputPrompt?.()
    && player.getForceMovementGeneration?.() === question.force
    && !movement.size?.() && movement.getBlockMovementGeneration() === question.generation
    && player.getTeleportSerial?.() === question.serial && player.getTeleportStarts?.() === question.starts
    && player.getInterfaceOpens?.() === question.opens && question.from.equals(player.getLocation());
}

function onChoice({ player, npcId, option }) {
  const question = trapdoorAsked.get(player);
  if (npcId !== Common.ids.npcs.trapdoor || !question) return;
  if (option !== TRAPDOOR_YES || !currentQuestion(player, question)) forgetQuestion(player);
  else question.accepted = true;
}

function finalLine(request) {
  const { player, npcId, step } = request;
  const question = trapdoorAsked.get(player);
  if (npcId === Common.ids.npcs.trapdoor && request.playing?.variant === TRAPDOOR_VARIANT && step?.npc) {
    request.expression = HAPPY_CONDUCTOR;
  }
  if (!question?.accepted || npcId !== Common.ids.npcs.trapdoor || step?.player !== TRAPDOOR_YES) return;
  request.expression = HAPPY_REPLY;
  request.after = () => {
    if (!currentQuestion(player, question)) return;
    trapdoorAsked.delete(player);
    if (!maySetOff(player, question) || !startedGiantDwarf(player) || !arrive(player, null, question)) question.release?.();
  };
}

function forgetQuestion(player) {
  const question = trapdoorAsked.get(player);
  trapdoorAsked.delete(player);
  question?.release?.();
}

function interrupt({ player }) {
  const question = trapdoorAsked.get(player);
  if (!question) return;
  forgetQuestion(player);
  question.start.cancel?.();
}

function questionStep(notice) {
  if (notice.npcId === Common.ids.npcs.trapdoor && notice.playing?.variant === TRAPDOOR_VARIANT) {
    notice.onPresented = Common.rememberChat;
  }
}

// Core already checked any current MultiChatboxPrompt. Native options lack mount metadata on resume.
function retiredOption(event) {
  if (event.groupId === 219 && Common.retiredReply(event)) event.handled = true;
}

function input(event) {
  const type = event.packet?.type;
  if (type === "dialogue_continue" || type === "widget_action") {
    const group = event.packet.widgetId >>> 16;
    if (group !== 231 && group !== 217) return;
    if (Common.retiredReply(event)) event.handled = true;
    else reply(event);
    return;
  }
  if (!trapdoorAsked.has(event.player)) return;
  if (type === "move" || type === "interface_close"
      || ((type === "dialogue_amount" || type === "dialogue_input") && event.player.getPacketSender().hasInputPrompt())) interrupt(event);
}

function covered({ player, targetUid, type }) {
  const question = trapdoorAsked.get(player);
  if (!question || (targetUid !== CHAT && type !== 0 && type !== 3)) return;
  // A direct mount can cover the logical chatbox without adopting its owner.
  if (targetUid === CHAT) forgetQuestion(player);
  else interrupt({ player });
}

function cleared(event) {
  if (event.reason === "interface") interrupt(event);
}

function reply(event) {
  const { player } = event, question = trapdoorAsked.get(player);
  if (!question) return;
  const sender = player.getPacketSender(), chat = sender.getSubInterfaceAt(CHAT);
  if (question.owner !== sender.getChatboxOwner() || chat?.groupId !== (event.packet.widgetId >>> 16)) return;
  if ("clickedMount" in event && chat !== event.clickedMount) {
    event.handled = true;
    return;
  }
  if (!currentQuestion(player, question)) {
    event.handled = true;
    interrupt(event);
  }
}

function byTrapdoor(player) {
  const [x, y] = Common.data.trapdoor;
  const at = player.getLocation();
  return at.getZ() === 0 && Math.abs(at.getX() - x) <= TRAPDOOR_REACH && Math.abs(at.getY() - y) <= TRAPDOOR_REACH;
}

/** The station's carts, for everyone (the map has none). */
function placeCarts() {
  const { ObjectManager } = Common.core;
  placedCarts = Common.data.hubCarts.map((at) => cartAt(at));
  for (const cart of placedCarts) ObjectManager.register(cart, true);
}

function logout({ player }) {
  forgetQuestion(player);
  rides.get(player)?.fastForward(true);
}

/** A server stop saves the riders without a logout: they finish the ride first, free to play on if it is called off. */
function finishEveryRide() {
  shutdowns++;
  for (const player of trapdoorAsked.keys()) interrupt({ player });
  for (const ride of [...rides.values()]) ride.fastForward();
}

/** "persistence:snapshot": only the save, so the ride goes on, and a death where the rider fell if the stop is called off. */
function savedBesideRails({ player, save }) {
  if (onRails.has(player)) save.setPosition(onRails.get(player).clone());
}

function deathOver({ player }) {
  onRails.delete(player);
}

function attach(api) {
  api.onServerStartup(placeCarts);
  api.onServerShutdown(finishEveryRide);
  api.onCustomEvent("persistence:snapshot", savedBesideRails);
  api.onCustomEvent("player:respawned", deathOver);
  api.onCustomEvent("player:death-failed", deathOver);
  api.onObjectInteraction("Train cart", { Ride: rideCart });
  api.onObjectInteraction("Trapdoor", { Inspect: inspectTrapdoor, Travel: travelTrapdoor });
  api.onCustomEvent("npc-dialogue:choice", onChoice);
  api.onCustomEvent("npc-dialogue:line", finalLine);
  api.onCustomEvent("npc-dialogue:line", questionStep);
  api.onCustomEvent("npc-dialogue:menu", questionStep);
  api.onInterfaceActionClick(retiredOption);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:opened", covered);
  api.onCustomEvent("player:interaction-cleared", cleared);
  // World announces removal before other disconnect hooks can tear down the display.
  api.onCustomEvent("player:leaving-world", logout);
  api.onPlayerLogout(logout);
}

module.exports = {
  attach, rideCart, inspectTrapdoor, travelTrapdoor, onChoice, finalLine, arrive, depart, riding, placeCarts, logout, hideWorn,
  get placedCarts() { return placedCarts; },
};
