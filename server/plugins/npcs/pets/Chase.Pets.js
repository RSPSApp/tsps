/**
 * A cat follower's Chase: the shout, the leap at the rat, and what comes of it.
 *
 * rsprox captures: the user's Ratcatchers runs (local recordings 1003249 and 1003250, revision 243; 45 chases by a
 * cat and a hellcat, 1003249 ticks 317-487 and 2086-2828, 1003250 ticks 434-848 and 2326-3265) and their hell-rat
 * hunt (RFD-EvilDave, revision 243, ticks 1194-1650 and 2395-3163; 44 chases). From the click:
 *
 * - +0: the player's "Go on puss...kill that rat!" overhead. With no rat in sight nothing but a message.
 * - +1: the cat's "Meeeeeoooowww!" with `cat_attack`.
 * - +2: the rat's "Eek!" with `rat_hit`. A cat with no straight walk to the rat stays: "Your cat cannot get to its
 *   prey." Otherwise it glides onto the rat's tile, 15 cycles a tile, and `cat_pounce` plays as it lands.
 * - +4: "The rat manages to get away!", or the rat is gone, where it stands by then, with what its death brings: a
 *   hell-rat's ashes and spice, the cat's change into a hellcat. (The mansion's quest rats go at +7.)
 * - +7: after a catch, the player's praise overhead, the cat's "MeeeoooooW!" with `kittens_mew`, and the quest's count.
 *
 * A hell-rat is back 5 ticks after it goes (all 81 returns seen, in seven recordings: 243/930083, 232/3216 and others),
 * and a common rat 3 (232/3216 tick 5854, 243/930115 tick 450).
 *
 * From the leap the cat stays where it landed; it turns back to its owner at +7 after a catch and at +8 after an
 * escape. Until then another Chase does nothing at all: no line, no message (RFD-EvilDave ticks 1222, 1460, 1575 and
 * 2426, 7 and 8 ticks after the click of a chase that failed; the soonest next chase is 8 ticks after a catch's click,
 * tick 2927, and 9 after an escape's, tick 1215).
 *
 * The rat is the nearest the cat has a line of sight to (all 45; 1003249 tick 2657 has one five tiles off behind a
 * wall and none "around"). The walk test is the ray from the cat to the rat over the walk flags: it is blocked in all
 * three refusals (1003249 ticks 322 and 2622, 1003250 tick 501) and clear in the other 42.
 *
 * Every tenth catch is counted aloud once: "Well done puss! 10 horrible rodents caught!" (1003249 tick 2640, the
 * cat's tenth) and "Wow, incredible puss! That's 100 rodents caught!" (Wiki, Cat training medal, Trivia, which also
 * names 50). Ours: 50 uses the line of 10, as no source quotes it.
 */
// The first two from the click, `outcome` from the leap, `praise` and `back` from the outcome.
const CHASE_TICKS = Object.freeze({ meow: 1, leap: 2, outcome: 2, praise: 3, back: 4 });
const SIGHT_RANGE = 8;
const CYCLES_PER_TILE = 15;
const SOUNDS = Object.freeze({ cat: 333, rat: 713, mew: 339 }); // cat_attack, rat_hit, kittens_mew
const POUNCE_SEQ = "cat_pounce";
const ROLL_SEQ = "cat_rollingover";
const HAPPY_HEAD = 567; // chathap1

const LINES = Object.freeze({
  go: "Go on puss...kill that rat!",
  meow: "Meeeeeoooowww!",
  eek: "Eek!",
  blocked: "Your cat cannot get to its prey.",
  escaped: "The rat manages to get away!",
  none: "There aren't any vermin around.",
  caught: "Hey well done puss, you got it!",
  proud: "MeeeoooooW!",
  milestone: "Miaooooow!",
});
const MILESTONES = Object.freeze({
  10: "Well done puss! 10 horrible rodents caught!",
  50: "Well done puss! 50 horrible rodents caught!",
  100: "Wow, incredible puss! That's 100 rodents caught!",
});

// The walk flags a line-of-walk ray tests: blocked floor, floor decoration and objects, and the wall it crosses.
const TILE_BLOCKED = 0x40000 | 0x200000 | 0x100;
const EAST = 0x80 | TILE_BLOCKED, WEST = 0x8 | TILE_BLOCKED, NORTH = 0x20 | TILE_BLOCKED, SOUTH = 0x2 | TILE_BLOCKED;

