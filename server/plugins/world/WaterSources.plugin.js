/**
 * Filling empty containers at water sources (https://oldschool.runescape.wiki/w/Water_source).
 *
 * Using a Jug, Vial, Bucket, Bowl, Empty cup, Empty fishbowl or a waterskin that isn't full on a
 * fountain, sink, well, pump, tap or water barrel fills one container per tick until none are
 * left (rsprox captures 1692, 1693, 3159, 4288). Every fill plays human_pickuptable and synth
 * 2609 (2615 at a well); only the first sends the message, "You fill the vial from the
 * fountain.", or just "You fill the jug." at a pump. No capture has a waterskin: it is filled
 * the same way.
 *
 * Ancient fountainheads are water sources in their Regular (Neypotzli's entrance, Fortis temple
 * crypt) and Blue Moon (the Blue Moon's chamber, Kualti headquarters) versions
 * (https://oldschool.runescape.wiki/w/Ancient_fountainhead). Ours: the fill line is the bare
 * "You fill the jug.", as at a pump. The Blood Moon's red and the Eclipse Moon's yellow liquid
 * fill nothing: the player remarks on it, once per kind of container
 * (https://oldschool.runescape.wiki/w/Transcript:Ancient_fountainhead). The Ruins of Mokhaiotl
 * version is not in that transcript and does nothing.
 *
 * It lives in plugins/world so it loads after the quest and minigame plugins: their own
 * handlers for one particular source (Taste of Hope's dry fountain, The Mess's sink,
 * Fremennik Trials' tap) run first and keep the click when they take it.
 */

const FILL_ANIMATION = 832; // human_pickuptable
const FILL_SOUND = 2609;
const WELL_FILL_SOUND = 2615;

// Loc name (lowercase) -> the words after "You fill the <container>"; null is a pump's bare
// "You fill the jug.".
const WATER_SOURCES = new Map([
  ["fountain", "from the fountain"],
  ["sink", "from the sink"],
  ["gold sink", "from the sink"],
  ["well", "from the well"],
  ["tap", "from the tap"],
  ["water barrel", "from the water barrel"],
  ["water pump", null],
  ["waterpump", null],
  ["pump and drain", null],
  ["pump and tub", null],
]);

let api;
let core;
let FILLED_BY_EMPTY;
let SOURCE_LOCS;
let STAINED_LOCS;
let STAINED_LINES;

function defineContainers({ ItemIdentifiers: Items }) {
  FILLED_BY_EMPTY = new Map([
    [Items.JUG, { filled: Items.JUG_OF_WATER, noun: "jug" }],
    [Items.VIAL, { filled: Items.VIAL_OF_WATER, noun: "vial" }],
    [Items.BUCKET, { filled: Items.BUCKET_OF_WATER, noun: "bucket" }],
    [Items.BOWL, { filled: Items.BOWL_OF_WATER, noun: "bowl" }],
    [Items.EMPTY_CUP, { filled: Items.CUP_OF_WATER, noun: "cup" }],
    [Items.EMPTY_FISHBOWL, { filled: Items.FISHBOWL, noun: "fishbowl" }],
    // A player-owned house's kettle (rsprox captures: "You fill the kettle from the sink.").
    [Items.KETTLE, { filled: Items.FULL_KETTLE, noun: "kettle" }],
    // Wiki: a water source refills a waterskin to four doses, whatever it held.
    ...[Items.WATERSKIN_0_, Items.WATERSKIN_1_, Items.WATERSKIN_2_, Items.WATERSKIN_3_]
      .map((skin) => [skin, { filled: Items.WATERSKIN_4_, noun: "waterskin" }]),
  ]);
}

// Container -> what the player says on using it on a red or yellow fountainhead.
function defineStainedLines({ ItemIdentifiers: Items }) {
  const line = (text, ...ids) => ids.map((id) => [id, text]);
  STAINED_LINES = new Map([
    ...line("I don't even want to know what a stew made with that water would taste like.", Items.BOWL),
    ...line("I think that might stain the wood... Best not to do that.", Items.BUCKET),
    ...line("I don't think I can make tea with that.", Items.EMPTY_CUP),
    ...line("I don't think that's wine...", Items.JUG),
    ...line("That water doesn't look great... Best not to do that.", Items.VIAL),
    ...line("I don't think there are many plants that would appreciate that kind of water...",
      Items.WATERING_CAN, Items.WATERING_CAN_1_, Items.WATERING_CAN_2_, Items.WATERING_CAN_3_,
      Items.WATERING_CAN_4_, Items.WATERING_CAN_5_, Items.WATERING_CAN_6_, Items.WATERING_CAN_7_,
      Items.WATERING_CAN_8_, Items.GRICOLLERS_CAN),
    ...line("If I had that water in the middle of the desert it would probably end poorly.",
      Items.WATERSKIN_0_, Items.WATERSKIN_1_, Items.WATERSKIN_2_, Items.WATERSKIN_3_),
    ...line("I don't think a fish could survive in water like that.", Items.EMPTY_FISHBOWL),
    ...line("I don't think this is what Gujuo intended for me to do with this.", Items.GOLD_BOWL),
    ...line("This definitely isn't what Gujuo intended for me to do with this.", Items.BLESSED_GOLD_BOWL),
    ...line("I don't even think the vyres would appreciate that water.", Items.BEER_GLASS),
    ...line("I think that water might achieve the opposite of what I want.", Items.BLOODY_MOURNER_TOP),
    ...line("The Moon Clan probably wouldn't be very happy with me if I did that.", Items.EMPTY_VIAL),
  ]);
}

