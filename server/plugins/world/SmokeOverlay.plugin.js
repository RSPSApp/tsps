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
 * well's answer sends no varbit (3009), so the Smoke Dungeon's is a saved attribute here.
 */
const AtmosphereOverlay = require("./AtmosphereOverlay");
const SMOKE_DEVIL_DATA = require("../bosses/data/thermonuclear-smoke-devil.json");

const SMOKE_OVERLAY = 313;
const FAMILY = [SMOKE_OVERLAY];
const SMOKE_DEVIL_TOGGLE = "slayer_smoke_toggle";
const SMOKE_DUNGEON_HIDDEN = "smoke-overlay:smoke-dungeon-hidden";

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
    hidden: (player) => smokeDevilToggle(player) === 1,
    setHidden: (player, hidden) => slayerState().setVarbit(player, SMOKE_DEVIL_TOGGLE, hidden ? 1 : 0),
  },
];

let core = null;

function slayerState() {
  return require("../skills/slayer/State.Slayer");
}

function smokeDevilToggle(player) {
  const id = core.CacheDefinitions.getVarbitId(SMOKE_DEVIL_TOGGLE);
  return id == null ? 0 : Number(player.getPacketSender().getVarbit(id) ?? 0);
}

/** The smoky place at `location`, or null. */
function placeAt(location) {
  if (!location || location.getZ() !== 0) return null;
  const x = location.getX();
  const y = location.getY();
  return PLACES.find((place) => place.boxes.some((box) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY)) ?? null;
}

/** Players whose screen this plugin has smoked (so leaving clears it, and no one else is asked). */
const smoked = new WeakSet();

/** Every tick: the smoke while in a smoky place with it on, none otherwise. */
function process({ player }) {
  const place = placeAt(player.getLocation?.());
  if (place && !place.hidden(player)) {
    smoked.add(player);
    AtmosphereOverlay.hold(player, SMOKE_OVERLAY, FAMILY);
  } else if (smoked.has(player)) {
    if (AtmosphereOverlay.hold(player, null, FAMILY)) smoked.delete(player);
  }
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
  placeAt,
  process,
  ask,
  PLACES,
  SMOKE_OVERLAY,
  TURN_OFF,
  TURN_ON,
  SMOKE_DUNGEON_HIDDEN,
  register(api) {
    core = api.core;
    api.persistAttribute(SMOKE_DUNGEON_HIDDEN, false);
    api.onPlayerProcess(process);
    api.onObjectInteraction("Smokey well", { Smoke: (event) => ask(PLACES[0], event) });
    api.onObjectInteraction("Smoky cave", { Smoke: (event) => ask(PLACES[1], event) });
  },
};
