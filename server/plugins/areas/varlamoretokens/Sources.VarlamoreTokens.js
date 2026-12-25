/**
 * Where the seven red tokens come from (Wiki, Token (Varlamore), and Transcript:Token (Varlamore) for the words).
 *
 * - Colosseum: completing wave 3 with a partyhat (not the silver one) worn before that wave's start menu appears. The
 *   wave's loot is rolled then, so the token joins it and is kept or lost with it.
 * - Buffalo: the one that respawns in the pen by 1614,3092, killed in gloves that keep nettles off.
 * - Digging at 1500,3064.
 * - Mining a calcified rock while Scape Main plays.
 * - Pickpocketing the citizen in the house south-east of the Sunrise Palace while she stands west of the food basket: the
 *   Wiki's picture has her on 1691,3130, beside the Food pot the map has on 1692,3130.
 * - Fishing for bream in the Streambound Cavern with the Quest List sorted by Storyline.
 * - Breaking down blessed bat bones, anywhere.
 *
 * Ours: a "Partyhat & specs" doesn't count.
 */
const Common = require("./Common.VarlamoreTokens");

const COLOSSEUM = "Fortis Colosseum";
const TOKEN_WAVE = 3;
const SILVER_PARTYHAT = "Silver partyhat";
/** The buffalo's own spawn (npc-spawns.json): two tiles wide, its north-east tile is the Wiki's 1614,3092. */
const BUFFALO_SPAWN = [1613, 3091, 0];
const DIG_TILE = [1500, 3064, 0];
/** Any dig's (items/Spade.plugin.js), which doesn't run once a dig is claimed. */
const DIG_ANIMATION = 830;
const DIG_SOUND = 1470;
const DUG_UP = "You dig up a small token.";
const TRACK = "Scape Main";
const CALCIFIED_ROCKS = "Calcified rocks";
const CITIZEN = "Citizen";
const CITIZEN_TILE = [1691, 3130, 0];
/** The Streambound Cavern's two bream spots (Wiki, Fishing spot (river)). */
const STREAMBOUND_SPOTS = [[1501, 9698], [1521, 9689]];
const SORT_VARBIT = "questlist_sort_type";
/** "Storyline" in the setting's own list (cache enum 4244). */
const SORT_STORYLINE = 5;

function isAt(location, [x, y, z]) {
  return location.getX() === x && location.getY() === y && location.getZ() === z;
}

function wearsPartyhat(player) {
  const { Equipment, ItemDefinition } = Common.core();
  const id = player.getEquipment().getItems()[Equipment.HEAD_SLOT]?.getId() ?? -1;
  const name = id > 0 ? ItemDefinition.forId(id).getName() : "";
  return /partyhat$/i.test(name) && name !== SILVER_PARTYHAT;
}

function onColosseumLoot({ player, source, wave, drops }) {
  if (source !== COLOSSEUM || wave !== TOKEN_WAVE || !wearsPartyhat(player) || !Common.hasToken(player, "colosseum")) return;
  drops.push({ id: Common.tokenOf("colosseum"), amount: 1, meta: Common.newCopy() });
}

/** "npc-drops:add": the token lies with the buffalo's other drops. */
function onBuffaloDrops({ player, npc, drops }) {
  if (npc?.getId() !== Common.core().NpcIdentifiers.BUFFALO || !isAt(npc.getSpawnPosition(), BUFFALO_SPAWN)) return;
  if (!Common.hasToken(player, "buffalo")) return;
  const gloves = { player, protects: false };
  Common.api().emitCustomEvent("nettles:gloves-worn", gloves);
  if (!gloves.protects) return;
  drops.push({ itemId: Common.tokenOf("buffalo"), amount: 1, meta: Common.newCopy() });
  player.sendMessage("The buffalo drops a small token.");
}

/** Returns false (the click goes on to other digs) unless a token came up. */
function onDig({ player }) {
  if (!isAt(player.getLocation(), DIG_TILE) || !Common.find(player, "digging")) return false;
  const { Animation, DialogueChainBuilder, ItemStatementDialogue, EndDialogue, Sound, Sounds } = Common.core();
  player.performAnimation(new Animation(DIG_ANIMATION));
  Sounds.sendSound(player, new Sound(DIG_SOUND, 1, 0, 0));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, Common.tokenOf("digging"), DUG_UP))
    .add(new EndDialogue(1)));
  return true;
}

function onMined({ player, objectId }) {
  // A shooting star reports no loc.
  if (objectId == null || Common.core().CacheDefinitions.getObject(objectId)?.name !== CALCIFIED_ROCKS) return;
  const playing = { player, name: null };
  Common.api().emitCustomEvent("music:now-playing", playing);
  if (playing.name === TRACK) Common.find(player, "mining", "You find a small token while mining.");
}

function onPickpocketed({ player, npc }) {
  if (npc?.getDefinition().getName() !== CITIZEN || !isAt(npc.getLocation(), CITIZEN_TILE)) return;
  Common.find(player, "pickpocketing", "You find a small token while pickpocketing.");
}

function onBreamCaught({ player, spot }) {
  if (!STREAMBOUND_SPOTS.some(([x, y]) => spot.tile[0] === x && spot.tile[1] === y)) return;
  const sort = player.getPacketSender().getVarbit(Common.core().CacheDefinitions.getVarbitId(SORT_VARBIT));
  if (sort === SORT_STORYLINE) Common.find(player, "fishing", "You find a small token while fishing.");
}

function onBonesBroken({ player, itemId }) {
  if (itemId !== Common.core().ItemIdentifiers.BLESSED_BAT_BONES) return;
  Common.find(player, "bones", "You find a small token while breaking down bones.");
}

function attach(api) {
  api.onCustomEvent("drops:rolled", onColosseumLoot);
  api.onCustomEvent("npc-drops:add", onBuffaloDrops);
  api.onItemAction("Spade", { Dig: onDig });
  api.onItemAction("Eastfloor spade", { Dig: onDig });
  api.onCustomEvent("mining:success", onMined);
  api.onCustomEvent("thieving:looted", onPickpocketed);
  api.onCustomEvent("river-fishing:caught", onBreamCaught);
  api.onCustomEvent("blessed-bones:broken", onBonesBroken);
}

module.exports = { attach };
