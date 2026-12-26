/**
 * A Tail of Two Cats: the catspeak amulet(e)'s locator, interface 48 `bob_locator_amulet`.
 *
 * Wiki (Catspeak amulet(e)): the amulet's "Open" (or "Locate" if equipped) "will open a compass-like interface in the shape
 * of a cat, and turn the compass clockwise or anti-clockwise by clicking on the whiskers until the eyes are lit and the
 * cat's mouth starts moving"; after Dragon Slayer II, "opening the amulet simply results in the message, 'You look at the
 * amulet and take a moment to remember your fallen friend.'" Wiki (A Tail of Two Cats): "when facing north, click the left
 * or right whiskers to control the interface and point it in the right direction."
 *
 * Cache (rev 243): 48:1 bob_locator_nose_lights, with a seq for each heading (bob_locator_nose_north 2676, clockwise to
 * bob_locator_nose_northwest 2683); 48:2 and 48:3 the eyes and 48:4 the mouth, animated by bob_locator_eyes (2684); 48:5
 * "Turn anti-clockwise" and 48:6 "Turn clockwise" (IF1 buttons).
 *
 * Ours, as no recording shows the interface: it opens facing north; Bob's heading is the nearest of the eight to the line
 * from the player to him (any heading on his tile); the eyes and mouth play bob_locator_eyes while the nose points his way
 * and are still otherwise, checked again each tick while the compass is open, so they follow him as he walks; with no
 * Bob to find nothing lights. The pressed-whisker models (48:7/48:8, shown by IF1 `if1` = 1/2) are not sent.
 */
const GROUP = 48;
const uid = (component) => (GROUP << 16) | component;
const NOSE = uid(1);
const LIT = [uid(2), uid(3), uid(4)]; // right eye, left eye, mouth
const ANTICLOCKWISE_BUTTON = uid(5);
const CLOCKWISE_BUTTON = uid(6);
/** bob_locator_nose_north .. bob_locator_nose_northwest, clockwise from north. */
const NOSE_SEQS = Object.freeze([2676, 2677, 2678, 2679, 2680, 2681, 2682, 2683]);
const EYES_SEQ = 2684; // bob_locator_eyes
const STILL = -1;
const HEADINGS = NOSE_SEQS.length;
const REMEMBER_MESSAGE = "You look at the amulet and take a moment to remember your fallen friend.";

/** The heading (0 north, clockwise) nearest the line from `from` to `to`, or null on the same tile. */
function headingTo(from, to) {
  const dx = to.getX() - from.getX();
  const dy = to.getY() - from.getY();
  if (dx === 0 && dy === 0) return null;
  const sector = Math.round(Math.atan2(dx, dy) / (2 * Math.PI / HEADINGS));
  return ((sector % HEADINGS) + HEADINGS) % HEADINGS;
}

/**
 * `findBob(player)`: the Bob the amulet points at, or null. `remembers(player)`: Dragon Slayer II is done, and the
 * amulet only brings back memories.
 */
function createLocator(api, { findBob, remembers }) {
  /** Player -> the open locator's { heading, lit }. Closing it any way removes the entry. */
  const open = new Map();

  function isLit(player, state) {
    const bob = findBob(player);
    if (!bob) return false;
    const toBob = headingTo(player.getLocation(), bob.getLocation());
    return toBob === null || toBob === state.heading;
  }

  function sendEyes(player, lit) {
    const sender = player.getPacketSender();
    for (const component of LIT) sender.sendInterfaceAnimation(component, lit ? EYES_SEQ : STILL);
  }

  function render(player, state) {
    player.getPacketSender().sendInterfaceAnimation(NOSE, NOSE_SEQS[state.heading]);
    state.lit = isLit(player, state);
    sendEyes(player, state.lit);
  }

  /** Every tick: an open compass whose eyes no longer match where Bob is gets them changed. */
  function refresh() {
    for (const [player, state] of open) {
      if (!player.isRegistered?.() || player.getInterfaceId?.() !== GROUP) {
        open.delete(player);
        continue;
      }
      const lit = isLit(player, state);
      if (lit === state.lit) continue;
      state.lit = lit;
      sendEyes(player, lit);
    }
  }

  function locate({ player }) {
    if (remembers(player)) {
      player.sendMessage(REMEMBER_MESSAGE);
      return true;
    }
    const state = { heading: 0, lit: false };
    player.getPacketSender().sendInterface(GROUP);
    open.set(player, state);
    render(player, state);
    return true;
  }

  function turn({ player, buttonId }) {
    const state = open.get(player);
    if (!state || player.getInterfaceId?.() !== GROUP) return false;
    const step = buttonId === CLOCKWISE_BUTTON ? 1 : -1;
    state.heading = (state.heading + step + HEADINGS) % HEADINGS;
    render(player, state);
    return true;
  }

  /** Closing it any way (the X, a walk, a logout) drops the heading: it opens facing north again. */
  function closed({ player, interfaceId }) {
    if (interfaceId === GROUP || interfaceId === undefined) open.delete(player);
  }

  return { locate, turn, closed, refresh, buttons: [ANTICLOCKWISE_BUTTON, CLOCKWISE_BUTTON] };
}

module.exports = { createLocator, _test: { headingTo, GROUP, NOSE, LIT, NOSE_SEQS, EYES_SEQ, ANTICLOCKWISE_BUTTON, CLOCKWISE_BUTTON, REMEMBER_MESSAGE } };
