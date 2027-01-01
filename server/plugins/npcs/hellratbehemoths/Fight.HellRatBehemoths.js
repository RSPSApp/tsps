"use strict";

/**
 * The visit behind a curtain: the way in, the fight in the player's own copy of the basement, and the way out.
 *
 * Recorded once (rsprox 3213, revision 232, a normal members world, ticks 103-321: a kitten at the south-western curtain, fed
 * 13 times and called off by walking away). From the tick "Insert your cat" is clicked (103):
 *
 * - **In:** +1 an empty box and the fade to black; +2 the copy, the player on the curtain's tile, the cat as a new NPC on the
 *   tile behind it and the behemoth in its corner; +3 the fade back, the box about walking away, "Miaow!", and the player
 *   watching (100_dave_spectate, again every 8 ticks). Nobody strikes until that box is closed: the first blow is 3 ticks on.
 * - **The fight:** a round of 4 ticks. The cat strikes, its splat a tick later; the tick after that the rat strikes, its splat
 *   a tick later. The rat gets a hitpoint back every 100 ticks from its arrival (the second time between ticks 304 and 308).
 *   13 of its 47 blows on the kitten drew blood, and that share is used here for a cat of Defence 0; a wily or lazy cat's
 *   Defence of 2 lowers it as the accuracy roll does. The cat's own blows are CatFight.Pets' (the kitten's 2 in 48 fit its
 *   1 in 8: the roll gives that few or fewer once in 20 such fights).
 * - **Food:** used on the curtain, or on the cat (update of 12 March 2025). One portion, the reach, "Meoow!" and the cat's
 *   hitpoints full in the tick of the click, with a splat of what it got back, and no message. It is a meal for a kitten's
 *   hunger too (Wiki, Kitten: "Every time the kitten is fed, the timer resets to 24 minutes").
 * - **Out:** the player steps off the tile (316); +1 the behemoth is gone and the screen fades; +2 the real basement, on the
 *   curtain's tile; +3 the fade back and the cat on the player's own tile; +4 "Miaow!".
 *
 * Wiki (Hell-Rat Behemoth): a cat that dies is lost for good; a win gives the spice, under the player when the pack is full,
 * counts for a rat task, and leaves ashes, with a rat bone during Rag and Bone Man II, that nobody can take.
 *
 * The cat that fights is the player's follower, as on live (follower_npc is its index), so there is no other record of it to
 * lose: whatever ends the visit, and whenever the world saves, it is still the follower. For the same reason a win pays at once,
 * in the tick the behemoth dies: nothing is owed on the way out.
 *
 * Ours, as nothing recorded shows them: the pause after the last blow (3 ticks, then the recorded way out), a grown cat's sounds
 * (the King Rat fight's), and the cat's hitpoint every 100 ticks (the King Rat fight's too).
 */
const { createQuestScenes } = require("../../quests/QuestScenes");
const { died, taken } = require("../../world/Landing");
const { ON_CAT, ON_RAT, accuracy, blow, statsOf, strike, takeFood } = require("../pets/CatFight.Pets");

const SCENE = "hell-rat behemoth";
/** The basement, 3 x 6 chunks. */
const SOURCE = { sourceChunk: [383, 1233], size: [3, 6] };
const BASEMENT = [[3064, 3087, 9864, 9911, 0]];

/** Wiki, after Mod Ash: "Attack = 9, Strength & Defence = 1, Hitpoints = 15". */
const BEHEMOTH = Object.freeze({ hitpoints: 15, attack: 9, defence: 1, maxHit: 1 });
/** Its recorded share of blows that hurt a cat of Defence 0. */
const RAT_HITS = 13 / 47;
const ROUND_TICKS = 4;
const REGENERATION_TICKS = 100;
const WATCH_TICKS = 8;
const WATCH_DELAY = 30;
/** The phases with the cat and the rat facing each other: before the box is closed, and after. */
const UNDECIDED = new Set(["talk", "fight"]);
/** The fade to black, in client cycles (3213, ticks 104 and 317): dark before the map changes a tick later. */
const DARK_CYCLES = 15;
/** Ticks from the last blow to the start of the way out. */
const END_TICKS = 3;

