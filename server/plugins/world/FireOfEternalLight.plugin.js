"use strict";

/**
 * Building a Fire of Eternal Light in an Old fire pit (Wiki: Old fire pit; Fire of Eternal Light). The pits
 * my2arm_fire_pit_mole, _lumb and _horrors (Mole Hole, Lumbridge Swamp Caves, Mos Le'Harmless Cave) are
 * multilocs on my2arm_fire_mole, _lumb and _horrors: 0 is the Old fire pit (op1 Build), 1 the fire. Darkness
 * reads the varbit, so a built fire lights its dark area for good.
 *
 * Wiki: Making Friends with My Arm done, 35 Construction (boostable), 66 Firemaking (not boostable), a hammer,
 * a saw and a tinderbox; 2 mahogany planks, 2 steel bars, 300 Te, 100 Efh and 50 Urt salt are used; 350
 * Construction and 300 Firemaking experience.
 *
 * rsprox_transcripts/226/01638.txt (my2arm_fire_pit_mole at 1748, 5237):
 * - tick 283, short of materials: the gamemessage below, nothing else.
 * - tick 400: my2arm_fire_mole 0 -> 1, human_poh_build, the planks, bars and salts gone, synth poh_build_wood,
 *   then fire_lit (delay 30), then 300 Firemaking and 350 Construction experience; no chat line.
 *
 * The quest line is the Wiki's (Old fire pit). No source gives a line for too low a level, or for a missing
 * tool on the Mole Hole, Lumbridge, Mos Le'Harmless, God Wars or Mort Myre pits, so those refuse with no
 * message. The Weiss pit's tool and materials lines are recorded (226/01633).
 *
 * The God Wars Dungeon pit (my2arm_fire_pit_gwd, on my2arm_fire_gwd) builds the Fire of Unseasonal Warmth
 * (Wiki: 60 Construction, 100 te, 50 efh and 300 urt salt, 600 Construction experience), which stops the chill
 * at the dungeon's entrance for its builder: it answers "chill:protect" inside the Wiki map's range. No capture
 * shows it being built, so it shares the other fires' animation and sounds.
 *
 * The Weiss pit (my2arm_herbpatch_fire) builds the Fire of Nourishment (Wiki: 35 Construction,
 * 100 efh, 50 te and 150 urt salt, 350 Construction experience). rsprox_transcripts/226/01633.txt:
 * no saw and hammer says "You need a saw and hammer in order to make furniture."; a hammer and saw
 * with no tinderbox says "You need a tinderbox to create a fire."; tools but short of salts says
 * "You need 2 Steel Bars, 2 Mahogany Planks, 50 Te Salt, 100 Efh Salt, and 150 Urt Salt to build this."
 * Lighting it opens the double item box (tinderbox and urt salt, zoom 400) "As you light the fire, a
 * leprechaun appears!", and smokepuff at height 15 with area sound 1930 plays on the Tool Leprechaun
 * already stood at 2848, 3930. The cache shows that fire only when my2arm_status is 205, so a completed
 * quest (200) is raised to 205. The Weiss herb patch cannot be used until then.
 *
 * The Mort Myre pit (my2arm_fire_pit_ghasts) builds the Fire of Dehumidification (Wiki: 50
 * Construction, Nature Spirit as well, 300 efh, 50 te and 100 urt salt, 500 Construction
 * experience). It stops the swamp decay timer and a Mort Myre ghast's attack. Temple Trekking
 * ghasts still rot food. No source gives this pit's short-of-materials line, so it refuses silently.
 */

const Hammers = require("../items/Hammers");
const Saws = require("../items/Saws");

