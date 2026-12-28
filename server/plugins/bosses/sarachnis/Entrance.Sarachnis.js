/**
 * Getting to Sarachnis, in the Forthos Dungeon (docs/sarachnis.md):
 * - the dungeon webs (733) and the web before the tomb (34898 "Web", Slash/Peek): with
 *   Aranea boots the player wades through (11511 with the forced step, as captured);
 *   otherwise a slash weapon or knife slashes a way through (Wiki), or the way is refused;
 * - Peek on the tomb web counts the room in a game message (captured for none and one);
 * - the Thick Web (34858): from outside, Enter-crypt asks (public or rented), Quick-enter
 *   crawls in with a message over two ticks (captured), Fight-privately rents at once;
 *   from inside the tomb every option on it just walks back out (inferred: live's own exit
 *   is the separate 34859 face).
 *   The way out (34859, Exit/Quick-Exit) steps back outside to (1842, 9913).
 * - a rented instance (Wiki: 25k from the bank, 12.5k with the hard Combat Achievement
 *   tier done) is a private lair with its own Sarachnis until the player leaves or logs out.
 */
const Common = require("./Common.Sarachnis");
const Lair = require("./Lair.Sarachnis");
const { died } = require("../../world/Landing");

const COINS = 995;
/** The chatbox busy flag live raises while the player crawls through the web (rsprox 3932). */
const BUSY_VARBIT = 12393;
/** Ticks from the crawl to the step inside (rsprox 3932). */
const ENTER_TICKS = 2;
const ENTER_MESSAGE = "You enter deeper into the ancient burial crypt.";
/** Players part-way through the public crawl, so a second click doesn't start another. */
const entering = new WeakSet();
const THICK_WEB = "Thick Web";
const WEB = "Web";

let api = null;
let core = null;

function isPeekWeb(event) {
  return event.objectId === Common.PEEK_WEB_ID;
}

function isDungeonWeb(event) {
  if (event.objectId !== Common.DUNGEON_WEB_ID) return false;
  const at = event.location;
  return Common.DUNGEON_WEB_TILES.some(([x, y, z]) => at.x === x && at.y === y && (at.z ?? 0) === (z ?? 0));
}

function isSarachnisWeb(event) {
  return isPeekWeb(event) || isDungeonWeb(event);
}

/**
 * Where the wade leaves the player, as recorded: the one-tile step onto the web's own tile,
 * or for a wall web (type 0-3) the step across its face (face 0-3: west, north, east, south)
 * when the player already stands on it. That second Slash is how the wall is crossed instead
 * of moving to the tile they already occupy, matching the Wilderness wade.
 */
function wadeDestination(event) {
  const { player, object } = event;
  const web = event.location;
  const from = player.getLocation();
  if (from.getX() === web.x && from.getY() === web.y && Number(object?.getType?.() ?? 10) <= 3) {
    const [ex, ey] = [[-1, 0], [0, 1], [1, 0], [0, -1]][object.getFace() & 3];
    return { x: web.x + ex, y: web.y + ey, z: web.z ?? 0 };
  }
  return { x: web.x, y: web.y, z: web.z ?? 0 };
}

/** Step onto the web's tile, or across its face when already on it, with the wade (boots) or cut (tool). */
function passWeb(event, anim) {
  const { player } = event;
  const destination = wadeDestination(event);
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  player.performAnimation(new core.Animation(anim));
  Common.later(1, () => {
    if (!player.isRegistered?.()) return;
    if (!died(player)) player.moveTo(new core.Location(destination.x, destination.y, destination.z));
    movement.setBlockMovement(false);
  });
}

function slashWeb(event) {
  const { player, objectId } = event;
  if (objectId !== Common.PEEK_WEB_ID && objectId !== Common.DUNGEON_WEB_ID) return false;
  if (objectId === Common.DUNGEON_WEB_ID && !isDungeonWeb(event)) return false;
  if (Common.wearsAraneaBoots(player)) {
    passWeb(event, Common.ANIM.wade);
    return true;
  }
  if (Common.hasSlashTool(player)) {
    passWeb(event, Common.ANIM.slash);
    return true;
  }
  player.sendMessage("You need a slash weapon or a knife to get through the dense web.");
  return true;
}

/**
 * A game message, as captured (rsprox 3926-3932): the empty line has no full stop, one
 * player is "one adventurer ... crypt.". Ours: two or more use the digits, as the scrying
 * pool's captured "You see N adventurers in the area." does.
 */
function peekText(count) {
  if (count === 0) return "You listen and hear no adventurers inside the crypt";
  if (count === 1) return "You listen and hear one adventurer inside the crypt.";
  return `You listen and hear ${count} adventurers inside the crypt.`;
}

function peek({ player, objectId }) {
  if (objectId !== Common.PEEK_WEB_ID) return false;
  const count = Lair.lair.getPlayers().filter((other) => Common.inLair(other.getLocation())).length;
  player.sendMessage(peekText(count));
  return true;
}