const LEFT_BOX = "If you walk away, your cat will retreat from the fight to follow you. You may like to pass food through the curtain to support your cat.";
const LOST = "Your cat has passed away.";
const MIAOW = "Miaow!";
const FED = "Meoow!";

/** kitten_*, or cat_* for a grown one; both rats' are the same. */
const KITTEN = { attack: 332, hurt: 338, death: 337 };
const GROWN = { attack: 333, hurt: 336, death: 334 };
const RAT = { attack: 710, death: 711, hurt: 713 };
const PUT_DOWN = 2739;
const FED_SOUND_DELAY = 10;
const SOUND_RADIUS = 10;
/** Tiles from the player to the cat, the curtain between them. */
const CURTAIN_REACH = 2;

const soundsOf = (stage) => (stage === "kitten" || stage === "hellkitten" ? KITTEN : GROWN);

/** What one of the behemoth's blows does to a cat with these levels. */
function bite(stats, random = Math.random) {
  const share = RAT_HITS * accuracy(BEHEMOTH.attack, stats.defence) / accuracy(BEHEMOTH.attack, 0);
  return random() < share ? BEHEMOTH.maxHit : 0;
}

let api, core, Scenes;
/** player -> the visit under way, from "Insert your cat" until the player is back outside. */
const visits = new WeakMap();
/** The cats that have come back to their owner's own tile: they stay on it until the owner moves (3213, ticks 319 to 330). */
const resting = new WeakSet();

const seq = (name, delay = 0) => new core.Animation(core.CacheDefinitions.getSeqId(name), delay);
const outside = ({ stand }) => new core.Location(...stand);
const visitOf = (player) => visits.get(player) ?? null;
/** Whether the player is in the copy still: one moved out of it this tick is, to the scene, until the area's turn comes. */
const inCopy = (player) => player.getPrivateArea()?.contains(player.getLocation()) === true;

/** The following cat: { npc, stage }. */
function follower(player) {
  const request = { player, cats: [] };
  api.emitCustomEvent("pets:cats", request);
  return request.cats.find((cat) => cat.npc) ?? null;
}

/** Puts the following cat on that tile as another NPC. */
function placeCat(player, location) {
  const request = { player, location, pet: null };
  api.emitCustomEvent("pets:place", request);
  return request.pet;
}

function soundAt(player, npc, id) {
  const at = npc.getLocation();
  player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, SOUND_RADIUS);
}

// ---- in ----

/** `ready(player)`: whether the cat that was picked is still there to go; `bring(player)` makes it the follower, if it isn't yet. */
function insert(player, curtain, { ready, bring }) {
  if (visits.has(player)) return;
  const visit = { curtain, phase: "entering", scene: null, dark: false, age: 0 };
  visits.set(player, visit);
  const canGo = () => visits.get(player) === visit && !taken(player) && !player.busy() && !player.getPrivateArea()
    && player.getLocation().equals(outside(curtain)) && ready(player);
  Scenes.later(player, 1, () => {
    if (!canGo()) return void visits.delete(player);
    Scenes.hold(player);
    visit.box = player.getDialogueManager().getCurrent();
    Scenes.fade(player, true, DARK_CYCLES);
    visit.dark = true;
  });
  Scenes.later(player, 2, () => {
    if (visits.get(player) !== visit) return;
    if (canGo()) {
      bring(player);
      if (follower(player) && open(player, visit)) return;
    }
    visits.delete(player);
    if (player.getDialogueManager().getCurrent() === visit.box) player.getPacketSender().sendInterfaceRemoval();
    Scenes.fade(player, false);
  });
}

/** The player's copy of the basement; null when the world has no place left for one. */
function copyFor(player, { stand }) {
  try {
    return Scenes.open(player, SCENE, BASEMENT,
      { canTeleport: () => null, canAttack: () => false, process: (mobile) => watch(player, mobile) },
      { instance: SOURCE, at: stand, exit: stand });
  } catch (error) {
    api.log("hell_rat_behemoth_no_copy", { username: player.getUsername(), error: error.message });
    return null;
  }
}

