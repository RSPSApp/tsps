/**
 * Castaways, an ocean encounter (Wiki: Castaway, rev 15317654, and its transcript; two rescues and a drop-off in rsprox
 * recording 948, rev 235, t8176-8207, t8886-8892 and t11402-11427, and castaways aboard in some 85 others).
 * ClueTurtle.Sailing rolls the encounters.
 *
 * - One of five people, a ball or a dog drifts ahead for 100 ticks (sound 10969). Rescue works from the deck, as
 *   EncounterReach.Sailing has it: two lines, then they come over, a tile a tick, until they are beside the player, who
 *   reaches down the tick after; the tick after that they are aboard, for 5 times the Sailing level in XP.
 * - Aboard they walk about the deck (the ball stays put) and can be talked to.
 * - Disembarking at a gangplank or mooring point drops them off, for 10 times the level (a dog 15): a tick after the click
 *   they say their thanks in a box that can't be continued, and 5 ticks later the player is ashore. A port the player
 *   can't dock at yet takes them all the same (Wiki).
 * - Leaving the boat any other way, or logging out, loses them (Wiki).
 * Ours: even odds between the seven, one aboard a boat at a time, whoever is on its deck may rescue them, they appear on
 * the player's tile, and a Barracuda Trial has none.
 */
const { playSound, removeDeckNpc } = require("./SailingContent.Sailing");
const Reach = require("./EncounterReach.Sailing");

const NAME = "Castaway";
const LIFETIME_TICKS = 100;
const SOUND_ENCOUNTER = 10969;
const ANIM_REACH_DOWN = 827;
/** Ours: how many tiles one follows a boat that is still under way. */
const MAX_SWIM = 12;
const XP_RESCUED = 5;
/** How long their thanks stay up before the player is ashore. */
const THANKS_TICKS = 5;
/** Ours, as an idle crewmate's. */
const WANDER_CHANCE = 1 / 8;
const WANDER_RANGE = 3;
/** Chathead animations as recorded: chatshock1, and chathap2 for a line of two rows. */
const SHOCKED = 571;
const HAPPY = 568;
const HELPED = "You help the castaway climb aboard.";
const CLIMB_ABOARD = "Quick, climb aboard! We'll get you to solid ground.";
const ANOTHER = "You already have a castaway aboard.";
const person = (adrift) => ({ adrift, aboard: adrift + 1, xp: 10, walks: true, shocked: SHOCKED, happy: HAPPY, found: "Oh, Saradomin's light! Rescue at last!",
  rescued: HELPED, talk: "You've saved my life! I thought I was done for...",
  answer: "Well, I wasn't just going to sail on by! When I get the chance, I'll drop you off at a port.",
  thanks: "Thank you! And to think, this day could have been my last...",
  gone: "The castaway hurries off, with a new appreciation for life." });
const KINDS = Object.freeze([
  person(15137), person(15139), person(15141), person(15143), person(15145),
  { adrift: 15147, aboard: 15148, xp: 10, walks: false, found: "...", rescued: "You bring the ball aboard.", talk: "...",
    answer: "Don't worry, friend. I can get you back to dry land.", thanks: "...",
    gone: "The ball seems to be grateful at being returned to dry land." },
  { adrift: 15149, aboard: 15150, xp: 15, walks: true, found: "Woof! Woof!", rescued: HELPED, talk: "Woof woof woof!",
    answer: "There, there, buddy. We'll get you to a port!", thanks: "Woof!",
    gone: "The dog jumps at you, licks your face, and scampers away." },
]);

let api;
let core;
/** Drifting npc -> `{ kind, left, with, rescuer, walking }`: its ticks to go, who it talks to and who is taking it in. */
const adrift = new Map();
/** Boat -> `{ npc, kind }`, the castaway aboard. */
const passengers = new Map();

function spawn(player, tile, random = Math.random) {
  const kind = KINDS[Math.floor(random() * KINDS.length)];
  const npc = api.spawnNpc({ id: kind.adrift, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0 });
  if (!npc) return null;
  adrift.set(npc, { kind, left: LIFETIME_TICKS, with: undefined, rescuer: undefined });
  playSound(player, SOUND_ENCOUNTER);
  return npc;
}

function remove(npc) {
  adrift.delete(npc);
  Reach.stopComing(npc);
  if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
}

const talking = (player) => !!player && player.isRegistered() && player.getDialogueManager().isActive();

function onTick(random = Math.random) {
  for (const [npc, castaway] of adrift) {
    castaway.left--;
    if (!npc.isRegistered?.()) adrift.delete(npc);
    else if (castaway.left <= 0 && !castaway.rescuer && !talking(castaway.with)) remove(npc);
  }
  for (const [boat, passenger] of passengers) wander(boat, passenger, random);
}