/**
 * The public way in, as captured (rsprox 3932, ticks 21, 1572 and 5081, all three alike): on
 * arrival a spam line, `busy` set, `human_machette_chop` facing south (face_angle 0) and no
 * sound or fade; two ticks later `busy` clears and the player steps through to (1842, 9911).
 * The step goes through the web itself, so it is a forced move like the wade (normal pathing
 * stops at the web). Ours: live sends it as a one-tile walk; moveTo places the player there.
 * From inside, the web lets out at once (inferred, as before).
 */
function enterPublic(player) {
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  if (Common.inLair(player.getLocation())) {
    player.moveTo(Common.location(Common.OUTSIDE_TILE));
    return;
  }
  if (entering.has(player)) return;
  entering.add(player);
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  sender.sendTypedMessage(core.ChatType.SPAM, ENTER_MESSAGE);
  sender.sendVarbit(BUSY_VARBIT, 1);
  const at = player.getLocation();
  player.setPositionToFace(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  player.performAnimation(new core.Animation(Common.ANIM.enterCrypt));
  Common.later(ENTER_TICKS, () => {
    entering.delete(player);
    movement.setBlockMovement(false);
    if (!player.isRegistered?.()) return;
    sender.sendVarbit(BUSY_VARBIT, 0);
    if (!died(player)) player.moveTo(Common.location(Common.TELEPORT_TILE));
  });
}

function quickEnter({ player, objectId }) {
  if (objectId !== Common.ENTRANCE_ID) return false;
  enterPublic(player);
  return true;
}

function bankCoins(player) {
  let total = 0;
  for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS; tab++) {
    if (tab === core.Bank.BANK_SEARCH_TAB_INDEX) continue;
    total += player.getBank(tab).getAmount(COINS);
  }
  return total;
}

function takeBankFee(player, amount) {
  let left = amount;
  for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS && left > 0; tab++) {
    if (tab === core.Bank.BANK_SEARCH_TAB_INDEX) continue;
    const bank = player.getBank(tab);
    const take = Math.min(bank.getAmount(COINS), left);
    if (take > 0) {
      bank.delete(COINS, take);
      left -= take;
    }
  }
  return left <= 0;
}

/** Wiki: 25k from the bank, 12.5k once the hard Combat Achievement tier is done. */
function instanceFee(player) {
  const hard = player.getPacketSender().getVarbit(Common.HARD_TIER_VARBIT) ?? 0;
  return hard >= 1 ? Common.INSTANCE_DISCOUNTED_FEE : Common.INSTANCE_FEE;
}

function formatCoins(amount) {
  return amount.toLocaleString("en-US");
}

function rentInstance(player) {
  player.getPacketSender().sendInterfaceRemoval();
  if (Common.inLair(player.getLocation())) {
    player.moveTo(Common.location(Common.OUTSIDE_TILE));
    return;
  }
  const fee = instanceFee(player);
  if (bankCoins(player) < fee) {
    player.sendMessage(`You need ${formatCoins(fee)} coins in your bank to rent a private instance.`);
    return;
  }
  if (!takeBankFee(player, fee)) {
    player.sendMessage(`You need ${formatCoins(fee)} coins in your bank to rent a private instance.`);
    return;
  }
  player.sendMessage(`<col=ef1020>${formatCoins(fee)} coins is taken from your bank to rent a private instance.</col>`);
  // Onto the other side first, like the public way in; the instance and its Sarachnis
  // appear in the same tick as the payment, so no logout, death or teleport in between
  // can take the coins without an instance to show for them. The step goes through the
  // web itself, so it is forced.
  player.moveTo(Common.location(Common.TELEPORT_TILE));
  Lair.createInstance(player);
}

function fightPrivately({ player, objectId }) {
  if (objectId !== Common.ENTRANCE_ID) return false;
  rentInstance(player);
  return true;
}

/** Enter-crypt asks first (the question is inferred; only Quick-enter was captured). */
function enterCrypt({ player, objectId }) {
  if (objectId !== Common.ENTRANCE_ID) return false;
  if (Common.inLair(player.getLocation())) {
    enterPublic(player);
    return true;
  }
  const fee = instanceFee(player);
  api.sendMultiChatboxPrompt(
    player,
    "Enter the tomb?",
    "Enter the crypt.", () => enterPublic(player),
    `Rent a private instance. (${formatCoins(fee)} coins)`, () => rentInstance(player),
    "Cancel.", () => player.getPacketSender().sendInterfaceRemoval(),
  );
  return true;
}

function exit({ player, objectId }) {
  if (objectId !== Common.EXIT_ID) return false;
  player.moveTo(Common.location(Common.OUTSIDE_TILE));
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onObjectInteraction(WEB, { Slash: slashWeb, Peek: peek });
  pluginApi.onObjectInteraction(THICK_WEB, {
    "Enter-crypt": enterCrypt,
    "Quick-enter": quickEnter,
    "Fight-privately": fightPrivately,
    Exit: exit,
    "Quick-Exit": exit,
  });
}

module.exports = {
  attach,
  _test: { ENTER_MESSAGE, ENTER_TICKS, BUSY_VARBIT, enterPublic, slashWeb, peek, peekText, quickEnter, enterCrypt, fightPrivately, exit, rentInstance, bankCoins, takeBankFee, instanceFee, passWeb, wadeDestination, isSarachnisWeb },
};