/** Whether the visit goes on inside: without a copy the cat stays at the player's heels. */
function open(player, visit) {
  const { curtain } = visit, scene = copyFor(player, curtain);
  if (!scene) return false;
  visit.scene = scene;
  visit.phase = "talk";
  visit.ratHp = BEHEMOTH.hitpoints;
  visit.rat = Scenes.actor(scene, core.NpcIdentifiers.HELL_RAT_BEHEMOTH, curtain.rat);
  visit.catTile = Scenes.tileFor(scene, curtain.cat);
  placeCat(player, visit.catTile);
  Scenes.face(player, curtain.cat);
  if (findCat(player, visit)) Scenes.later(scene, 1, () => everyTick(player, visit));
  else leave(player, visit);
  return true;
}

/** The cat, still on its tile: it can grow, or turn lazy or hellish, in the middle of a fight, and is another NPC then. */
function findCat(player, visit) {
  const cat = follower(player);
  if (!cat || !cat.npc.getLocation().equals(visit.catTile) || cat.npc.getPrivateArea() !== player.getPrivateArea()) return false;
  if (cat.npc === visit.cat) return true;
  visit.cat = cat.npc;
  visit.stage = cat.stage;
  visit.stats = statsOf(cat.stage);
  visit.catHp = Math.min(visit.catHp ?? visit.stats.hitpoints, visit.stats.hitpoints);
  visit.cat.setMobileInteraction(visit.rat);
  visit.rat.setMobileInteraction(visit.cat);
  return true;
}

// ---- the fight ----

function everyTick(player, visit) {
  if (visits.get(player) !== visit || !UNDECIDED.has(visit.phase)) return;
  Scenes.later(visit.scene, 1, () => everyTick(player, visit));
  // The fight stands still while its owner dies or has just been moved away; the respawn or the area ends the visit.
  if (died(player) || player.getHitpoints() <= 0 || !inCopy(player)) return;
  visit.age++;
  if (visit.age === 1) begin(player, visit);
  if (!findCat(player, visit)) return leave(player, visit);
  if (visit.age % WATCH_TICKS === 1) player.performAnimation(seq("100_dave_spectate", visit.age === 1 ? WATCH_DELAY : 0));
  if (visit.age % REGENERATION_TICKS === 0) {
    visit.ratHp = Math.min(BEHEMOTH.hitpoints, visit.ratHp + 1);
    visit.catHp = Math.min(visit.stats.hitpoints, visit.catHp + 1);
  }
  if (visit.phase === "talk" && visit.age > 1 && !Scenes.chatOpen(player)) {
    visit.phase = "fight";
    visit.firstBlow = visit.age + 2;
  }
  if (visit.phase === "fight" && visit.age >= visit.firstBlow) round(player, visit, (visit.age - visit.firstBlow) % ROUND_TICKS);
}

function begin(player, visit) {
  Scenes.fade(player, false);
  visit.dark = false;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, LEFT_BOX)));
  visit.cat.forceChat(MIAOW);
}

function round(player, visit, beat) {
  const { cat, rat, stats } = visit, sounds = soundsOf(visit.stage);
  if (beat === 0) {
    cat.performAnimation(seq("cat_attack"));
    rat.performAnimation(seq("mouse_defend"));
    soundAt(player, cat, sounds.attack);
  } else if (beat === 1) {
    const damage = Math.min(visit.ratHp, blow(stats, BEHEMOTH));
    visit.ratHp -= damage;
    strike(rat, damage, { current: visit.ratHp, max: BEHEMOTH.hitpoints }, ON_RAT);
    player.getPacketSender().sendSoundEffect(RAT.hurt, 1, 0);
    if (visit.ratHp <= 0) won(player, visit);
  } else if (beat === 2) {
    rat.performAnimation(seq("mouse_attack"));
    cat.performAnimation(seq("cat_block"));
    soundAt(player, rat, RAT.attack);
  } else {
    const damage = Math.min(visit.catHp, bite(stats));
    visit.catHp -= damage;
    strike(cat, damage, { current: visit.catHp, max: stats.hitpoints }, ON_CAT);
    soundAt(player, cat, sounds.hurt);
    if (visit.catHp <= 0) lost(player, visit);
  }
}

