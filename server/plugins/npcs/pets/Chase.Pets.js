/**
 * A cat follower's Chase: the shout, the leap at the rat, and what comes of it.
 *
 * rsprox captures: the user's Ratcatchers runs (local recordings 1003249 and 1003250, revision 243; 45 chases by a
 * cat and a hellcat, 1003249 ticks 317-487 and 2086-2828, 1003250 ticks 434-848 and 2326-3265). From the click:
 *
 * - +0: the player's "Go on puss...kill that rat!" overhead. With no rat in sight nothing but a message.
 * - +1: the cat's "Meeeeeoooowww!" with `cat_attack`.
 * - +2: the rat's "Eek!" with `rat_hit`. A cat with no straight walk to the rat stays: "Your cat cannot get to its
 *   prey." Otherwise it glides onto the rat's tile, 15 cycles a tile, and `cat_pounce` plays as it lands.
 * - +4: "The rat manages to get away!", or
 * - +7: the rat is caught: the player's praise overhead, the cat's "MeeeoooooW!" with `kittens_mew`.
 *
 * The rat is the nearest the cat has a line of sight to (all 45; 1003249 tick 2657 has one five tiles off behind a
 * wall and none "around"). The walk test is the ray from the cat to the rat over the walk flags: it is blocked in all
 * three refusals (1003249 ticks 322 and 2622, 1003250 tick 501) and clear in the other 42.
 *
 * Every tenth catch is counted aloud once: "Well done puss! 10 horrible rodents caught!" (1003249 tick 2640, the
 * cat's tenth) and "Wow, incredible puss! That's 100 rodents caught!" (Wiki, Cat training medal, Trivia, which also
 * names 50). Ours: 50 uses the line of 10, as no source quotes it.
 */
const CHASE_TICKS = Object.freeze({ meow: 1, leap: 2, escape: 2, caught: 5 });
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
/** player -> the chase under way; a second click waits for it. */
const chases = new WeakMap();

function attach(pluginApi, petServices) {
  api = pluginApi;
  services = petServices;
}

const later = (player, ticks, fn) => api.core.TaskManager.submit(new api.core.CountdownTask(player, ticks, fn));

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
  return chases.get(player) === chase && player.isRegistered?.() !== false
    && player.getAttribute?.(services.currentAttribute) === chase.cat && !services.removing(chase.cat)
    && chase.vermin.isRegistered?.() !== false && !services.removing(chase.vermin);
}

function step(player, chase, ticks, fn) {
  later(player, ticks, () => {
    if (stillOn(player, chase)) return fn();
    if (chases.get(player) === chase) chases.delete(player);
  });
}

const sound = (player, id) => player.getPacketSender().sendSoundEffect(id, 1, 0);

function chaseVermin(player, cat, pet) {
  const info = services.catInfoOf(pet);
  if (!info || player.getAttribute?.(services.currentAttribute) !== cat) return false;
  if (chases.has(player)) return true;
  const rules = rulesFor(player, cat, info);
  const vermin = findVermin(cat, rules);
  if (!vermin) {
    player.sendMessage(rules.none);
    return true;
  }
  const chase = { cat, vermin, rules, info };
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
    chases.delete(player);
    player.sendMessage(LINES.blocked);
    return;
  }
  const cycles = distance(from, to) * CYCLES_PER_TILE;
  const { Animation, CacheDefinitions } = api.core;
  cat.getMovementQueue?.().reset();
  if (cycles > 0) cat.exactMove(to, { endCycles: cycles });
  cat.performAnimation(new Animation(CacheDefinitions.getSeqId(POUNCE_SEQ), cycles));
  if (Math.random() >= rules.chance) {
    step(player, chase, CHASE_TICKS.escape, () => {
      chases.delete(player);
      player.sendMessage(LINES.escaped);
    });
    return;
  }
  step(player, chase, CHASE_TICKS.caught, () => caught(player, chase));
}

function caught(player, chase) {
  const { cat, vermin, rules, info } = chase;
  chases.delete(player);
  const verminName = services.nameOf(vermin);
  const location = vermin.getLocation().clone();
  if (!rules.keepsVermin) services.removeVermin(vermin);
  player.forceChat(rules.caught);
  cat.forceChat(LINES.proud);
  sound(player, SOUNDS.mew);
  const milestone = MILESTONES[services.countCatch(player, info)];
  // Counted at once, whatever the player does next; `followUp` (a quest's question or talk) waits for a counted
  // catch's line (1003249 ticks 2640-2642: the quest's count with the catch, its question after the line).
  const event = { player, cat, vermin, verminId: vermin.getId?.(), verminName, location, followUp: null };
  api.emitCustomEvent?.("pets:vermin-caught", event);
  services.afterCatch(player, cat, info, verminName);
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
