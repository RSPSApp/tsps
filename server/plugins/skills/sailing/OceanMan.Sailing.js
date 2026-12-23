/**
 * Ocean Man, an ocean encounter (Wiki: Ocean Man, rev 15197447, and its transcript; five meetings in rsprox recordings
 * 940, 948 and 3467, rev 235-239, e.g. 235/940 t9937-9990). ClueTurtle.Sailing rolls the encounters.
 *
 * - He floats ahead for 100 ticks (sound 10969). Talk-to works from the deck, as EncounterReach.Sailing has it.
 * - After "Let me show you what I mean." the box closes and he crawls to the player, a tile every other tick, until he is
 *   beside them. "Give me your hand." the tick after (the same tick if it was a single tile), then one of seven cocktails, 1/7 each, and one of five last lines.
 * - He leaves the tick after his last line is closed. Until then he can be talked to afresh, for another (Wiki).
 * - With no room for it he says so instead of coming over, and stays.
 * Ours: he deals with one player at a time, any player aboard a boat near him, not only the one he came for; the last
 * lines' odds are even; and a Barracuda Trial has none.
 */
const { playSound } = require("./SailingContent.Sailing");
const Creatures = require("./seacombat/Creatures.SeaCombat");
const Reach = require("./EncounterReach.Sailing");

const OCEAN_MAN = 15116;
const NAME = "Ocean Man";
const LIFETIME_TICKS = 100;
const SOUND_ENCOUNTER = 10969;
const CRAWL_TICKS = 2;
/** He is beside the player this near. */
const BESIDE = 1;
/** Ours: how many tiles he follows a boat that is still under way. */
const MAX_CRAWL = 12;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** Chathead animations as recorded: chatcon1 for the player, chathap1 for him, chathap2 for a line of two rows. */
const PLAYER_ANIM = 575;
const MAN_ANIM = 567;
const MAN_ANIM_TWO_ROWS = 568;
const COCKTAILS = Object.freeze(["SHORT_GREEN_GUY", "BLURBERRY_SPECIAL", "FRUIT_BLAST", "PINEAPPLE_PUNCH", "DRUNK_DRAGON",
  "CHOC_SATURDAY", "WIZARD_BLIZZARD"]);
const BUSY = "He's busy with someone else.";
const him = (text, animation = MAN_ANIM) => ({ him: true, text, animation });
const you = (text) => ({ him: false, text, animation: PLAYER_ANIM });
/** The Wiki's five endings; the fourth and fifth are recorded, the fifth in these words (the Wiki: "Let's party 'til"). */
const ENDINGS = Object.freeze([
  [him("I once met a cyclops who sold some wonderful hand-made souvenirs.", MAN_ANIM_TWO_ROWS), you("That sounds lovely.")],
  [him("Nice boat."), you("It is, isn't it?")],
  [him("The gang's all here."), you("I can't stick around all day, I'm afraid.")],
  [him("A holiday is better if you bring a couple of goofy friends along.", MAN_ANIM_TWO_ROWS)],
  [him("We're going to party 'till we're purple.")],
]);

let api;
let core;
/** Ocean Man npc -> `{ left, with, crawling, walking }`: `left` his ticks to go, `with` the player he is dealing with. */
const men = new Map();

function spawn(player, tile) {
  const npc = api.spawnNpc({ id: OCEAN_MAN, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0 });
  if (!npc) return null;
  men.set(npc, { left: LIFETIME_TICKS, with: undefined, crawling: false });
  playSound(player, SOUND_ENCOUNTER);
  return npc;
}

function remove(npc) {
  men.delete(npc);
  npc.setScriptedMovement?.(false);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, false);
  if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
}

function onTick() {
  for (const [npc, man] of men) {
    man.left--;
    // Walking off closes the conversation; a line left open ashore doesn't hold him.
    if (man.with && !man.crawling && !(Reach.onDeck(man.with) && man.with.getDialogueManager().isActive())) man.with = undefined;
    if (!npc.isRegistered?.()) men.delete(npc);
    else if (man.left <= 0 && !man.with) remove(npc);
  }
}

function route(event) {
  if (men.has(event.npc)) Reach.fromDeck(event);
}