const QUEST_KEY = "making_friends_with_my_arm";
const QUEST_MESSAGE = "You can't see what would burn very well here. Perhaps you should complete Making Friends with My Arm first.";
const MATERIALS_MESSAGE = "You need 2 Steel Bars, 2 Mahogany Planks, 300 Te Salt, 100 Efh Salt, and 50 Urt Salt to build this.";
const CONSTRUCTION_LEVEL = 35;
const FIREMAKING_LEVEL = 66;
const CONSTRUCTION_EXPERIENCE = 350;
const FIREMAKING_EXPERIENCE = 300;
/** synth poh_build_wood (938) and fire_lit (2596), the cache's sound names; no lookup by name exists. */
const BUILD_SOUND = 938;
const FIRE_LIT_SOUND = 2596;
const FIRE_LIT_SOUND_DELAY = 30;
const FURNITURE_LINE = "You need a saw and hammer in order to make furniture.";
const TINDERBOX_LINE = "You need a tinderbox to create a fire.";
const LEPRECHAUN_LINE = "As you light the fire, a leprechaun appears!";
/** The Tool Leprechaun already stood by the Weiss pit (npc-spawns id 8406). */
const LEPRECHAUN_TILE = { x: 2848, y: 3930, level: 0 };
const SMOKEPUFF_HEIGHT = 15;
const SMOKEPUFF_SOUND = 1930;
const SMOKEPUFF_RANGE = 4;

/** Each pit's loc, its varbit and the saved attribute that keeps it built. */
const PITS = [
  { loc: "my2arm_fire_pit_mole", varbit: "my2arm_fire_mole", attribute: "fire-of-eternal-light:mole-hole" },
  { loc: "my2arm_fire_pit_lumb", varbit: "my2arm_fire_lumb", attribute: "fire-of-eternal-light:lumbridge-swamp-caves" },
  { loc: "my2arm_fire_pit_horrors", varbit: "my2arm_fire_horrors", attribute: "fire-of-eternal-light:mos-le-harmless-cave" },
];
const WARMTH_PIT = {
  loc: "my2arm_fire_pit_gwd", varbit: "my2arm_fire_gwd", attribute: "fire-of-unseasonal-warmth:god-wars-dungeon",
  construction: 60, constructionExperience: 600, salts: { te: 100, efh: 50, urt: 300 },
  // ponytail: no source gives this pit's short-of-materials line, so it refuses silently.
  materialsMessage: null,
};
const NOURISHMENT_PIT = {
  loc: "my2arm_herbpatch_fire", varbit: "my2arm_status", attribute: "fire-of-nourishment:weiss",
  construction: 35, constructionExperience: 350, salts: { te: 50, efh: 100, urt: 150 },
  materialsMessage: null,
  // The quest's complete value is 200. The loc shows the fire only at 205.
  statusBefore: 200, statusValue: 205, stageAttribute: "quest.making_friends_with_my_arm.stage",
};
const DEHUMIDIFICATION_PIT = {
  loc: "my2arm_fire_pit_ghasts", varbit: "my2arm_fire_ghasts", attribute: "fire-of-dehumidification:mort-myre",
  construction: 50, constructionExperience: 500, salts: { te: 50, efh: 300, urt: 100 },
  materialsMessage: null, alsoQuest: "nature_spirit",
};
const EXTRA_PITS = [WARMTH_PIT, NOURISHMENT_PIT, DEHUMIDIFICATION_PIT];
/** The Weiss herb patch (the same box the growth model treats as disease-free). */
const WEISS_HERB = { minX: 2830, maxX: 2870, minY: 3920, maxY: 3950 };
/** The Fire of Unseasonal Warmth's range (Wiki map), plane 0. */
const WARMTH = { minX: 2880, maxX: 2943, minY: 3712, maxY: 3775 };

let api;
let core;
let ids;

function lookup() {
  if (ids) return ids;
  const { CacheDefinitions, ItemIdentifiers: I } = core;
  ids = {
    pits: new Map([...PITS, ...EXTRA_PITS].map((pit) => [CacheDefinitions.getLocId(pit.loc), { ...pit, varbitId: CacheDefinitions.getVarbitId(pit.varbit) }])),
    animation: new core.Animation(CacheDefinitions.getSeqId("human_poh_build")),
    materials: ({ te, efh, urt } = { te: 300, efh: 100, urt: 50 }) => [[I.MAHOGANY_PLANK, 2], [I.STEEL_BAR, 2], [I.TE_SALT, te], [I.EFH_SALT, efh], [I.URT_SALT, urt]],
  };
  return ids;
}

