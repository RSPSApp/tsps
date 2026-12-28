"use strict";

// Trail coordinates/varbits adapted from GregHib/void (BSD-3-Clause).
// See Tracking.LICENSE. Trail generation and handlers are local implementations.
const data = require("../data/tracking-data.json");
const { H, ANIM, requireLevel, nearby, exchange, catchExchange, xp, begin, roll, distance } = require("./Context.Hunter");
const trails = new Map();
const ATTRIBUTE = "hunter.pursuit-charges";

/**
 * The polar kebbit's lines, animation and sounds, from rsprox 75 (rev 227, a Leagues V world, ticks 14704-14805): the
 * catch comes in the tick the click is handled, with everything at once. No recording of the other four was found:
 * their lines, the shared animation and the two ticks are ours.
 */
const POLAR = Object.freeze({
  start: "Closer inspection reveals tracks leading away from the burrow.",
  nothing: "Nothing seems to be out of place here.",
  // One message with a line break there; two here.
  tunnel: ["You can just make out some tracks leading into the tunnel.", "Maybe they come out again somewhere nearby."],
  found: "It looks like there might be something hiding under this snowdrift.",
  caught: "You manage to noose a polar kebbit that is hiding in the snowdrift.",
  scared: "As you kick randomly, a creature scrabbles out from the snowdrift and runs off.",
  animation: 5256, // hunting_noose_polar
  ticks: 0,
  sounds: [2566, 2637], // unarmed_punch, hunting_noose
});
const OTHERS = Object.freeze({
  start: "You discover tracks. Search along the trail to follow them.",
  nothing: "You find no new tracks here.",
  tunnel: ["You find more tracks."],
  found: "Something is moving here. Use your noose wand to catch it.",
  caught: null,
  scared: "As you kick randomly, a creature scrabbles out and runs off.",
  animation: ANIM.NOOSE,
  ticks: 2,
  sounds: [],
});
const MORE_TRACKS = "You find more tracks.";
const WAND_HINT = "Maybe you would be better off using a noose wand.";
const SCARED_SOUNDS = [2700, 2648]; // longbow, hunting_smokepuff_escape
const feedback = (kebbit) => kebbit === "polar_kebbit" ? POLAR : OTHERS;

