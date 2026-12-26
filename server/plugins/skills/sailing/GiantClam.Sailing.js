/**
 * The giant clam, an ocean encounter (Wiki: Giant clam, rev 15435049, and its transcript; rsprox recordings 940, 944, 948,
 * 1006, 1007 and 1029, rev 235, e.g. 235/944 t1029-1067). ClueTurtle.Sailing rolls the encounters.
 *
 * - From Sailing 40 (passengers may be lower) it floats ahead (sound 10969) until 100 ticks after the last interaction.
 *   Its options and items work from the deck, as EncounterReach.Sailing has it.
 * - Each player has a clam of their own in it, by varbit: open, closed on an item, or holding a pearl.
 * - An open one takes one tradeable item, noted or not: a warning, a choice, then the player reaches down; a tick later
 *   the item is gone and the clam shuts, and the tick after it says so.
 * - A clam that appears an hour or more after that holds a pearl, by the item's value, until it is taken: with 15 times
 *   the Sailing level in XP. It takes another item at once.
 * Ours: the words for an item it refuses and for a full inventory; an item used on a pearl's clam takes the pearl; everyone
 * aboard as it appears gets their pearl; and a Barracuda Trial has none. Not known: the warning for a valuable item.
 */
const { playSound } = require("./SailingContent.Sailing");
const Reach = require("./EncounterReach.Sailing");

const GIANT_CLAM = 15123;
const MIN_LEVEL = 40;
const IDLE_TICKS = 100;
const HOUR_MS = 60 * 60 * 1000;
const XP_PER_LEVEL = 15;
const SOUND_ENCOUNTER = 10969;
const SOUND_PICK = 2581;
const SOUND_SHUT = 374;
const ANIM_APPEAR = 13180;
const ANIM_CLOSE = 13183;
const ANIM_REACH_DOWN = 827;
/** varbits sailing_chance_encounters_clam_state and _clam_value. */
const STATE_VARBIT = 18555;
const VALUE_VARBIT = 18556;
const OPEN = 0;
const CLOSED = 1;
const PEARL = 2;
/** `{ value, placedAt, ripe }` of the item in the player's clam; null when it is empty. */
const ATTRIBUTE = "sailing:giant-clam";
/** The pearls by the high alchemy value of the item, from `from` up. */
const PEARLS = Object.freeze([
  { item: "RADIANT_PEARL", from: 500000 },
  { item: "BRILLIANT_PEARL", from: 200000 },
  { item: "GLISTENING_PEARL", from: 100000 },
  { item: "SHIMMERING_PEARL", from: 50000 },
  { item: "ENORMOUS_PEARL", from: 20000 },
  { item: "HUGE_PEARL", from: 10000 },
  { item: "BIG_PEARL", from: 5000 },
  { item: "BRIGHT_PEARL", from: 2000 },
  { item: "SHINY_PEARL", from: 1000 },
  { item: "SMALL_PEARL", from: 200 },
  { item: "TINY_PEARL", from: 0 },
]);
const EMPTY = "The clam is empty. For some reason, you consider placing something inside.";
const SHUT = "The clam is shut and won't budge. You don't think you'll be seeing your item again.";
const SPITS = "The clam spits the pearl back at you, refusing to take it.";
const PLACED = "You place your item in the clam and it quickly snaps shut.";
const OFFERS = "The clam seems to be offering you a pearl. You take it.";
const REFUSED = "The clam won't take that.";
const NO_ROOM = "You don't have enough inventory space.";
const warning = (name) => `Item: <col=7f0000>${name}</col><br>Do you really want to put it in the clam?<br>`
  + "You don't think you'll be able to get it back.";

let api;
let core;
/** Clam npc -> `{ left, walking, placing }`: its ticks to go, and the players whose hand is on its way to it. */
const clams = new Map();

/**
 * The item in the player's clam, or null. A damaged save must not lock the clam, and the player did give an item: without
 * its value they get the smallest pearl, and without its time the next clam has it ready (ours).
 */
function held(player) {
  const item = player.getAttribute(ATTRIBUTE);
  if (!item) return null;
  const { value, placedAt, ripe } = item;
  const knownValue = Number.isFinite(value) && value >= 0;
  const knownTime = Number.isFinite(placedAt) && placedAt <= Date.now() + HOUR_MS;
  if (knownValue && knownTime && typeof ripe === "boolean") return item;
  return { value: knownValue ? value : 0, placedAt: knownTime ? placedAt : 0, ripe: ripe === true };
}
const stateOf = (player) => {
  const item = held(player);
  return !item ? OPEN : item.ripe ? PEARL : CLOSED;
};

function sendState(player) {
  player.getPacketSender().sendVarbit(VALUE_VARBIT, held(player)?.value ?? 0);
  player.getPacketSender().sendVarbit(STATE_VARBIT, stateOf(player));
}

function onLogin({ player }) {
  if (held(player)) sendState(player);
}

function canMeet(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.SAILING) >= MIN_LEVEL;
}

function spawn(player, tile) {
  const npc = api.spawnNpc({ id: GIANT_CLAM, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0 });
  if (!npc) return null;
  clams.set(npc, { left: IDLE_TICKS, placing: new Set() });
  playSound(player, SOUND_ENCOUNTER);
  npc.performAnimation(new core.Animation(ANIM_APPEAR));
  const boat = core.BoatManager.getBoatAboard(player);
  const aboard = (boat && core.BoatManager.getDeck(boat)?.getPlayers()) ?? [];
  for (const sailor of new Set([player, ...aboard])) ripen(sailor);
  return npc;
}