/** Whether a straight walk leads from one tile to the other: OSRS's line of walk, a 16.16 fixed-point ray. */
function lineOfWalk(clipping, from, to) {
  const z = from.getZ();
  if (z !== to.getZ()) return false;
  const dx = to.getX() - from.getX(), dy = to.getY() - from.getY();
  const xLeads = Math.abs(dx) > Math.abs(dy);
  const [lead, side] = xLeads ? [dx, dy] : [dy, dx];
  if (lead === 0) return true;
  const xFlags = dx >= 0 ? EAST : WEST, yFlags = dy >= 0 ? NORTH : SOUTH;
  const [leadFlags, sideFlags] = xLeads ? [xFlags, yFlags] : [yFlags, xFlags];
  const blocked = (a, b, flags) => ((xLeads ? clipping(a, b, z) : clipping(b, a, z)) & flags) !== 0;
  let along = xLeads ? from.getX() : from.getY();
  const end = along + lead;
  let scaled = (xLeads ? from.getY() : from.getX()) * 65536 + 32768 + (side < 0 ? -1 : 0);
  const slope = Math.trunc(side * 65536 / Math.abs(lead));
  while (along !== end) {
    along += Math.sign(lead);
    const across = Math.floor(scaled / 65536);
    if (blocked(along, across, leadFlags)) return false;
    scaled += slope;
    const next = Math.floor(scaled / 65536);
    if (next !== across && blocked(along, next, sideFlags)) return false;
  }
  return true;
}

let api, services;
/** player -> the chase under way; until the cat is back, another click does nothing. */
const chases = new WeakMap();

function attach(pluginApi, petServices) {
  api = pluginApi;
  services = petServices;
  api.onPlayerLogout?.(leave);
}

// Keyed on the chase: cancelling the player's tasks must not leave the cat held where it landed.
const later = (chase, ticks, fn) => api.core.TaskManager.submit(new api.core.CountdownTask(chase, ticks, fn));

const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

/**
 * What a quest changes about this chase ("pets:chase-rules"): `isVermin(npc)` picks what counts (default: a "Rat" or
 * "Hell-Rat"), `chance` the catch rate, `none` and `caught` the lines, and `keepsVermin` leaves the NPC in the world
 * (a rat that only this player stops seeing).
 */
function rulesFor(player, cat, info) {
  const rules = {
    player, cat, stage: info.stage, isVermin: (npc) => ["Rat", "Hell-Rat"].includes(services.nameOf(npc)),
    chance: services.catchChance(info.stage), none: LINES.none, caught: LINES.caught, keepsVermin: false,
  };
  api.emitCustomEvent?.("pets:chase-rules", rules);
  return rules;
}

function findVermin(cat, rules) {
  const from = cat.getLocation(), area = cat.getPrivateArea?.() ?? null;
  let best = null, bestDistance = SIGHT_RANGE + 1;
  for (const npc of api.getWorld().getNpcs()) {
    if (!npc || npc === cat || npc.isRegistered?.() === false || services.removing(npc)) continue;
    const at = npc.getLocation();
    if (at.getZ() !== from.getZ() || (npc.getPrivateArea?.() ?? null) !== area) continue;
    const away = distance(from, at);
    if (away >= bestDistance || !rules.isVermin(npc)) continue;
    if (!api.getRegionManager().canProjectileMove(from.getX(), from.getY(), at.getX(), at.getY(), from.getZ(), 1, 1, area)) continue;
    best = npc;
    bestDistance = away;
  }
  return best;
}

/** The chase goes on only while both are there: the cat still following, the rat not killed or caught by another. */
function stillOn(player, chase) {
  return chases.get(player) === chase && !chase.over && player.isRegistered?.() !== false
    && player.getAttribute?.(services.currentAttribute) === chase.cat && !services.removing(chase.cat)
    && (chase.killed || (chase.vermin.isRegistered?.() !== false && !services.removing(chase.vermin)));
}

/** The cat stays where it leapt to, following nobody, until `finish`. */
function hold(cat) {
  cat.getMovementQueue?.().reset();
  cat.setFollowing?.(null);
  cat.setMobileInteraction?.(null);
}

/**
 * The chase is over, however it ended: the cat turns back to its owner. It can be sent out again from the next tick: a
 * click in the tick it turns still does nothing (RFD-EvilDave ticks 1460 and 2426).
 */
function finish(player, chase) {
  if (chase.over) return;
  chase.over = true;
  later(chase, 1, () => { if (chases.get(player) === chase) chases.delete(player); });
  const { cat } = chase;
  if (!chase.held || cat.isRegistered?.() === false || player.getAttribute?.(services.currentAttribute) !== cat || services.removing(cat)) return;
  cat.setFollowing?.(player);
  cat.setMobileInteraction?.(player);
}

function step(player, chase, ticks, fn) {
  later(chase, ticks, () => {
    if (stillOn(player, chase)) return fn();
    // Ours: a rat killed by a cat that has since left counts all the same, without the cat's lines or what follows them.
    if (chase.killed && !chase.over && player.isRegistered?.() !== false) count(player, chase);
    finish(player, chase);
  });
}

/** Ours: a rat already killed as its owner logs out counts before the save, without the praise it was waiting for. */
function leave({ player }) {
  const chase = chases.get(player);
  if (!chase || chase.over) return;
  if (chase.killed) count(player, chase);
  chase.over = true;
}

const sound = (player, id) => player.getPacketSender().sendSoundEffect(id, 1, 0);

