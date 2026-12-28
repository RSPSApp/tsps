"use strict";

const { api, Animation, DialogueChainBuilder, ActionDialogue, NpcDialogue, PlayerDialogue, OptionDialogue } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Data = require("./Data.Construction");
const House = require("./House.Construction");

// The superior garden's spirit tree and fairy ring are the world networks' own: the furniture
// only hands the player to SpiritTrees / FairyRings (rsprox captures show the same menus and dials).
//
// A spade turns a spirit tree or a spirit tree & fairy ring (rsprox.net 2884, rev 230, 17 Apr 2025;
// Wiki update 22 Jan 2025). Outside building mode the game message is
// "You must be in building mode to try rotating the tree." In building mode the chat asks
// "Which direction would you like to rotate the tree?" with "Clockwise." / "Anti-clockwise." /
// "180 degrees." The first time, the tree objects through the long dialogue while the player digs
// (human_dig); after that, the house save's spiritTreeUprooted (and varbit poh_spirit_tree_uprooted)
// makes the short "Oh please no..." dialogue play, including after a relog. The turn is stored
// apart from the hotspot face, so removing the tree still finds it.
// The tree is 2x2, so the turn does not move its tile or the house landing.

function inHouse(event) {
  return House.houseFor(event.player) !== null;
}

function forward(name) {
  return (event) => {
    if (!inHouse(event)) return false;
    api.emitCustomEvent(name, { player: event.player, subOpId: event.subOpId, location: event.location, ...event.location });
    return true;
  };
}

const SPIRIT_TREE = forward("spirit-trees:open");
const SPIRIT_TREE_LAST = forward("spirit-trees:last-destination");
const RING_ZANARIS = forward("fairy-rings:zanaris");
const RING_CONFIGURE = forward("fairy-rings:configure");
const RING_LAST = forward("fairy-rings:last-destination");
const RING_FAVOURITES = forward("fairy-rings:favourites");

const SPADE = Ids.obj("spade");
const TREE_HEAD = Ids.npc("treevillage_small_spirittree");
const DIG = Ids.seq("human_dig");
const UPROOTED = Ids.varbit("poh_spirit_tree_uprooted");
const TREE_KEYS = new Set(["SPIRIT_TREE", "SPIRIT_TREE_AND_FAIRY_RING"]);
const BUILDING_MODE = "You must be in building mode to try rotating the tree.";
const PROMPT = "Which direction would you like to rotate the tree?";
const DIRECTIONS = ["Clockwise.", "Anti-clockwise.", "180 degrees."];
const TURNS = [1, 3, 2];
const SPEAKER = "Spirit Tree";
const FIRST_LINES = [
  { dig: true },
  { npc: "What are you doing?" },
  { player: "Err... I thought I'd turn you around a bit." },
  { dig: true },
  { npc: "Turn... Turn me around? Are you uprooting me?!" },
  { player: "Err... Yes, well, I need to in order to-" },
  { npc: "What reason could you possibly have to rotate me?!" },
  { player: "I thought you might look nicer facing the other way." },
  { npc: "Look... Nicer?! I'm a living being!" },
  { dig: true },
  { npc: "Argh! My connection to the Anima Mundi! The pain!" },
  { dig: true },
  { npc: "This is unconscionable! I am not an object! I am a<br>sentient creature with hopes and dreams!" },
  { dig: true, turn: true },
  { player: "All done. See, that wasn't so bad." },
  { npc: "The pain... I can feel parts of me fading away... oh<br>Guthix..." },
];
const AGAIN_LINES = [
  { npc: "Oh please no... Not again..." },
  { dig: true, turn: true },
  { player: "All done. See, that wasn't so bad." },
  { npc: "The pain... I can feel parts of me fading away... oh<br>Guthix..." },
];

function treeStillThere(player, house, furniture) {
  return House.houseFor(player) === house && house.furnitureEntries().some(row => row.furniture === furniture);
}