/** Food through the curtain, or straight to the cat; false, with nothing used, when it can't be eaten now. */
function feed(player, itemId, slot) {
  const visit = visitOf(player);
  if (!visit?.cat || !UNDECIDED.has(visit.phase) || !findCat(player, visit)) return false;
  if (core.ItemDefinition.forId(itemId).isNoted() || !takeFood(api, player, itemId, slot)) return false;
  const { cat, stats } = visit, healed = stats.hitpoints - visit.catHp;
  api.emitCustomEvent("pets:cat-fed", { player, npcId: cat.getId() });
  visit.catHp = stats.hitpoints;
  player.performAnimation(seq("human_pickupfloor"));
  player.getPacketSender().sendSoundEffect(PUT_DOWN, 1, 0);
  player.getPacketSender().sendSoundEffect(soundsOf(visit.stage).attack, 1, FED_SOUND_DELAY);
  cat.forceChat(FED);
  if (healed > 0) strike(cat, healed, { current: visit.catHp, max: stats.hitpoints }, ON_CAT);
  return true;
}

/** "pets:item-on-cat": food for the cat behind the curtain. Once the fight is decided nothing is taken: milk would change a hellcat back. */
function itemOnCat(request) {
  const { player, npc, itemId, slot } = request, visit = visitOf(player);
  if (!visit?.scene || visit.cat !== npc) return;
  request.handled = feed(player, itemId, slot) || !UNDECIDED.has(visit.phase);
}

/** An item used on that cat reaches it from the curtain's tile. */
function reachCat(event) {
  if (event.clickType !== 0 || !visitOf(event.player)?.scene || visitOf(event.player).cat !== event.npc) return;
  event.range = CURTAIN_REACH;
  event.ignoreProjectileClip = true;
}

// ---- its end ----

function won(player, visit) {
  const { curtain, rat, scene } = visit;
  visit.phase = "over";
  give(player, curtain);
  api.emitCustomEvent("slayer:credit-kill", { player, npc: rat });
  api.emitCustomEvent("pets:behemoth-killed", { player });
  findCat(player, visit);
  rat.setMobileInteraction(null);
  rat.performAnimation(seq("mouse_death"));
  soundAt(player, rat, RAT.death);
  Scenes.later(scene, 2, () => remains(player, visit));
  Scenes.later(scene, END_TICKS, () => leave(player, visit));
}

/** The spice, now: with no room for it, on the floor where the player will stand, outside the copy. */
function give(player, curtain) {
  const spice = new core.Item(core.ItemIdentifiers[curtain.spice], 1), inventory = player.getInventory();
  if (inventory.getFreeSlots() > 0) inventory.adds(spice.getId(), 1);
  else api.getItemOnGroundManager().registerLocation(player, spice, outside(curtain), null);
}

/** Wiki: "Although the item is dropped, it cannot be picked up." */
function remains(player, visit) {
  const at = visit.rat.getLocation().clone();
  Scenes.removeActor(visit.scene, visit.rat);
  const bone = { player, npc: null, npcId: core.NpcIdentifiers.HELL_RAT_BEHEMOTH, itemId: core.ItemIdentifiers.RAT_BONE, allowed: false };
  api.emitCustomEvent("npc-drops:quest-item", bone);
  for (const itemId of [core.ItemIdentifiers.ASHES, ...(bone.allowed ? [core.ItemIdentifiers.RAT_BONE] : [])]) {
    api.getItemOnGroundManager().registerLocation(player, new core.Item(itemId, 1), at.clone(), player.getPrivateArea(), { goesGlobal: false, enabledOps: 0 });
  }
}

