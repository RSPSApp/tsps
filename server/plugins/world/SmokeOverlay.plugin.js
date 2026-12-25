/**
 * The smoke on the screen in the Smoke Dungeon and the Smoke Devil Dungeon, and the "Smoke" option
 * that turns it off or back on.
 *
 * Live: smokeoverlay (313) opens in overlay_atmosphere as the player arrives in either dungeon and
 * closes as they leave, worn mask or not (rsprox 3009, rev 231: four descents of the Smokey well,
 * the first with a water circlet on the head, the last with a Slayer helmet (i), each with the
 * overlay; Leagues VI 1161 and 1158 in the Smoke Devil Dungeon). The Thermonuclear boss room has its
 * own crevice and shows none (1161: the overlay comes back each time the player steps out of it).
 *
 * The option (Wiki, Smoke Dungeon and Smoke Devil Dungeon: the smoke overlay "can be toggled on and
 * off" by right-clicking the well or the cave entrance): a chat menu, as recorded (3009, 1161):
 *   "Do you want to turn the smoke overlay off?" "Yes, hide the smoke overlay.|No, leave it on."
 *   "Do you want to turn the smoke overlay back on?" "Yes, turn the smoke overlay on.|No, leave it off."
 * The Smoke Devil Dungeon keeps the choice in varbit slayer_smoke_toggle (298, 1 hidden: 1161 sets
 * it on "Yes"; 4099 logs in with it set and never sees the overlay), saved with Slayer's varps. The
 * well's answer sends no varbit (3009), so the Smoke Dungeon's is a saved attribute here. On a world
 * without the Slayer plugin, which owns that varbit, the cave's choice is a saved attribute too.
 *
 * The Smoke Dungeon is an area of this plugin's. The Smoke Devil Dungeon already is one, with its task
 * rule (Area.ThermonuclearSmokeDevil.js), and an actor holds one area: that one passes its ticks and
 * exits on ("smoke-overlay:process", "smoke-overlay:leave" { player }). A world without the
 * boss plugin gets this plugin's own area for it, registered as the plugins finish loading: the
 * Wilderness's map-wide area on a PvP world comes later, at startup, and the first match wins.
 */
const AtmosphereOverlay = require("./AtmosphereOverlay");
const SMOKE_DEVIL_DATA = require("../bosses/data/thermonuclear-smoke-devil.json");

const SMOKE_OVERLAY = 313;
const FAMILY = [SMOKE_OVERLAY];
const BOSS_PLUGIN = "ThermonuclearSmokeDevil";
const SMOKE_DEVIL_TOGGLE = "slayer_smoke_toggle";
const SMOKE_DUNGEON_HIDDEN = "smoke-overlay:smoke-dungeon-hidden";
/** The cave's choice on a world without Slayer. */
const SMOKE_DEVIL_HIDDEN = "smoke-overlay:smoke-devil-dungeon-hidden";

const TURN_OFF = { title: "Do you want to turn the smoke overlay off?", yes: "Yes, hide the smoke overlay.", no: "No, leave it on." };
const TURN_ON = { title: "Do you want to turn the smoke overlay back on?", yes: "Yes, turn the smoke overlay on.", no: "No, leave it off." };

/** Each smoky place: its boxes (plane 0) and where its choice is kept. */
const PLACES = [
  {
    name: "Smoke Dungeon",
    // The Desert Treasure I smoke zone (SmokeDungeon.DesertTreasureI.js).
    boxes: [{ minX: 3200, maxX: 3327, minY: 9340, maxY: 9407 }],
    hidden: (player) => player.getAttribute(SMOKE_DUNGEON_HIDDEN) === true,
    setHidden: (player, hidden) => player.setAttribute(SMOKE_DUNGEON_HIDDEN, hidden),
  },
  {
    name: "Smoke Devil Dungeon",
    // The dungeon outside the boss room (Area.ThermonuclearSmokeDevil.js).
    boxes: SMOKE_DEVIL_DATA.dungeon,
    hidden: (player) => smokeDevilToggle(player) === 1 || player.getAttribute(SMOKE_DEVIL_HIDDEN) === true,
    setHidden: setSmokeDevilHidden,
  },
];
const [SMOKE_DUNGEON, SMOKE_DEVIL_DUNGEON] = PLACES;

let core = null;
let pluginApi = null;
let wildernessRules = null;

function smokeDevilToggle(player) {
  const id = core.CacheDefinitions.getVarbitId(SMOKE_DEVIL_TOGGLE);
  return id == null ? 0 : Number(player.getPacketSender().getVarbit(id) ?? 0);
}