function questComplete(player, key = QUEST_KEY) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function hasTools(player) {
  return Hammers.holdsHammer(core, player) && Saws.holdsSaw(core, player)
    && player.getInventory().contains(core.ItemIdentifiers.TINDERBOX);
}

function hasLevels(player, pit) {
  const skills = player.getSkillManager();
  return skills.getCurrentLevel(core.Skill.CONSTRUCTION) >= (pit.construction ?? CONSTRUCTION_LEVEL)
    && skills.getMaxLevel(core.Skill.FIREMAKING) >= FIREMAKING_LEVEL;
}

function hasMaterials(player, pit) {
  const inventory = player.getInventory();
  return lookup().materials(pit.salts).every(([id, amount]) => inventory.getAmount(id) >= amount);
}

function saltsLine(salts) {
  return `You need 2 Steel Bars, 2 Mahogany Planks, ${salts.te} Te Salt, ${salts.efh} Efh Salt, and ${salts.urt} Urt Salt to build this.`;
}

/** lookup() copies each pit, so the Weiss checks match the loc, not the object. */
function isWeiss(pit) {
  return pit.loc === NOURISHMENT_PIT.loc;
}

/** Weiss names the missing tools, then the salts. The other pits stay silent on a missing tool. */
function refuseBuild(player, pit) {
  if (isWeiss(pit)) {
    if (!Hammers.holdsHammer(core, player) || !Saws.holdsSaw(core, player)) {
      player.sendMessage(FURNITURE_LINE);
      return true;
    }
    if (!player.getInventory().contains(core.ItemIdentifiers.TINDERBOX)) {
      player.sendMessage(TINDERBOX_LINE);
      return true;
    }
  }
  if (!hasLevels(player, pit) || (!isWeiss(pit) && !hasTools(player))) return true;
  if (!hasMaterials(player, pit)) {
    if (isWeiss(pit)) player.sendMessage(saltsLine(pit.salts));
    else if (pit.materialsMessage !== null) player.sendMessage(MATERIALS_MESSAGE);
    return true;
  }
  return false;
}

/** The recorded puff on the leprechaun's tile. He is already spawned; this does not add another. */
function showLeprechaun(player) {
  const { DialogueChainBuilder, DoubleItemStatementDialogue, ItemIdentifiers: I, CacheDefinitions, Graphic, Location, Sounds } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new DoubleItemStatementDialogue(0, I.TINDERBOX, I.URT_SALT, LEPRECHAUN_LINE)));
  const tile = new Location(LEPRECHAUN_TILE.x, LEPRECHAUN_TILE.y, LEPRECHAUN_TILE.level);
  player.getPacketSender().sendGraphic(Graphic.atHeight(CacheDefinitions.getSpotanimId("smokepuff"), SMOKEPUFF_HEIGHT), tile);
  Sounds.playAreaSound({
    soundId: SMOKEPUFF_SOUND, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: SMOKEPUFF_RANGE, source: player,
  });
}

function showFire(player, pit) {
  const sender = player.getPacketSender();
  if (pit.statusValue) {
    const stage = Number(player.getAttribute(pit.stageAttribute)) || 0;
    if (stage !== pit.statusBefore && stage !== pit.statusValue) return;
    player.setAttribute(pit.stageAttribute, pit.statusValue);
    sender.sendVarbit(pit.varbitId, pit.statusValue);
    return;
  }
  sender.sendVarbit(pit.varbitId, 1);
}