/** The cat is gone in the tick it dies; what falls over is only its likeness. */
function lost(player, visit) {
  const { cat, curtain, rat, scene, stage } = visit;
  visit.phase = "over";
  const id = cat.getId();
  api.emitCustomEvent("pets:rat-pits-cat-died", { player, killed: false });
  player.sendMessage(LOST);
  rat.setMobileInteraction(null);
  const body = Scenes.actor(scene, id, curtain.cat, curtain.rat);
  body?.performAnimation(seq("cat_death"));
  soundAt(player, rat, soundsOf(stage).death);
  Scenes.later(scene, 2, () => Scenes.removeActor(scene, body));
  Scenes.later(scene, END_TICKS, () => leave(player, visit));
}

// ---- out ----

/** The area's own tick: a player who has stepped off the curtain's tile is leaving. */
function watch(player, mobile) {
  const visit = visitOf(player);
  if (mobile !== player || !visit?.scene || visit.phase === "leaving" || taken(player)) return;
  if (!player.getLocation().equals(Scenes.tileFor(visit.scene, visit.curtain.stand))) leave(player, visit);
}

function leave(player, visit) {
  if (visit.phase === "leaving") return;
  visit.phase = "leaving";
  Scenes.later(visit.scene, 1, () => {
    if (taken(player) || !inCopy(player)) return;
    player.getMovementQueue().reset();
    Scenes.removeActor(visit.scene, visit.rat);
    if (visit.dark) return;
    Scenes.fade(player, true, DARK_CYCLES);
    visit.dark = true;
  });
  Scenes.later(visit.scene, 2, () => goOut(player, visit));
}

/** A death or a teleport under way moves them itself, and the scene ends with it: they aren't left in the dark until then. */
function goOut(player, visit) {
  if (!taken(player) && inCopy(player)) return Scenes.end(player, false);
  if (visit.dark) Scenes.fade(player, false);
  visit.dark = false;
  Scenes.later(visit.scene, 1, () => goOut(player, visit));
}

/** However it ended. One who was moved away (a teleport, a respawn) stays there, and the cat follows by itself. */
function onEnd(player, scene, logout) {
  const visit = visitOf(player);
  if (visit?.scene !== scene) return;
  visits.delete(player);
  if (logout) return;
  if (visit.dark) Scenes.later(player, 1, () => Scenes.fade(player, false));
  if (scene.left) return;
  player.moveTo(outside(visit.curtain));
  const cat = placeCat(player, outside(visit.curtain));
  if (!cat) return;
  resting.add(cat);
  Scenes.later(player, 2, () => { if (cat.isRegistered()) cat.forceChat(MIAOW); });
}

/** "movement:pet-follow": the cat behind the curtain doesn't come to its owner until the way out, and stays put after it. */
function holdCat(event) {
  const { entity: cat, following: player } = event, visit = visitOf(player);
  if (visit?.scene && cat.getLocation().equals(visit.catTile)) event.held = true;
  if (!resting.has(cat)) return;
  if (cat.getLocation().equals(player.getLocation())) event.held = true;
  else resting.delete(cat);
}

/** "persistence:snapshot": the world saving with the player in the copy (a server stop) saves them outside. */
function savedOutside({ player, save }) {
  const visit = visitOf(player);
  if (visit?.scene) save.setPosition(outside(visit.curtain));
}

function init(pluginApi) {
  api = pluginApi;
  core = api.core;
  Scenes = createQuestScenes(api, { onEnd });
}

function attach(pluginApi) {
  pluginApi.onCustomEvent("movement:pet-follow", holdCat);
  pluginApi.onCustomEvent("persistence:snapshot", savedOutside);
  pluginApi.onCustomEvent("pets:item-on-cat", itemOnCat);
  pluginApi.onNpcRoute(reachCat);
}

module.exports = { BEHEMOTH, RAT_HITS, attach, bite, feed, init, insert, toSource: (mobile, location) => Scenes.toSource(mobile, location), visitOf };