function talk(event) {
  const { player, npc } = event;
  const man = men.get(npc);
  if (!man) return false;
  event.handled = true;
  if (man.walking === player || !core.BoatManager.getBoatAboard(player)) return true;
  Reach.approach(player, npc, man, () => men.has(npc), () => greet(player, npc, man));
  return true;
}

/** Shows `lines` one after another, then runs `after`. */
function say(player, lines, after) {
  const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue } = core;
  const entries = lines.map((line, index) => (line.him ? new NpcDialogue(index, OCEAN_MAN, line.text, NAME, line.animation)
    : line.text ? new PlayerDialogue(index, line.text, line.animation) : line.entry(index)));
  if (after) entries.push(new ActionDialogue(entries.length, { execute: after }));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(...entries));
}

function closeChat(player) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
}

/** Whether he is still dealing with the player; otherwise closes the line they left open. */
function goesOn(player, npc, man) {
  if (men.get(npc) === man && man.with === player && Reach.onDeck(player)) return true;
  if (man.with === player) man.with = undefined;
  closeChat(player);
  return false;
}

function greet(player, npc, man) {
  if (!men.has(npc)) return;
  if (man.with && man.with !== player) return void player.sendMessage(BUSY);
  if (man.crawling) return;
  man.with = player;
  say(player, [you("Hello. Do you need any help?"), him("Just soaking up the thirst of the land, man."), you("Is that a no?"),
    him("Let me show you what I mean.")], () => {
    if (!goesOn(player, npc, man)) return;
    if (!hasRoom(player)) return void say(player, [him("You need to make some room, man.")]);
    closeChat(player);
    man.crawling = true;
    npc.setCrawling?.(true);
    npc.setScriptedMovement?.(true);
    npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
    crawl(player, npc, man, MAX_CRAWL);
  });
}

const hasRoom = (player) => player.getInventory().getFreeSlots() > 0;

function distance(player, npc) {
  const at = npc.getLocation();
  const from = core.BoatManager.rootLocation(player);
  return Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
}

/** He comes a tile nearer every other tick, and speaks the tick after the one that brings him beside the player, or at once if that is the first. */
function crawl(player, npc, man, stepsLeft) {
  if (men.get(npc) !== man) return;
  if (!Reach.onDeck(player) || stepsLeft <= 0) {
    man.crawling = false;
    man.with = undefined;
    return;
  }
  const tiles = distance(player, npc);
  const towards = core.BoatManager.rootLocation(player);
  if (tiles <= BESIDE || !Creatures.step(npc, towards.getX(), towards.getY())) return void giveHand(player, npc, man);
  const there = tiles - 1 <= BESIDE;
  if (there && stepsLeft === MAX_CRAWL) return void giveHand(player, npc, man);
  Reach.later(npc, there ? 1 : CRAWL_TICKS, () => (there ? giveHand(player, npc, man) : crawl(player, npc, man, stepsLeft - 1)));
}

function giveHand(player, npc, man) {
  man.crawling = false;
  if (!Reach.onDeck(player)) return void (man.with = undefined);
  say(player, [him("Give me your hand.")], () => giveDrink(player, npc, man));
}

function giveDrink(player, npc, man, random = Math.random) {
  if (!goesOn(player, npc, man)) return;
  if (!hasRoom(player)) return void say(player, [him("You need to make some room, man.")]);
  const cocktail = core.ItemIdentifiers[COCKTAILS[Math.floor(random() * COCKTAILS.length)]];
  player.getInventory().forceAdd(player, new core.Item(cocktail, 1));
  const box = { entry: (index) => new core.ItemStatementDialogue(index, cocktail, "The man in the ocean hands you a drink.") };
  say(player, [box, you("I don't understand."), ...ENDINGS[Math.floor(random() * ENDINGS.length)]], () => {
    if (!goesOn(player, npc, man)) return;
    closeChat(player);
    Reach.later(npc, 1, () => remove(npc));
  });
}

module.exports = {
  OCEAN_MAN,
  NAME,
  COCKTAILS,
  men,
  spawn,
  onTick,
  route,
  talk,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