// Water sources by id, where other locs with the same name are not.
function defineSourceLocs({ ObjectIdentifiers: Objects }) {
  STAINED_LOCS = new Set([
    // Blood Moon
    Objects.ANCIENT_FOUNTAINHEAD_5,
    Objects.ANCIENT_FOUNTAINHEAD_6,
    // Eclipse Moon
    Objects.ANCIENT_FOUNTAINHEAD_7,
    Objects.ANCIENT_FOUNTAINHEAD_8,
  ]);
  SOURCE_LOCS = new Set([
    // Regular
    Objects.ANCIENT_FOUNTAINHEAD,
    Objects.ANCIENT_FOUNTAINHEAD_2,
    Objects.ANCIENT_FOUNTAINHEAD_9,
    // Blue Moon
    Objects.ANCIENT_FOUNTAINHEAD_3,
    Objects.ANCIENT_FOUNTAINHEAD_4,
  ]);
}

function sourceName(player, objectId) {
  return core.ObjectDefinition.forPlayer(objectId, player)?.getName()?.toLowerCase() ?? "";
}

function isWaterSource(objectId, name) {
  return SOURCE_LOCS.has(objectId) || WATER_SOURCES.has(name);
}

/** Swaps the first empty container for a full one; false once none are left. */
function fillOne(player, emptyId, container, sound) {
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(emptyId);
  if (slot < 0) return false;
  // The filled container keeps the empty one's meta: a preset vial (PvP presets) stays a preset copy.
  const meta = inventory.getItems()[slot]?.getMeta?.();
  inventory.setItem(slot, new core.Item(container.filled, 1, meta ? JSON.parse(JSON.stringify(meta)) : undefined)).refreshItems();
  player.performAnimation(new core.Animation(FILL_ANIMATION));
  player.getPacketSender().sendSoundEffect(sound, 1, 0);
  return true;
}

function say(player, line) {
  const { DialogueChainBuilder, PlayerDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new PlayerDialogue(0, line))
    .add(new EndDialogue(1)));
}

function fillFromWaterSource(event) {
  const { player, itemId, objectId, location } = event;
  const refusal = STAINED_LOCS.has(objectId) && STAINED_LINES.get(itemId);
  if (refusal) {
    event.handled = true;
    say(player, refusal);
    return;
  }
  const container = FILLED_BY_EMPTY.get(itemId);
  if (!container) return;
  const name = sourceName(player, objectId);
  if (!isWaterSource(objectId, name)) return;
  event.handled = true;

  const sound = name === "well" ? WELL_FILL_SOUND : FILL_SOUND;
  if (!fillOne(player, itemId, container, sound)) return;
  const from = WATER_SOURCES.get(name);
  // Spam in every recording: "You fill the bucket from the sink." (12), "...the kettle from the sink." (12),
  // "...the vial from the fountain." (3), "You fill the bucket." (3, 227/01849.txt:14671).
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM,
    from ? `You fill the ${container.noun} ${from}.` : `You fill the ${container.noun}.`);
  api.emitCustomEvent("water-source:filled", { player, objectId, name, itemId, filledId: container.filled, location });

  // Keyed to the player's index, so walking or another click cancels the rest (walkToReset).
  const at = player.getLocation().clone();
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player.getIndex()); }
    execute() {
      if (!player.isRegistered() || !player.getLocation().equals(at) ||
          !fillOne(player, itemId, container, sound)) this.stop();
    }
  })());
}

module.exports = {
  name: "WaterSources",
  description: "Using an empty jug, vial, bucket, bowl, cup, fishbowl or waterskin on a fountain, sink, well, pump or tap fills them one per tick.",
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    defineContainers(core);
    defineStainedLines(core);
    defineSourceLocs(core);
    api.onItemOnObject(fillFromWaterSource, { noted: false });
  },
};