function wander(boat, { npc, kind }, random) {
  if (!kind.walks || npc.getMovementQueue().size() > 0 || random() >= WANDER_CHANCE) return;
  const here = npc.getLocation();
  const near = (core.BoatManager.getSpec(boat)?.walkableDeck ?? [])
    .map((tile) => ({ x: boat.deckBaseX + tile.x, y: boat.deckBaseY + tile.y }))
    .filter((tile) => Math.max(Math.abs(tile.x - here.getX()), Math.abs(tile.y - here.getY())) <= WANDER_RANGE);
  const target = near[Math.floor(random() * near.length)];
  if (!target) return;
  // Its home goes first: the movement coordinator walks an NPC off its home straight back.
  npc.setSpawnPosition(new core.Location(target.x, target.y, here.getZ()));
  core.PathFinder.calculateWalkRoute(npc, target.x, target.y);
}

function route(event) {
  if (adrift.has(event.npc)) Reach.fromDeck(event);
}

function rescue(event) {
  const { player, npc } = event;
  const castaway = adrift.get(npc);
  if (!castaway) return false;
  event.handled = true;
  const boat = core.BoatManager.getBoatAboard(player);
  if (castaway.walking === player || castaway.rescuer || !boat || !core.Sailing.ownedOf(boat)) return true;
  Reach.approach(player, npc, castaway, () => adrift.has(npc), () => meet(player, npc, castaway));
  return true;
}

function say(player, npcId, lines, after) {
  const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue } = core;
  const entries = lines.map(({ you, them, animation }, index) => (you ? new PlayerDialogue(index, you, animation)
    : new NpcDialogue(index, npcId, them, NAME, animation)));
  if (after) entries.push(new ActionDialogue(entries.length, { execute: after }));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(...entries));
}

function meet(player, npc, castaway) {
  const { kind } = castaway;
  if (castaway.rescuer) return;
  if (passengers.has(core.BoatManager.getBoatAboard(player))) return void player.sendMessage(ANOTHER);
  castaway.with = player;
  say(player, kind.adrift, [{ them: kind.found, animation: kind.shocked }, { you: CLIMB_ABOARD, animation: SHOCKED }], () => {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    const boat = core.BoatManager.getBoatAboard(player);
    if (!adrift.has(npc) || castaway.rescuer || !Reach.onDeck(player) || passengers.has(boat)) return;
    castaway.rescuer = player;
    Reach.comeOver(player, npc, { every: 1, tiles: MAX_SWIM, here: () => adrift.has(npc),
      beside: () => reachDown(player, npc, castaway, boat), lost: () => { castaway.rescuer = undefined; } });
  });
}

function reachDown(player, npc, castaway, boat) {
  player.performAnimation(new core.Animation(ANIM_REACH_DOWN));
  Reach.later(npc, 1, () => {
    castaway.rescuer = undefined;
    if (!Reach.onDeck(player) || core.BoatManager.getBoatAboard(player) !== boat || passengers.has(boat)) return;
    if (!comeAboard(player, boat, castaway.kind)) return;
    remove(npc);
    player.sendMessage(castaway.kind.rescued);
    addXp(player, XP_RESCUED);
  });
}

function addXp(player, perLevel) {
  const skills = player.getSkillManager();
  skills.addExperiences(core.Skill.SAILING, perLevel * skills.getCurrentLevel(core.Skill.SAILING));
}

function comeAboard(player, boat, kind) {
  const at = player.getLocation();
  const npc = api.spawnNpc({ id: kind.aboard, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  if (!npc) return false;
  // As crewmates do, they walk through the others on a crowded deck.
  npc.setFlag?.(core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  core.BoatManager.getDeck(boat)?.enter(npc);
  passengers.set(boat, { npc, kind });
  return true;
}

function talk(event) {
  const { player, npc } = event;
  const passenger = [...passengers.values()].find((candidate) => candidate.npc === npc);
  if (!passenger) return false;
  event.handled = true;
  const { kind } = passenger;
  say(player, kind.aboard, [{ them: kind.talk, animation: kind.shocked }, { you: kind.answer, animation: HAPPY }]);
  return true;
}

/** "sailing:coming-ashore": the castaway goes first, and the player waits for their thanks. */
function onComingAshore(event) {
  const { player } = event;
  const boat = core.Sailing.instanceAboard(player);
  const passenger = passengers.get(boat);
  if (!passenger) return;
  const { kind } = passenger;
  leave(boat);
  event.droppedOff = true;
  player.sendMessage(kind.gone);
  addXp(player, kind.xp);
  if (event.refused) return void say(player, kind.aboard, [{ them: kind.thanks, animation: kind.happy }]);
  event.wait = THANKS_TICKS;
  new core.NpcDialogue(0, kind.aboard, kind.thanks, NAME, kind.happy).sendHeld(player);
}

function leave(boat) {
  const passenger = passengers.get(boat);
  if (!passenger) return;
  passengers.delete(boat);
  removeDeckNpc(api, boat, passenger.npc);
}

module.exports = {
  NAME,
  KINDS,
  adrift,
  passengers,
  spawn,
  onTick,
  route,
  rescue,
  talk,
  onComingAshore,
  onLeft: ({ boat }) => leave(boat),
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
