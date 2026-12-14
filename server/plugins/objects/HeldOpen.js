/**
 * Open locs a key chest is showing for a few ticks, where that loc is also a household chest's (the
 * sinister chest opens as `chestopen`). Chests.plugin must not Shut one: it would leave the household
 * `chestclosed` in the key chest's place. The key chest closes it itself.
 */
const held = new WeakSet();

module.exports = { hold: (object) => void held.add(object), isHeldOpen: (object) => held.has(object) };
