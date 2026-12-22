/**
 * Vigroy and Hajedy's Shilo Village cart system.
 *
 * The carts (2230 south of Brimhaven's dock, 2265 west of Shilo's bank) have Board and Pay-fare.
 * Board plays the driver's transcript (npc-dialogues.json "Hajedy"/"Vigroy"), whose "[amount]"
 * is the Wiki's 10-200 coin fare: about 5% of the coins carried, so `max(10, min(200, 5%))`.
 * Pay-fare skips the talk for the Wiki's flat 200 coins. Both are free after the elite Karamja
 * Diary. The landings are the ones the cart path-finds to: 2834,2951 from Brimhaven and
 * 2776,3214 from Shilo.
 *
 * A Pay-fare ride on live: the fare line and the fade out, the landing two ticks later, then the
 * "tired" line and the fade in, and the overlay closed two ticks after that. Both lines are spam.
 * The fade in has no fixed delay on live: it waits for the client's map to load, mostly for two ticks
 * after the landing. This server isn't told when the map has loaded (the gateway drops
 * MAP_BUILD_COMPLETE), so ours is always those two, and a slow client sees the fade lift early.
 * The 14 paid rides recorded on normal worlds, by landing tick and the ticks to the fade in:
 *   +2: f673928b t2565, 02057ab8 t9253, face14df t3338, 189a3dd8 t3534, e7f12737 t353,
 *       759e19c9 t1758, fc1f7ab9 t340, 7f3bb30e t6185
 *   +3: 189a3dd8 t3981 and t4304, e3c9417b t337 and t1952
 *   +5: e20d3f86 t981, rsprox 242/930036 t5876
 * The one recorded free ride (243/950004 t948) and the rides in Leagues took one tick. All 14 are
 * Hajedy's; Vigroy's ride is taken to be the same.
 *
 * OSRS Wiki: Shilo Village cart system, Travel cart, Hajedy.
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

// NpcIdentifiers.HAJEDY (5356) and .VIGROY (5357).
const DRIVERS = new Map([
  [5356, { name: "Hajedy", destination: "Shilo Village", to: [2834, 2951, 0],
    before: "standard-dialogue-before-shilo-village",
    normal: "standard-dialogue-after-shilo-village-if-the-player-hasn-t-completed-the-elite-karamja-diary",
    elite: "standard-dialogue-after-shilo-village-if-the-player-has-completed-the-elite-karamja-diary" }],
  [5357, { name: "Vigroy", destination: "Brimhaven", to: [2776, 3214, 0],
    before: "talking-to-vigroy-before-completing-shilo-village",
    normal: "standard-dialogue-if-the-player-hasn-t-completed-the-elite-karamja-diary",
    elite: "standard-dialogue-if-the-player-has-completed-the-elite-karamja-diary" }],
]);
/** Cart loc -> the driver who runs it. */
// Travel cart locs 2230 (Brimhaven) and 2265 (Shilo), yarn dump:loc.
const CARTS = new Map([[2230, 5356], [2265, 5357]]);
const BASE_FARE = 200;
const MIN_FARE = 10;
const MAX_FARE = 200;
const FARE_PERCENT = 0.05;
/**
 * Pay-fare: from the fade out to the landing, to the fade in, and to the overlay's close. The middle
 * one is live's usual wait: live waits for the client's map to load (see the header).
 */
const RIDE_STEP_TICKS = 2;
const TIRED_LINE = "You feel tired from the journey, but at least you didn't have to walk all that distance.";

let core;
let api;
/** Each conversation's quoted fare, so the line, the guards and the payment agree. */
const fares = new WeakMap();

const inventoryOf = (player) => player.getInventory();
const coinsOf = (player) => inventoryOf(player).getAmount(core.ItemIdentifiers.COINS);