function chaseVermin(player, cat, pet) {
  const info = services.catInfoOf(pet);
  if (!info || player.getAttribute?.(services.currentAttribute) !== cat) return false;
  if (chases.get(player)?.cat === cat) return true;
  const rules = rulesFor(player, cat, info);
  const vermin = findVermin(cat, rules);
  if (!vermin) {
    player.sendMessage(rules.none);
    return true;
  }
  const chase = { cat, vermin, rules, info, held: false, killed: false, over: false };
  chases.set(player, chase);
  player.forceChat(LINES.go);
  step(player, chase, CHASE_TICKS.meow, () => {
    cat.forceChat(LINES.meow);
    sound(player, SOUNDS.cat);
  });
  step(player, chase, CHASE_TICKS.leap, () => leap(player, chase));
  return true;
}

function leap(player, chase) {
  const { cat, vermin, rules } = chase;
  const from = cat.getLocation(), to = vermin.getLocation().clone();
  const area = cat.getPrivateArea?.() ?? null;
  vermin.getMovementQueue?.().reset();
  vermin.forceChat(LINES.eek);
  sound(player, SOUNDS.rat);
  if (!lineOfWalk((x, y, z) => api.getRegionManager().getClipping(x, y, z, area), from, to)) {
    finish(player, chase);
    player.sendMessage(LINES.blocked);
    return;
  }
  const cycles = distance(from, to) * CYCLES_PER_TILE;
  const { Animation, CacheDefinitions } = api.core;
  hold(cat);
  chase.held = true;
  if (cycles > 0) cat.exactMove(to, { endCycles: cycles });
  cat.performAnimation(new Animation(CacheDefinitions.getSeqId(POUNCE_SEQ), cycles));
  const escapes = Math.random() >= rules.chance;
  step(player, chase, CHASE_TICKS.outcome, () => {
    cat.setPositionToFace?.(vermin.getLocation().clone());
    if (escapes) {
      player.sendMessage(LINES.escaped);
      step(player, chase, CHASE_TICKS.back, () => finish(player, chase));
      return;
    }
    if (!rules.keepsVermin) kill(player, chase);
    step(player, chase, CHASE_TICKS.praise, () => caught(player, chase));
  });
}

/** The rat dies where it stands: what it leaves, and what killing it does to the cat (which may be another NPC then). */
function kill(player, chase) {
  const { cat, vermin, info } = chase;
  const verminName = services.nameOf(vermin);
  chase.location = vermin.getLocation().clone();
  chase.killed = true;
  services.removeVermin(vermin);
  api.emitCustomEvent?.("pets:vermin-killed", { player, cat, vermin, verminName, location: chase.location });
  services.afterCatch(player, cat, info, verminName);
  const current = player.getAttribute?.(services.currentAttribute);
  if (!current || current === cat) return;
  chase.cat = current;
  chase.info = services.catInfoOf(services.getPetByNpcId(current.getId())) ?? info;
  hold(current);
  current.setMobileInteraction?.(player); // it turns to its owner as it changes (RFD-EvilDave tick 1583)
}

/** The catch on the cat's record and for the quests: the cat's total, and the event with a quest's `followUp`. */
function count(player, { cat, vermin, info, location }) {
  const total = services.countCatch(player, info);
  const event = { player, cat, vermin, verminId: vermin.getId?.(), verminName: services.nameOf(vermin),
    location: location ?? vermin.getLocation().clone(), followUp: null };
  api.emitCustomEvent?.("pets:vermin-caught", event);
  return { total, event };
}

function caught(player, chase) {
  const { cat, vermin, rules, info } = chase;
  finish(player, chase);
  player.forceChat(rules.caught);
  cat.forceChat(LINES.proud);
  sound(player, SOUNDS.mew);
  // Counted at once, whatever the player does next; `followUp` (a quest's question or talk) waits for a counted
  // catch's line (1003249 ticks 2640-2642: the quest's count with the catch, its question after the line).
  const { total, event } = count(player, chase);
  const milestone = MILESTONES[total];
  if (rules.keepsVermin) services.afterCatch(player, cat, info, event.verminName);
  if (milestone) celebrate(player, cat, milestone, () => event.followUp?.());
  else event.followUp?.();
}

/** The counted catch: the player's line in the chatbox, then the cat rolls over and what the catch leads to follows. */
function celebrate(player, cat, text, finish) {
  const { PlayerDialogue, ActionDialogue, DialogueChainBuilder, Animation, CacheDefinitions } = api.core;
  const chain = new DialogueChainBuilder();
  chain.add(new PlayerDialogue(0, text, HAPPY_HEAD));
  chain.add(new ActionDialogue(1, { execute: () => {
    player.getPacketSender().sendInterfaceRemoval();
    if (cat.isRegistered?.() !== false) {
      cat.forceChat(LINES.milestone);
      cat.performAnimation(new Animation(CacheDefinitions.getSeqId(ROLL_SEQ)));
      sound(player, SOUNDS.mew);
    }
    finish();
  } }));
  player.getDialogueManager().startDialogues(chain);
}

module.exports = { attach, chaseVermin, lineOfWalk, CHASE_TICKS, LINES, MILESTONES };