/** The dig between two lines. `delta` is the turn applied on the last dig, once the tree is uprooted. */
function dig(player, house, furniture, delta) {
  return {
    execute() {
      if (treeStillThere(player, house, furniture)) {
        player.performAnimation(new Animation(DIG));
        if (delta != null && House.isBuildingMode(player)) {
          furniture.turn = ((furniture.turn || 0) + delta) & 3;
          house.save.spiritTreeUprooted = true;
          player.getPacketSender().sendVarbit(UPROOTED, 1);
          House.saveHouse(house);
          house.redrawFurniture();
        }
      }
      player.getDialogueManager().advance();
    },
  };
}

function rotateDialogue(player, house, furniture, delta, lines) {
  const chain = new DialogueChainBuilder();
  lines.forEach((line, index) => {
    if (line.dig) chain.add(new ActionDialogue(index, dig(player, house, furniture, line.turn ? delta : null)));
    else if (line.player) chain.add(new PlayerDialogue(index, line.player));
    else chain.add(new NpcDialogue(index, TREE_HEAD, line.npc, SPEAKER));
  });
  player.getDialogueManager().startDialogues(chain);
}

function chooseDirection(player, house, furniture, option) {
  const delta = TURNS[Number(option) - 1];
  if (delta == null) {
    player.getPacketSender().sendInterfaceRemoval();
    return;
  }
  const lines = house.save.spiritTreeUprooted ? AGAIN_LINES : FIRST_LINES;
  rotateDialogue(player, house, furniture, delta, lines);
}

function useSpade(event) {
  if (event.itemId !== SPADE) return false;
  const house = House.houseFor(event.player);
  if (!house) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (!furniture || !TREE_KEYS.has(furniture.buildableKey)) return false;
  const { player } = event;
  if (house.owner !== player || !House.isBuildingMode(player)) {
    player.sendMessage(BUILDING_MODE);
    return true;
  }
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
    executeOption: option => chooseDirection(player, house, furniture, option),
  }, ...DIRECTIONS).setTitle(PROMPT)));
  return true;
}

function onSpade(event) {
  if (useSpade(event)) event.handled = true;
}

/** The uprooted flag lives on the house save. Login and entering the house send the varbit again. */
function syncSpiritTreeUprooted(player) {
  const saved = player.getAttribute(Data.HOUSE_ATTRIBUTE);
  if (saved?.spiritTreeUprooted) player.getPacketSender().sendVarbit(UPROOTED, 1);
}

function onHouseEnter(player, house) {
  if (house?.owner === player) syncSpiritTreeUprooted(player);
}

function attachSuperiorGarden(api) {
  api.onPlayerLogin(({ player }) => syncSpiritTreeUprooted(player));
  api.onItemOnObject(onSpade, { noted: false });
  api.onObjectInteraction("Spirit Tree", { Travel: SPIRIT_TREE, "Last-destination": SPIRIT_TREE_LAST });
  // Goblin decorations: Christmas-Spirit Tree (xmas20_poh_spirit_tree) keeps Travel / Last-destination.
  api.onObjectInteraction("Christmas-Spirit Tree", { Travel: SPIRIT_TREE, "Last-destination": SPIRIT_TREE_LAST });
  api.onObjectInteraction("Fairy Ring", { Zanaris: RING_ZANARIS, Configure: RING_CONFIGURE, "Last-destination": RING_LAST, Favourites: RING_FAVOURITES });
  // Plain and goblin-decorated spirit tree & fairy ring share the cache name "Spiritual Fairy Tree".
  api.onObjectInteraction("Spiritual Fairy Tree", {
    Tree: SPIRIT_TREE, "Ring-Zanaris": RING_ZANARIS, "Ring-configure": RING_CONFIGURE, "Ring-last-destination": RING_LAST,
  });
}

Object.assign(module.exports, { attachSuperiorGarden, onHouseEnter });