function tile(location) { return [location.getX(), location.getY(), location.getZ()]; }
function same(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
function near(a, b, range) { return a[2] === b[2] && Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= range; }

function initialize() {
  for (const segment of data.segments) {
    if (!H.core.CacheDefinitions.getVarbit(segment.varbit)) throw new Error(`Missing Hunter trail varbit ${segment.varbit}`);
  }
}

function clear({ player }) {
  const state = trails.get(player);
  if (!state) return;
  for (const segment of state.path) player.getPacketSender().sendVarbit(segment.varbit, 0);
  trails.delete(player);
}

function generate(first) {
  const def = data.creatures[first.kebbit];
  const original = data.segments.filter(s => s.kebbit === first.kebbit && (!s.burrow || first.kebbit === "polar_kebbit"));
  const pool = original.concat(original.map(s => ({ ...s, start: s.end, end: s.start, inverted: !s.inverted, burrow: false })));
  const path = [first];
  let finalPath = def.finals.some(f => same(f, first.end)) ? path.slice() : null;
  for (let i = 0; i < 12; i++) {
    const previous = path[path.length - 1];
    const possible = pool.filter(s => !path.some(p => p.varbit === s.varbit)
      && (previous.tunnel ? s.tunnel && near(s.start, previous.end, 5) && !same(s.start, previous.end) : same(s.start, previous.end)));
    if (!possible.length) break;
    path.push(possible[roll(0, possible.length - 1)]);
    if (def.finals.some(f => same(f, path[path.length - 1].end))) {
      finalPath = path.slice();
      if (path.length >= def.limit + 1) break;
    }
  }
  return finalPath;
}

function inspect({ player, object, definition }) {
  const position = tile(object.getLocation());
  const name = definition?.getName() ?? object.getDefinition().getName();
  // A polar kebbit's trail starts at a hole (19640, 19641: Wiki, Hole (Hunter)), every other creature's at a burrow.
  if (name === "Burrow" || name === "Hole") {
    const starts = data.segments.filter(s => s.burrow && near(s.start, position, 2));
    if (!starts.length) return false;
    if (!nearby(player, object) || !requireLevel(player, data.creatures[starts[0].kebbit].level)) return true;
    clear({ player });
    let path = null;
    for (let i = 0; i < 10 && !path; i++) path = generate(starts[roll(0, starts.length - 1)]);
    if (!path) { player.sendMessage("You find no tracks here."); return true; }
    trails.set(player, { path, step: 0, area: player.getPrivateArea(), origin: object.getLocation().clone(), due: H.tick + 300 });
    H.players.add(player);
    player.getPacketSender().sendVarbit(path[0].varbit, path[0].inverted ? 5 : 4);
    pursuit(player, trails.get(player));
    player.sendMessage(feedback(starts[0].kebbit).start);
    return true;
  }
  const state = trails.get(player);
  if (!state || !nearby(player, object)) return false;
  pursuit(player, state);
  // The visible tracks lead to the object at the current segment's end; searching it reveals the next one.
  const current = state.path[state.step], next = state.path[state.step + 1], lines = feedback(current.kebbit);
  if (!same(current.trigger ?? current.end, position) && !same(current.end, position)) {
    player.sendMessage(lines.nothing);
  } else if (next) {
    state.step++;
    state.due = H.tick + 300;
    player.getPacketSender().sendVarbit(next.varbit, next.inverted ? 5 : 4);
    for (const line of current.tunnel ? lines.tunnel : [MORE_TRACKS]) player.sendMessage(line);
  } else if (lines === POLAR && !same(current.end, position)) player.sendMessage(MORE_TRACKS); // A log: the drift is further on.
  else player.sendMessage(lines.found);
  return true;
}

const wieldsWand = (player) => player.getEquipment().get(H.core.Equipment.WEAPON_SLOT)?.getId() === H.core.ItemIdentifiers.NOOSE_WAND;

function playSounds(player, sounds) {
  for (const id of sounds) player.getPacketSender().sendSound(id, 1, 0);
}

/**
 * "The player must equip the wand to catch it; without the noose wand, a Kebbit will simply be scared off" (Wiki, Noose
 * wand). In rsprox 75 at tick 14749 the wand was in the pack: the trail ended there.
 */
function scare(player, lines) {
  clear({ player });
  player.performAnimation(new H.core.Animation(ANIM.KICK));
  player.sendMessage(lines.scared);
  player.sendMessage(WAND_HINT);
  playSounds(player, SCARED_SOUNDS);
}

function catchPrey({ player, object }) {
  const state = trails.get(player);
  if (!state) return false;
  if (!nearby(player, object)) return true;
  const last = state.path[state.path.length - 1];
  if (state.step !== state.path.length - 1 || !same(last.end, tile(object.getLocation()))) { player.sendMessage("You fail to find the creature here."); return true; }
  const def = data.creatures[last.kebbit], rewards = def.loot.map(key => [H.core.ItemIdentifiers[key], 1]);
  if (!requireLevel(player, def.level)) return true;
  const lines = feedback(last.kebbit);
  if (!wieldsWand(player)) { scare(player, lines); return true; }
  if (!catchExchange(player, [], rewards, false)) { player.getInventory().full(); return true; }
  begin(player, lines.ticks, lines.animation, () => {
    if (trails.get(player) !== state || !requireLevel(player, def.level) || !wieldsWand(player) || !catchExchange(player, [], rewards)) return;
    clear({ player }); xp(player, def.xp, "tracking", H.core.NpcIdentifiers[last.kebbit.toUpperCase()], { creature: last.kebbit.toUpperCase() });
    player.sendMessage(lines.caught ?? `You catch a ${last.kebbit.replaceAll("_", " ")}!`);
    playSounds(player, lines.sounds);
  }, null, { reset: lines.ticks > 0 }); // A catch in one tick would lose its animation to the reset.
  return true;
}

function charges(player) { const n = Number(player.getAttribute(ATTRIBUTE)); return Number.isInteger(n) && n > 0 && n <= 10 ? n : 10; }
function pursuit(player, state) {
  if (state.revealed || player.getEquipment().get(H.core.Equipment.RING_SLOT).getId() !== H.core.ItemIdentifiers.RING_OF_PURSUIT) return;
  state.revealed = true; state.step = state.path.length - 1;
  for (const segment of state.path) player.getPacketSender().sendVarbit(segment.varbit, segment.inverted ? 5 : 4);
  const left = charges(player) - 1;
  player.setAttribute(ATTRIBUTE, left || 10);
  if (!left) { player.getEquipment().set(H.core.Equipment.RING_SLOT, new H.core.Item(-1, 0)); player.getEquipment().refreshItems(); player.getUpdateFlag().flag(H.core.Flag.APPEARANCE); player.sendMessage("Your ring of pursuit crumbles to dust."); }
  else player.sendMessage(`Your ring reveals the entire trail. It has ${left} charges remaining.`);
}
function checkRing({ player }) { player.sendMessage(`Your ring of pursuit has ${charges(player)} charges remaining.`); return true; }
function breakRing({ player, itemId }) {
  if (exchange(player, [[itemId, 1]], [])) { player.setAttribute(ATTRIBUTE, 10); player.sendMessage("You break the ring of pursuit."); }
  return true;
}
function process() {
  for (const [player, state] of trails) if (H.tick >= state.due || state.area !== player.getPrivateArea() || distance(state.origin, player.getLocation()) > 64) clear({ player });
}

module.exports = { ATTRIBUTE, checkRing, breakRing, charges, initialize, inspect, catchPrey, clear, process, generate, data };