/** Slayer sets and saves its varbit; without that plugin the choice is kept here. */
function setSmokeDevilHidden(player, hidden) {
  const request = { player, hidden, handled: false };
  pluginApi.emitCustomEvent("slayer:smoke-toggle", request);
  player.setAttribute(SMOKE_DEVIL_HIDDEN, !request.handled && hidden);
}

/** Every tick in a smoky place: the smoke, unless the player has hidden it. */
function showSmoke(player, place) {
  AtmosphereOverlay.hold(player, place.hidden(player) ? null : SMOKE_OVERLAY, FAMILY);
}

/** Out of the smoke. A transition's fade in the slot has already replaced it. */
function clearSmoke(player) {
  AtmosphereOverlay.hold(player, null, FAMILY);
}

/** The Wilderness plugin's area rules, for a PvP world's map-wide zone; asked on first use. */
function rules() {
  if (!wildernessRules) {
    const request = { rules: null };
    pluginApi.emitCustomEvent("wilderness:rules", request);
    wildernessRules = request.rules;
  }
  return wildernessRules;
}

function createSmokyArea(place) {
  const { Area, Boundary } = core;
  class SmokyArea extends Area {
    getName() {
      return place.name;
    }

    process(mobile) {
      rules()?.process(mobile);
      if (mobile.isPlayer()) showSmoke(mobile.getAsPlayer(), place);
    }

    postEnter(mobile) {
      rules()?.postEnter(mobile);
    }

    postLeave(mobile, logout) {
      rules()?.postLeave(mobile, logout);
      if (mobile.isPlayer()) clearSmoke(mobile.getAsPlayer());
    }

    canAttack(attacker, target, method) {
      return rules()?.canAttack(attacker, target, method) ?? null;
    }

    canTeleport(player, wildernessLevelLimit) {
      return rules()?.canTeleport(player, wildernessLevelLimit) ?? null;
    }

    npcAggressionTolerance(player, npc) {
      return rules()?.npcAggressionTolerance(player, npc) ?? null;
    }
  }
  return new SmokyArea(place.boxes.map((box) => new Boundary(box.minX, box.maxX, box.minY, box.maxY, 0)));
}

/** "plugins:loaded" { names }: the Smoke Devil Dungeon's own area, where the boss plugin doesn't bring one. */
function registerSmokeDevilDungeon({ names }) {
  if (!names.has(BOSS_PLUGIN)) pluginApi.registerArea(createSmokyArea(SMOKE_DEVIL_DUNGEON));
}

/** The "Smoke" option on the well or the cave entrance. */
function ask(place, { player }) {
  const { DialogueChainBuilder, OptionDialogue } = core;
  const hidden = place.hidden(player);
  const lines = hidden ? TURN_ON : TURN_OFF;
  const chain = new DialogueChainBuilder();
  chain.add(new OptionDialogue(0, {
    executeOption(option) {
      if (Number(option) === 1) place.setHidden(player, !hidden);
      player.getPacketSender().sendInterfaceRemoval();
    },
  }, lines.yes, lines.no).setTitle(lines.title));
  player.getDialogueManager().startDialogues(chain);
  return true;
}

module.exports = {
  name: "SmokeOverlay",
  description: "The smoke overlay in the Smoke Dungeon and the Smoke Devil Dungeon, and the Smoke option on the Smokey well and the Smoky cave that hides it or brings it back.",
  members: true,
  SMOKE_OVERLAY,
  TURN_OFF,
  TURN_ON,
  SMOKE_DUNGEON_HIDDEN,
  SMOKE_DEVIL_HIDDEN,
  register(api) {
    core = api.core;
    pluginApi = api;
    wildernessRules = null;
    api.persistAttribute(SMOKE_DUNGEON_HIDDEN, false);
    api.persistAttribute(SMOKE_DEVIL_HIDDEN, false);
    api.registerArea(createSmokyArea(SMOKE_DUNGEON));
    api.onCustomEvent("plugins:loaded", registerSmokeDevilDungeon);
    api.onCustomEvent("smoke-overlay:process", ({ player }) => showSmoke(player, SMOKE_DEVIL_DUNGEON));
    api.onCustomEvent("smoke-overlay:leave", ({ player }) => clearSmoke(player));
    api.onObjectInteraction("Smokey well", { Smoke: (event) => ask(SMOKE_DUNGEON, event) });
    api.onObjectInteraction("Smoky cave", { Smoke: (event) => ask(SMOKE_DEVIL_DUNGEON, event) });
  },
};
