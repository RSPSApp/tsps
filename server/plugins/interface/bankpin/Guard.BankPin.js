/**
 * What else the PIN locks (Wiki: Bank_PIN, "Situations requiring a PIN"). A plugin about to open
 * something the PIN protects emits "bank-pin:guard" { player, feature, resume, delay? } and stops
 * when the request comes back `locked`. With a PIN this session hasn't entered, the keypad opens
 * under the feature's title (bank-pin.json `guardTitles`, else the bank's); the right PIN unlocks
 * the session (the bank too), says "You have correctly entered your PIN." and runs `resume()`
 * `delay` ticks later (default 1; 0 runs it at once, as the collection box does). With no PIN, or
 * once entered, nothing happens - but while a first PIN is coming, the features in bank-pin.json
 * `pendingFeatures` ask whether it was wanted, as the bank does, and a yes runs `resume()` at once.
 *
 * The point shops the Wiki lists (bank-pin.json `guardShops`) are guarded through the shop hook
 * instead, and reopened through ShopManager.
 *
 * Recorded (rsprox 3250): the Grand Exchange clerk's Exchange opens the keypad titled "Grand
 * Exchange", with "I don't know it.", and the right PIN opens the offers screen.
 */
const Common = require("./Common.BankPin");
const Keypad = require("./Keypad.BankPin");

/** Shared by the bank's own lock (Settings) and this one. */
let forgotten = null;
let askPending = null;

function guard(request) {
  const { player } = request;
  if (!player || request.locked) return;
  Common.settle(player);
  const proceed = () => {
    const again = { ...request, locked: false };
    guard(again);
    if (!again.locked) request.resume?.();
  };
  if (Common.data.pendingFeatures.includes(request.feature) && askPending?.(player, proceed)) {
    request.locked = true;
    return;
  }
  if (!Common.hasPin(player) || Common.isUnlocked(player)) return;
  request.locked = true;
  const title = Common.data.guardTitles[request.feature] ?? Common.data.keypad.bankTitle;
  Keypad.show(player, title, (pin) => {
    if (!Keypad.check(player, pin)) return;
    Common.unlock(player);
    player.sendMessage(Common.data.messages.correct);
    player.getPacketSender().sendSoundEffect(Keypad.CORRECT_SOUND, 1, 0);
    if (typeof request.resume !== "function") return;
    const delay = Number.isInteger(request.delay) && request.delay >= 0 ? request.delay : 1;
    if (delay === 0) request.resume();
    else Common.later(player, delay, request.resume);
  }, { onForgotten: forgotten ? () => forgotten(player) : null });
}

/** onCanShop: a guarded shop asks for a locked PIN first. */
function canShop(event) {
  const { player, shopId } = event;
  const feature = Common.data.guardShops[shopId];
  if (!feature) return;
  const request = { player, feature, resume: () => Common.core.ShopManager.open(player, shopId) };
  guard(request);
  if (request.locked) event.allow = false;
}

function attach(api, { onForgotten, onPending } = {}) {
  forgotten = onForgotten ?? null;
  askPending = onPending ?? null;
  api.onCustomEvent("bank-pin:guard", guard);
  api.onCanShop(canShop);
}

module.exports = { attach, guard, canShop };