/** "Build" on an Old fire pit that is one of the three Eternal Light pits. */
function buildFire(event) {
  const { player, objectId } = event;
  const known = lookup();
  const pit = known.pits.get(objectId);
  if (!pit) return false;
  if (player.getAttribute(pit.attribute) === true) return true;
  if (!questComplete(player)) {
    player.sendMessage(QUEST_MESSAGE);
    return true;
  }
  if (pit.alsoQuest && !questComplete(player, pit.alsoQuest)) return true;
  if (refuseBuild(player, pit)) return true;
  const inventory = player.getInventory();
  for (const [id, amount] of known.materials(pit.salts)) inventory.delete(id, amount);
  player.setAttribute(pit.attribute, true);
  showFire(player, pit);
  player.performAnimation(known.animation);
  const sender = player.getPacketSender();
  sender.sendSound(BUILD_SOUND, 1, 0);
  sender.sendSound(FIRE_LIT_SOUND, 1, FIRE_LIT_SOUND_DELAY);
  if (isWeiss(pit)) showLeprechaun(player);
  const skills = player.getSkillManager();
  skills.addExperiences(core.Skill.FIREMAKING, FIREMAKING_EXPERIENCE);
  skills.addExperiences(core.Skill.CONSTRUCTION, pit.constructionExperience ?? CONSTRUCTION_EXPERIENCE);
  return true;
}

/** Varbits aren't saved: a built fire is sent again on login. */
function restoreFires({ player }) {
  for (const pit of lookup().pits.values()) {
    if (player.getAttribute(pit.attribute) === true) showFire(player, pit);
  }
}

/** `fire-pits:light-all` { player }: every pit built and lit for them (a Shattered Relics quest pack). */
function lightAll({ player }) {
  for (const pit of lookup().pits.values()) {
    player.setAttribute(pit.attribute, true);
    showFire(player, pit);
  }
}

/** `chill:protect` { player, protected }. */
function warmth(request) {
  const at = request.player.getLocation();
  if (request.player.getAttribute(WARMTH_PIT.attribute) !== true || at.getZ() !== 0) return;
  if (at.getX() >= WARMTH.minX && at.getX() <= WARMTH.maxX && at.getY() >= WARMTH.minY && at.getY() <= WARMTH.maxY) request.protected = true;
}

/** The Weiss herb patch stays closed until the Fire of Nourishment is built. */
function nourishPatch(request) {
  const patch = request.patch;
  if (patch?.type !== "HERB") return;
  if (patch.x < WEISS_HERB.minX || patch.x > WEISS_HERB.maxX || patch.y < WEISS_HERB.minY || patch.y > WEISS_HERB.maxY) return;
  if (request.player.getAttribute(NOURISHMENT_PIT.attribute) === true) return;
  request.allowed = false;
}

/** A built Fire of Dehumidification stops swamp decay and a Mort Myre ghast rotting food. */
function dehumidify(request) {
  if (request.player.getAttribute(DEHUMIDIFICATION_PIT.attribute) === true) request.protected = true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  for (const pit of [...PITS, ...EXTRA_PITS]) pluginApi.persistAttribute(pit.attribute, false);
  pluginApi.onCustomEvent("fire-pits:light-all", lightAll);
  pluginApi.onCustomEvent("chill:protect", warmth);
  pluginApi.onCustomEvent("swamp-decay:protect", dehumidify);
  pluginApi.onCustomEvent("swamp-decay:warded", dehumidify);
  pluginApi.onCustomEvent("fire-of-dehumidification:protect", dehumidify);
  pluginApi.onCustomEvent("farming:can-use-patch", nourishPatch);
}

module.exports = {
  name: "FireOfEternalLight",
  description: "Lets players build the Fires of Eternal Light, Nourishment, Dehumidification and Unseasonal Warmth in the Old fire pits.",
  members: true,
  _test: { buildFire, restoreFires, PITS, WARMTH_PIT, NOURISHMENT_PIT, DEHUMIDIFICATION_PIT, QUEST_MESSAGE, MATERIALS_MESSAGE },
  register(pluginApi) {
    attach(pluginApi);
    pluginApi.onObjectInteraction("Old fire pit", { Build: buildFire });
    pluginApi.onPlayerLogin(restoreFires);
  },
};