function ripen(player) {
  const item = held(player);
  if (!item || item.ripe || Date.now() - item.placedAt < HOUR_MS) return;
  player.setAttribute(ATTRIBUTE, { ...item, ripe: true });
  sendState(player);
}

function onTick() {
  for (const [npc, clam] of clams) {
    if (!npc.isRegistered?.()) clams.delete(npc);
    else if (--clam.left <= 0) {
      clams.delete(npc);
      core.World.getRemoveNPCQueue().push(npc);
    }
  }
}

function route(event) {
  if (clams.has(event.npc)) Reach.fromDeck(event);
}

/** Runs `then` with the player at the clam, whose time starts over. */
function reach(event, npc, then) {
  const { player } = event;
  const clam = clams.get(npc);
  if (!clam) return false;
  event.handled = true;
  clam.left = IDLE_TICKS;
  if (clam.walking === player || clam.placing.has(player) || !core.BoatManager.getBoatAboard(player)) return true;
  Reach.approach(player, npc, clam, () => clams.has(npc), () => then(player, npc));
  return true;
}

const inspect = (event) => reach(event, event.npc, inspected);
const take = (event) => reach(event, event.npc, inspected);
const useItem = (event) => reach(event, event.target, (player, npc) => offer(player, npc, event.slot, event.itemId));

function show(player, ...entries) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(...entries));
}

function inspected(player) {
  const state = stateOf(player);
  if (state === PEARL) takePearl(player);
  else show(player, new core.StatementDialogue(0, state === OPEN ? EMPTY : SHUT));
}

function pearlFor(value) {
  const highAlchemy = Math.floor((value * 3) / 5);
  return core.ItemIdentifiers[PEARLS.find((pearl) => highAlchemy >= pearl.from).item];
}

function takePearl(player) {
  if (player.getInventory().getFreeSlots() < 1) return void player.sendMessage(NO_ROOM);
  const pearl = pearlFor(held(player).value);
  player.setAttribute(ATTRIBUTE, null);
  sendState(player);
  player.getInventory().forceAdd(player, new core.Item(pearl, 1));
  api.emitCustomEvent("collection-log:obtain", { player, itemId: pearl, amount: 1 });
  player.getSkillManager().addExperiences(core.Skill.SAILING,
    XP_PER_LEVEL * player.getSkillManager().getCurrentLevel(core.Skill.SAILING));
  show(player, new core.ItemStatementDialogue(0, pearl, OFFERS));
}

const unnoted = (itemId) => core.ItemDefinition.forId(core.ItemDefinition.forId(itemId).unNote());
const isPearl = (itemId) => PEARLS.some((pearl) => core.ItemIdentifiers[pearl.item] === itemId);
const holds = (player, slot, itemId) => player.getInventory().getItems()[slot]?.getId() === itemId;

function offer(player, npc, slot, itemId) {
  if (stateOf(player) !== OPEN) return void inspected(player);
  if (!holds(player, slot, itemId)) return;
  const definition = unnoted(itemId);
  if (isPearl(definition.getId())) return void show(player, new core.StatementDialogue(0, SPITS));
  if (!definition.isPlayerTradeable() || !definition.isAlchable()) return void player.sendMessage(REFUSED);
  const name = definition.getName();
  show(player,
    new core.ItemStatementDialogue(0, itemId, warning(name)),
    new core.OptionDialogue(1, {
      executeOption: (option) => {
        player.getDialogueManager().reset();
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) place(player, npc, slot, itemId, definition.getValue());
      },
    }, "Yes, put it in the clam.", "No, keep it.").setTitle(`${name}: Put it in the clam?`));
}

/** The choice's tick: the hand goes down; the next the item is gone; the one after, the clam is shut. */
function place(player, npc, slot, itemId, value) {
  const clam = clams.get(npc);
  if (!clam || clam.placing.has(player) || !Reach.onDeck(player)) return;
  clam.left = IDLE_TICKS;
  clam.placing.add(player);
  player.performAnimation(new core.Animation(ANIM_REACH_DOWN));
  Reach.later(npc, 1, () => {
    if (!Reach.onDeck(player) || stateOf(player) !== OPEN || !holds(player, slot, itemId)) {
      return void clam.placing.delete(player);
    }
    player.getInventory().deleteAtSlot(slot, 1);
    player.setAttribute(ATTRIBUTE, { value, placedAt: Date.now(), ripe: false });
    player.getPacketSender().sendVarbit(VALUE_VARBIT, value);
    playSound(player, SOUND_PICK);
    npc.performAnimation(new core.Animation(ANIM_CLOSE));
    playSound(player, SOUND_SHUT);
    Reach.later(npc, 1, () => {
      clam.placing.delete(player);
      if (!player.isRegistered()) return;
      sendState(player);
      show(player, new core.ItemStatementDialogue(0, itemId, PLACED));
    });
  });
}

module.exports = {
  GIANT_CLAM,
  ATTRIBUTE,
  clams,
  canMeet,
  spawn,
  onTick,
  onLogin,
  route,
  inspect,
  take,
  useItem,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