function eliteFree(player) {
  const request = { player, diary: "karamja", tier: "elite", complete: null };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function questDone(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** The Wiki's variable fare: about 5% of the coins carried, clamped to 10..200. */
function fareFor(player) {
  if (eliteFree(player)) return 0;
  return Math.min(MAX_FARE, Math.max(MIN_FARE, Math.floor(coinsOf(player) * FARE_PERCENT)));
}

function quotedFare(player, driver) {
  if (!fares.has(player)) fares.set(player, { driver, amount: fareFor(player) });
  return fares.get(player);
}

function driverOfNpc(definition) {
  const name = definition?.getName?.();
  for (const [id, driver] of DRIVERS) if (driver.name === name) return { id, ...driver };
  return null;
}

function driverOfCart(objectId) {
  const id = CARTS.get(objectId);
  return id == null ? null : { id, ...DRIVERS.get(id) };
}

function selectVariant({ player, definition }) {
  const driver = driverOfNpc(definition);
  if (!driver) return null;
  if (!questDone(player, "shilo_village")) {
    fares.delete(player);
    return driver.before;
  }
  const amount = fareFor(player);
  fares.set(player, { driver, amount });
  return amount === 0 ? driver.elite : driver.normal;
}

function answerCondition({ player, definition, text }) {
  const driver = driverOfNpc(definition);
  if (!driver) return null;
  if (text === "If the player has enough coins:") return coinsOf(player) >= quotedFare(player, driver).amount;
  if (text === "If the player doesn't have enough coins:") return coinsOf(player) < quotedFare(player, driver).amount;
  return null;
}

/** The transcript's "[amount]" fare, in the driver's line. */
function fillLine(event) {
  const { player, definition } = event;
  const driver = driverOfNpc(definition);
  if (!driver || typeof event.text !== "string" || !event.text.includes("[amount]")) return;
  event.text = event.text.replace("[amount]", String(quotedFare(player, driver).amount));
}

/** Takes the fare. False, with nothing taken, for a player who can't use the carts or can't pay. */
function takeFare(player, amount) {
  if (!questDone(player, "shilo_village")) {
    player.sendMessage("You must complete Shilo Village before using the cart service.");
    return false;
  }
  if (amount > 0) {
    const inventory = inventoryOf(player);
    if (inventory.getAmount(core.ItemIdentifiers.COINS) < amount) return false;
    inventory.deleteNumber(core.ItemIdentifiers.COINS, amount);
    inventory.refreshItems?.();
  }
  return true;
}

function arrived(player, driver) {
  api.emitCustomEvent("shilo-cart:arrived", { player, from: driver.name, to: driver.destination });
}

/** The dialogue's ride: free after the elite diary, else the quoted fare. A refused fare never moves the player. */
function ride(player, driver, amount) {
  if (!takeFare(player, amount)) return false;
  player.moveTo(new core.Location(...driver.to));
  arrived(player, driver);
  return true;
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

/** Closes the fade once the screen is back, unless another ride (which closes its own) has begun. */
function closeFadeLater(player) {
  const task = new core.Task(RIDE_STEP_TICKS, false);
  task.execute = () => {
    task.stop();
    if (player.isRegistered() && !ObstacleRunner.isBusy(player)) ObstacleRunner.closeFade(player);
  };
  core.TaskManager.submit(task);
}

/** Pay-fare: the flat 200, or free after the elite diary, and the ride behind a fade. */
function payFare(player, driver) {
  if (ObstacleRunner.isBusy(player)) return false;
  const amount = eliteFree(player) ? 0 : BASE_FARE;
  if (!takeFare(player, amount)) return false;
  if (amount > 0) spam(player, `You pay ${amount} coins to ${driver.name}.`);
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    arrived(player, driver);
  };
  ObstacleRunner.sendFade(player, true);
  ObstacleRunner.run({ player }, [
    { wait: RIDE_STEP_TICKS },
    { tele: driver.to },
    { run: land },
    { wait: RIDE_STEP_TICKS },
    { run: () => spam(player, TIRED_LINE) },
    { run: () => ObstacleRunner.sendFade(player, false) },
  ], {
    busyVarbit: true,
    onFinish: (completed) => {
      if (!completed) {
        ObstacleRunner.closeFade(player);
        return;
      }
      land(); // a logout on the way skips the steps and lands the player
      closeFadeLater(player);
    },
  });
  return true;
}

/** Both drivers' transcripts ride from their "The player is transported to ..." action step. */
function dialogueAction(event) {
  const { player, definition, text } = event;
  const driver = driverOfNpc(definition);
  if (!driver) return;
  if (text === `The player is transported to ${driver.destination}`) {
    ride(player, driver, quotedFare(player, driver).amount);
  }
}

function boardCart(event) {
  const driver = driverOfCart(event.objectId);
  if (!driver) return false;
  api.emitCustomEvent("npc-dialogue:start", { player: event.player, npcId: driver.id, handled: false });
  return true;
}

function payFareCart(event) {
  const driver = driverOfCart(event.objectId);
  if (!driver) return false;
  payFare(event.player, driver);
  return true;
}

function payFareNpc(event) {
  const driver = driverOfNpc(event.definition);
  if (!driver) return false;
  payFare(event.player, driver);
  return true;
}

module.exports = {
  name: "ShiloCart",
  description: "Shilo Village carts: board with Hajedy or Vigroy, or Pay-fare, between Brimhaven and Shilo Village, free after the elite Karamja Diary.",
  members: true,
  _test: { DRIVERS, CARTS, fareFor, selectVariant, answerCondition, fillLine, ride, payFare, boardCart, payFareCart, payFareNpc, dialogueAction },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    ObstacleRunner.init(api);
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", fillLine);
    api.onCustomEvent("npc-dialogue:action", dialogueAction);
    api.onObjectInteraction("Travel cart", { Board: boardCart, "Pay-fare": payFareCart });
    for (const name of ["Hajedy", "Vigroy"]) api.onNpcInteraction(name, { "Pay-fare": payFareNpc });
  },
};
