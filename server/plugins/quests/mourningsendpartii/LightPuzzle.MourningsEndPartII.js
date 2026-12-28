/**
 * The Temple of Light's light puzzle: what stands in each Pillar of Light, the beams the client is shown for it, the
 * crystal dispenser, the light doors, the five chests of light parts, and the temple's rope and wall supports.
 * LightBeams.MourningsEndPartII.js works out where the light goes.
 *
 * On Mourning's End Part II ("The Temple of Light", the cache's varbits 1106-1269 and locs 9748-10040): from the moment
 * the temple is found, the dispenser's tray is empty until its lever is first pulled; from then on it holds the mirrors
 * and crystals the player has earned, less what they carry or have placed. The tray gives what fits in the pack, and
 * pulling its lever takes back everything placed and turns the three fixed mirrors back. A mirror opens interface 635
 * (lighttemple_pillar) with one of the pictures its pillar offers; Rotate goes through them, and where there is only
 * one it closes the panel with an item box. The mirrors already standing in 1_1, 1_13 and 1_b are fused in place: they
 * turn, but Remove leaves them. Searching a pillar with a crystal takes the crystal out. A light door whose varbit is
 * set shows its pass-through loc and lets the player walk through. Each chest is one loc for everyone: opened, it
 * stands open for 299 ticks or until shut, while its parts (Wiki chest solutions) come once per player and set that
 * player's mourning_temple_parts varbit. Climbing down the rocks in the south-west alcove needs a rope secured to them
 * (varbit 1328); the wall supports in the south-east cross to the blue chest room one handhold every two ticks: nine
 * supports (the cache's 1902-1910), eight leaps between them, each its own roll (Wiki, Wall support: 25% at level 1
 * rising to 106% at 99, certain from 91), a failed leap carrying the player on to the next handhold and dropping them
 * to the ground floor under it, with five damage.
 *
 * Recorded: rsprox_transcripts/243/960001.txt (normal world, revision 243; values as quoted in the reviews of PR
 * #10641, transcript not available to us). Until the first pull only 2_9 to 2_7 is lit (varbit 1203 at 7, tick 656);
 * the pull turns it round, 1203 to 0 and 2_9_up (1220) to 7, and the lever loc at 1913,4639,1 plays 2734 with the
 * player's 2140 (697, 1629, 2403, 2408, 3734). The tray says "There is nothing in the tray..." with only "Pull the
 * lever." and "Do nothing." until the first pull (tick 690), which fills it and sets varbit 1112 (697), the quest
 * varbit still 20; its titles and options as here (690, 1077); "Pulling the lever will reset the light maze." with
 * "Pull it." and "Don't pull it." (692), and "You pull the lever."; a take of one kind names it, "You take 6 mirrors
 * from the tray. There are 2 mirrors left in the tray." (tick 2424), "You take 1 crystal from the tray. There is 1
 * crystal left in the tray." (tick 3763), a take that empties it says only what was taken (1634, 2417, 2450, 3791), and
 * a take of both counts items, "You take 5 items from the tray." (tick 1082), "You take 11 items from the tray. There
 * are 2 items left in the tray." (tick 3740), with no sound; "There is nothing in the pillar." (1089), "There's already
 * something in this pillar." (1098); "You place the yellow crystal in the pillar." with sounds 1293 and 1306 (1093); a
 * mirror placed with sounds 1295 and 1306, then the panel opening with 1297 (1105, 1122); "You take the yellow crystal
 * from the pillar." with the crystal, sounds 1298 and 1306 (1101, 3854), "You take the mirror from the pillar." with
 * the mirror, sounds 2581 and 1306 (1661); a fractured crystal placed with sounds 1294 and 1306 (3498, 3846), every
 * fractured-crystal line an item box: 6646 placed, "This crystal only fits the pillar with the clear side facing
 * north." (3_11, 1_6, 1_10: 3498, 3846, 3931), "The crystal ..." in 1_14 and 1_11 (3942, 3968); 6647 in 1_6, "...
 * facing east." (3860); "You take the fractured crystal from the pillar." with the crystal (3854, 3934, 3943); "The
 * fractured crystal doesn't seem to fit right in this pillar." with 6646 whichever was used (3809-3961); a pillar with
 * one picture opens the panel when its mirror is placed, and Rotate closes it with "This mirror cannot be rotated."
 * beside the mirror (4104-4105); "There is a mirror trapped in this pillar. It appears to have been fused in place."
 * for Search on the pillars that turn the light by themselves, loc 9973 (4295, 4310); "You step through the white
 * light." through every light door, whatever its colour (20 passes), with sound 1305 as the player walks both tiles in
 * one tick, free again two ticks later (1548-1550, 4273); a full chest: sequence 536 and sound 52, then a tick later
 * the open chest loc, the parts, the box and the jingle (1554-1555), the chest shutting itself 299 ticks later
 * (3650-3949): "You find two mirrors." beside a mirror (1722), "You find a blue crystal." beside the crystal (2341),
 * "You find a fractured crystal and two mirrors.", "... and three mirrors." and the cyan chest's line beside the
 * crystal and a mirror (1555, 2016, 3650); an emptied chest opens the same way with no box (3333-3334), and Search on
 * the open chest then says "The chest is empty." (2345, 3336); "You need to secure a rope here before you can climb
 * down." (2307) and "Do you want to secure a rope here?" with "Yes." and "No." (2315), then "You secure some rope to
 * the rock." in a box with the rope, and down only on the next click: sequence 827, a tick later "You climb down the
 * rope." and the player at 1878,4620,0 (ticks 2305-2321); up, sequence 828, then "You climb up the rope." at
 * 1876,4619,1 (ticks 2367-2368); the low wall, sound 2454 (3 loops, delay 4) and an exact move between 1884 and 1882
 * over two ticks with sequence 839, "You climb over the wall." a tick after it starts (ticks 2297-2298, 2374); the wall
 * supports from 1901,4612 to 1911,4612, an exact move a handhold every two ticks facing south, the first over the whole
 * two ticks and the rest from client cycle 46: eastward sequence 1121 and sound 2456 on the first, 1122 and 2459 on the
 * middle ones, 1124 and 2460 on the last, 1123 on a fall; westward 1117 first and 1119 on a fall (ticks 1572, 3345,
 * 1574, 3347); a fall moves on to the next handhold and lands under it two ticks later (all 19 falls; 1906 to 1907 at
 * tick 1209, on the ground at 1907 at 1211); the blackened crystal's search line beside crystal 6650 (tick 756). Every
 * box has "Click here to continue"; the door, wall and rope-climb lines are game messages.
 *
 * Ours: which click shows the fused-mirror line on the three fixed mirrors (Remove); the magenta crystal fused in 3_2
 * (the Wiki shows cyan going blue and yellow going red there, which only magenta does); which picture a new mirror
 * starts with (it differs between visits to the same pillar in the library recordings, so it is random here); that the
 * lever turns the fixed mirrors back (the recording never pulls it with one turned); the tray crystal varbits 1109-1111
 * (Quest Helper reads 1107 as the blue crystal and 1108 as the yellow in the tray; cyan and the fractured pair follow
 * by elimination); the westward wall supports' middle and last sequences, 1118 and 1120 (the cache's names; both
 * recorded crossings that way fell on their first leap), with the eastward sounds; the line refusing a mirror or
 * crystal at a bank (the Wiki says they cannot be banked; the line is the usual one for such items); 6647's line in the
 * pillars other than 1_6 (only 1_6 is recorded, with "This"); what Shut does (closes it at once for everyone) and that
 * Search on a chest another player opened gives a player their own parts if they have not had them (the recording shows
 * neither); "There is a green crystal fused into the pillar." as a plain box (the Wiki transcript has it as a box
 * without an item; no recording clicks it); that a death loses the mirrors and crystals instead of dropping them, so
 * the tray hands them out again (no recording has a death with them); the other coloured crystals' placed lines ("You
 * place the blue crystal in the pillar."), built on the recorded yellow one.
 * A player already past the puzzle when this landed (saved stage at or past the light puzzle) keeps the solved temple,
 * with the central mirror (1_b) turned east so the door from the stairs is open: they turn it inside to light the altar
 * door. Every chest counts as opened, and the lever as pulled.
 */
const createBeams = require("./LightBeams.MourningsEndPartII");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const STATE = "mournings-end-part-ii:light-puzzle";
const TRAY_MIRRORS = 1106, TRAY_BLUE = 1107, TRAY_YELLOW = 1108, TRAY_CYAN = 1109, TRAY_FRACTURED_1 = 1110, TRAY_FRACTURED_2 = 1111;
const TRAY_FILLED = 1112; // set by the first lever pull (recorded, tick 697)
const ROPE_VARBIT = 1328; // mourning_temple_rope
const PANEL = 635; // lighttemple_pillar
const CLOSE = 1, PILLAR_MODEL = 4, PILLAR_MODEL_ALT = 5, ROTATE = 18, REMOVE = 19;
const MIRROR_PICTURES = [6, 8, 10, 12, 14, 16];
const NUMBER_WORDS = ["no", "one", "two", "three", "four"];
const PULL_LEVER_ANIM = 2140; // the library dispenser lever's pull (Library.SongOfTheElves.js PULL_LEVER)
const LEVER_LOC_ANIM = 2734; // the dispenser's lever loc moving with the pull (recorded, ticks 697, 1629, 2403, 2408, 3734)
/** Until the first pull the light runs from 2_9 to 2_7 (mourning_light_temple_2_7_9, white; recorded, tick 656). */
const UNPULLED_BEAM = 1203, WHITE = 7;
const SOUND = {
  crystal: 1293, fractured: 1294, mirror: 1295, open: 1297, crystalOut: 1298, door: 1305, set: 1306, lever: 2400,
  mirrorOut: 2581, chest: 52,
};
const CHEST_JINGLE = 139; // open_light_chest
const CHEST_OPEN_ANIM = 536;
/** An opened chest stands open for everyone this many ticks before it shuts by itself (recorded, ticks 3650-3949). */
const CHEST_OPEN_TICKS = 299;
/**
 * The fractured crystals' lines (recorded item boxes): placing 6646 says "north", 6647 "east" (3498, 3846, 3860, 3931),
 * and in 1_14 and 1_11 the line starts "The crystal" rather than "This crystal" (3942, 3968).
 */
const THE_CRYSTAL_PILLARS = new Set(["1_14", "1_11"]);
const FRACTURED_TAKEN = "You take the fractured crystal from the pillar.";
const FRACTURED_REFUSED = "The fractured crystal doesn't seem to fit right in this pillar.";
const GREEN_FUSED = "There is a green crystal fused into the pillar.";
const WALL_SUPPORT = 10033, LOW_WALL = 10035, ROCK = 10036, ROPE_MULTI = 10040;
/** The Pillar of Light locs that turn the light by themselves (the shafts to the final pillar), on every floor. */
const TURNING_PILLAR = 9973;
const ROPE_BOTTOM = [1878, 4620, 0], ROPE_TOP = [1876, 4619, 1];
/** The wall supports' sequences and sounds, by the way the player crosses (see the header). */
const SUPPORTS = {
  east: { first: { anim: 1121, sound: 2456 }, middle: { anim: 1122, sound: 2459 }, last: { anim: 1124, sound: 2460 }, fall: 1123 },
  west: { first: { anim: 1117, sound: 2456 }, middle: { anim: 1118, sound: 2459 }, last: { anim: 1120, sound: 2460 }, fall: 1119 },
};
const LOW_WALL_ANIM = 839, LOW_WALL_SOUND = 2454, ROPE_DOWN_ANIM = 827, ROPE_UP_ANIM = 828;
/** An exact move over two ticks, and the later handholds' moves that start at client cycle 46. */
const TWO_TICKS = [0, 60], LATE_START = [46, 60];

/** The light doors by their placed loc: the varbit that opens them, and the axis a player passes along. */
const DOOR_LOCS = {
  9776: ["door_1_1_south", "y"], 9777: ["door_1_1_east", "x"], 9778: ["door_1_13_north", "y"],
  9779: ["door_1_13_east", "x"], 9780: ["door_1_16_north", "y"], 9781: ["door_1_16_west", "x"],
  9787: ["door_1_b", "x"], 9788: ["door_1_c", "x"], 9782: ["door_2_4_west", "x"],
  9783: ["door_2_4_south", "y"], 9784: ["door_2_16_north", "y"], 9785: ["door_2_16_west", "x"],
};
/** The five chests of light parts, by their closed loc: [open loc, parts varbit, contents]. */
const CHESTS = {
  9754: [9753, 1113, ["mirror", "mirror", "cyan"]],
  9756: [9755, 1114, ["mirror", "mirror"]],
  9760: [9759, 1116, ["mirror", "mirror", "fractured_h"]],
  9758: [9757, 1115, ["blue"]],
  9762: [9761, 1117, ["mirror", "mirror", "mirror", "fractured_v"]],
};
/** The death-altar setting with the central mirror turned east, for a player who solved the puzzle before it was simulated. */
const SOLVED_PILLARS = {
  "2_9": 5, "2_7": 3, "1_7": 6, "1_6": "fractured_v", "1_3": 5, "1_11": "fractured_h", "1_10": 4, "1_12": 6,
  "2_3": "yellow", "3_3": 4, "3_1": 2, "3_8": 1, "3_6": 1, "3_5": "blue", "3_10": 4, "3_11": 1, "3_12": 4,
};

/**
 * @param stageOf the quest's saved stage for a player
 * @param onSolved called whenever the beams are sent with the final pillar lighting the altar door
 * @param onDoorPassed called when the player first steps through the altar door (any light door reports its own pass)
 * @param foundStage the stage from which the temple's puzzle works (the temple found)
 * @param solvedStage the stage that stands for the puzzle solved: a save at it from before the puzzle was simulated is seeded solved
 */
module.exports = function createLightPuzzle(api, { stageOf, onSolved, onDoorPassed, foundStage = 3, solvedStage = 6 }) {
  const { ActionDialogue, Animation, CacheDefinitions, DialogueChainBuilder, DoubleItemStatementDialogue, GameObject,
    ItemDefinition, ItemIdentifiers, ItemStatementDialogue, Misc, ObjectManager, Skill, StatementDialogue, Task, TaskManager,
    TimedObjectReplacementTask } = api.core;
  const MIRROR = ItemIdentifiers.HAND_MIRROR;
  const CRYSTALS = {
    yellow: ItemIdentifiers.YELLOW_CRYSTAL, cyan: ItemIdentifiers.CYAN_CRYSTAL, blue: ItemIdentifiers.BLUE_CRYSTAL,
    fractured_h: ItemIdentifiers.FRACTURED_CRYSTAL, fractured_v: ItemIdentifiers.FRACTURED_CRYSTAL_2,
  };
  const KIND_OF = new Map([[MIRROR, "mirror"], ...Object.entries(CRYSTALS).map(([kind, id]) => [id, kind])]);
  let graph = null;
  const beams = () => graph ??= createBeams(CacheDefinitions.getVarbitNames());
  const uid = (child) => (PANEL << 16) | child;
  const count = (amount, name) => `${amount} ${name}${amount === 1 ? "" : "s"}`;
  const examineOf = (itemId) => ItemDefinition.forId(itemId).getExamine();

  /** The pillar whose mirror the player has open. */
  const open = new WeakMap();

  const stateOf = (player) => {
    const saved = player?.getAttribute(STATE);
    const pillars = saved?.pillars ?? {}, opened = saved?.opened ?? {};
    // A save from before the tray waited for the lever has no `pulled`: it counts as pulled once anything was placed or
    // opened. A save written since has it, so a chest opened before the first pull is no pull.
    const pulled = saved?.seeded === true
      || (saved?.pulled ?? (Object.keys(pillars).length > 0 || Object.keys(opened).length > 0)) === true;
    return { pillars, opened, rope: saved?.rope === true, pulled, seeded: saved?.seeded === true };
  };
  const save = (player, state) => player.setAttribute(STATE, state);
  const contentOf = (player, pillar) => stateOf(player).pillars[pillar] ?? beams().PREPLACED[pillar];
  const usable = (player) => stageOf(player) >= foundStage;
  const inTemple = (player) => {
    const here = player.getLocation();
    return here.getX() >= 1850 && here.getX() <= 1920 && here.getY() >= 4605 && here.getY() <= 4675;
  };
  const sound = (player, ...ids) => ids.forEach((id) => player.getPacketSender().sendSound(id, 1, 0));
  const pillarAt = (location) => beams().pillarAt(location?.x ?? location?.getX?.(), location?.y ?? location?.getY?.(),
    location?.z ?? location?.getZ?.());

  function box(player, text, itemId = null, then = null) {
    const chain = new DialogueChainBuilder()
      .add(itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text));
    if (then) chain.add(new ActionDialogue(1, { execute: () => then(player) }));
    player.getDialogueManager().startDialogues(chain);
  }

  function box2(player, text, firstItemId, secondItemId) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new DoubleItemStatementDialogue(0, firstItemId, secondItemId, text)));
  }

  const PARTS = new Set([MIRROR, ...Object.values(CRYSTALS)]);
  const isPart = (item) => PARTS.has(item?.getId?.());
  /** The temple's mirrors and crystals stay out of the bank: the tray counts only what is carried or placed. */
  function refuseBanking(event) {
    if (!isPart(event.item)) return;
    event.allow = false;
    if (!event.quiet) event.player.sendMessage("A magical force prevents you from banking this item!");
  }
  /** A death loses them rather than leaving them in a grave: the tray hands them out again. */
  function neverKept(event) {
    if (isPart(event.item)) event.keep = false;
  }
  function dropNothing(event) {
    if (!event.kept && event.shouldDropItems !== false && isPart(event.item)) event.handled = true;
  }
  function answerNeverKept(query) {
    if (isPart(query?.item)) query.neverKept = true;
  }

  /** What the dispenser holds in all: the earned set, less what the chests have not given yet. */
  function totals(player) {
    const opened = stateOf(player).opened;
    const mirrors = 4 + (opened[1113] ? 2 : 0) + (opened[1114] ? 2 : 0) + (opened[1116] ? 2 : 0) + (opened[1117] ? 3 : 0);
    const crystals = { yellow: 1 };
    if (opened[1113]) crystals.cyan = 1;
    if (opened[1116]) crystals.fractured_h = 1;
    if (opened[1115]) crystals.blue = 1;
    if (opened[1117]) crystals.fractured_v = 1;
    return { mirrors, crystals };
  }

  /** What is left in the dispenser, as [item id, amount] pairs: nothing until the lever is first pulled. */
  function tray(player) {
    if (!stateOf(player).pulled) return { mirrors: [], crystals: [] };
    const { mirrors: totalMirrors, crystals: totalCrystals } = totals(player);
    const placed = Object.entries(stateOf(player).pillars)
      .filter(([pillar]) => !(pillar in beams().PREPLACED)).map(([, content]) => content);
    const left = (id, total, matches) =>
      [id, Math.max(0, total - placed.filter(matches).length - player.getInventory().getAmount(id))];
    const mirrors = left(MIRROR, totalMirrors, (content) => typeof content === "number");
    const crystals = Object.entries(totalCrystals)
      .map(([kind, total]) => left(CRYSTALS[kind], total, (content) => content === kind))
      .filter(([, amount]) => amount > 0);
    return { mirrors: [mirrors].filter(([, amount]) => amount > 0), crystals };
  }

  function sendTrayVarbits(player) {
    const { mirrors, crystals } = tray(player);
    const sender = player.getPacketSender();
    const inTray = (id) => crystals.some(([held]) => held === id) ? 1 : 0;
    sender.sendVarbit(TRAY_MIRRORS, mirrors[0]?.[1] ?? 0);
    sender.sendVarbit(TRAY_BLUE, inTray(CRYSTALS.blue));
    sender.sendVarbit(TRAY_YELLOW, inTray(CRYSTALS.yellow));
    sender.sendVarbit(TRAY_CYAN, inTray(CRYSTALS.cyan));
    sender.sendVarbit(TRAY_FRACTURED_1, inTray(CRYSTALS.fractured_h));
    sender.sendVarbit(TRAY_FRACTURED_2, inTray(CRYSTALS.fractured_v));
    sender.sendVarbit(TRAY_FILLED, stateOf(player).pulled ? 1 : 0);
  }
  /** Whether the inventory takes these [id, amount] pairs. Mirrors do not stack here, so each takes its own slot. */
  function hasRoom(player, items) {
    const inventory = player.getInventory();
    const slots = items.reduce((sum, [id, amount]) => sum + (id === MIRROR || inventory.getAmount(id) < 1 ? amount : 0), 0);
    return inventory.getFreeSlots() >= slots;
  }

  /** Puts out what the client has lit and lights the beams again. */
  function sendBeams(player) {
    if (!usable(player)) return;
    const sender = player.getPacketSender();
    for (const varbit of beams().varbits) if (sender.getVarbit(varbit)) sender.sendVarbit(varbit, 0);
    for (const parts of [1113, 1114, 1115, 1116, 1117]) sender.sendVarbit(parts, stateOf(player).opened[parts] ? 1 : 0);
    sender.sendVarbit(ROPE_VARBIT, stateOf(player).rope ? 1 : 0);
    // Before the lever's first pull only 2_9 to 2_7 is lit; the pull turns that round (recorded, ticks 656, 697).
    const { beams: lit, doors, solved } = stateOf(player).pulled ? beams().trace(stateOf(player).pillars)
      : { beams: [{ varbit: UNPULLED_BEAM, value: WHITE }], doors: [], solved: false };
    for (const { varbit, value } of lit) sender.sendVarbit(varbit, value);
    for (const { varbit, value } of doors) sender.sendVarbit(varbit, value);
    sendTrayVarbits(player);
    if (solved) onSolved(player);
  }

  /** Sets what stands in a pillar (undefined for nothing) and shows the light that makes. */
  function put(player, pillar, content) {
    const state = stateOf(player);
    const next = { ...state.pillars, [pillar]: content };
    if (content === undefined) delete next[pillar];
    save(player, { ...state, pillars: next });
    sendBeams(player);
  }

  function seedSolved(player) {
    const state = stateOf(player);
    if (stageOf(player) < solvedStage || state.seeded === true
      || Object.keys(state.pillars).length > 0 || Object.keys(state.opened).length > 0) return;
    save(player, {
      pillars: { ...SOLVED_PILLARS },
      opened: { 1113: 1, 1114: 1, 1115: 1, 1116: 1, 1117: 1 },
      rope: false, pulled: true, seeded: true,
    });
  }

  function refresh(player) {
    seedSolved(player);
    sendBeams(player);
  }

  function drawPanel(player, pillar) {
    const sender = player.getPacketSender();
    const facing = contentOf(player, pillar);
    sender.sendInterfaceDisplayState(uid(PILLAR_MODEL), true);
    sender.sendInterfaceDisplayState(uid(PILLAR_MODEL_ALT), false);
    MIRROR_PICTURES.forEach((child, index) => sender.sendInterfaceDisplayState(uid(child), index + 1 !== facing));
  }

  function openPanel(player, pillar) {
    sound(player, SOUND.open);
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceScript(2379); // toplevel_chatbox_resetbackground
    player.getPacketSender().sendChatboxInterface(PANEL);
    open.set(player, pillar);
    drawPanel(player, pillar);
  }

  function rotate(player, pillar) {
    const facings = beams().facings(pillar);
    if (facings.length === 1) {
      player.getPacketSender().sendInterfaceRemoval();
      box(player, "This mirror cannot be rotated.", MIRROR);
      return;
    }
    const next = facings[(facings.indexOf(contentOf(player, pillar)) + 1) % facings.length];
    put(player, pillar, next);
    sound(player, SOUND.set);
    openPanel(player, pillar);
  }

  const FUSED_LINE = "There is a mirror trapped in this pillar. It appears to have been fused in place.";

  function takeOut(player, pillar) {
    const content = contentOf(player, pillar);
    if (content === undefined || pillar in beams().FUSED) return;
    if (pillar in beams().PREPLACED) {
      box(player, FUSED_LINE);
      return;
    }
    const itemId = typeof content === "number" ? MIRROR : CRYSTALS[content];
    if (!hasRoom(player, [[itemId, 1]])) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().adds(itemId, 1);
    put(player, pillar, undefined);
    sound(player, typeof content === "number" ? SOUND.mirrorOut : SOUND.crystalOut, SOUND.set);
    if (typeof content === "number") box(player, "You take the mirror from the pillar.", MIRROR);
    else if (content.startsWith("fractured")) box(player, FRACTURED_TAKEN, itemId);
    else box(player, `You take the ${content} crystal from the pillar.`, itemId);
  }

  function handlePanel(event) {
    const { player, buttonId } = event;
    const pillar = open.get(player);
    // Song of the Elves' library uses the same panel: a press that is not ours goes on to it.
    if (!pillar || player.getPacketSender().getChatboxGroupId() !== PANEL || !usable(player) || !inTemple(player)) return false;
    event.handled = true;
    if (buttonId === uid(CLOSE)) player.getPacketSender().sendInterfaceRemoval();
    else if (buttonId === uid(REMOVE)) takeOut(player, pillar);
    else if (typeof contentOf(player, pillar) === "number") rotate(player, pillar);
  }

  /** Search on a Pillar of Light. */
  function search(event) {
    const { player } = event;
    if (!usable(player)) return false;
    if (event.objectId === TURNING_PILLAR) {
      event.handled = true;
      box(player, FUSED_LINE);
      return true;
    }
    const pillar = pillarAt(event.location);
    if (!pillar) return false;
    event.handled = true;
    if (pillar in beams().FUSED) {
      // The Wiki transcript has the green line as a box, without an item.
      if (beams().FUSED[pillar] === "green") box(player, GREEN_FUSED);
      else box(player, examineOf(ItemIdentifiers.MAGENTA_CRYSTAL), ItemIdentifiers.MAGENTA_CRYSTAL);
      return true;
    }
    const content = contentOf(player, pillar);
    if (typeof content === "number") openPanel(player, pillar);
    else if (content) takeOut(player, pillar);
    else box(player, "There is nothing in the pillar.");
    return true;
  }

  /** A mirror or crystal used on a Pillar of Light. */
  function place(event) {
    const { player, itemId } = event;
    const kind = KIND_OF.get(itemId);
    const pillar = usable(player) ? pillarAt(event.location) : null;
    if (!pillar || !kind) return false;
    event.handled = true;
    const fractured = kind.startsWith("fractured");
    if (contentOf(player, pillar) !== undefined || pillar in beams().FUSED) {
      box(player, "There's already something in this pillar.");
      return true;
    }
    if (!beams().placeable(pillar)) return true;
    if (fractured && !beams().fitsFractured(pillar)) {
      box(player, FRACTURED_REFUSED, CRYSTALS.fractured_h); // 6646 also when 6647 was used (3809-3961)
      return true;
    }
    if (player.getInventory().getAmount(itemId) < 1) return true;
    player.getInventory().deleteNumber(itemId, 1);
    const facings = kind === "mirror" ? beams().facings(pillar) : [];
    put(player, pillar, kind === "mirror" ? facings[Misc.getRandom(facings.length - 1)] : kind);
    sound(player, kind === "mirror" ? SOUND.mirror : fractured ? SOUND.fractured : SOUND.crystal, SOUND.set);
    if (fractured) {
      box(player, `${THE_CRYSTAL_PILLARS.has(pillar) ? "The" : "This"} crystal only fits the pillar with the clear side facing `
        + `${kind === "fractured_h" ? "north" : "east"}.`, itemId);
    } else if (kind === "mirror") openPanel(player, pillar);
    else box(player, `You place the ${kind} crystal in the pillar.`, itemId);
    return true;
  }

  /** Takes what fits in the pack of what `pick` chooses from the tray, mirrors first. */
  function take(player, pick) {
    if (!usable(player)) return;
    const items = pick(tray(player));
    if (!items.length) return;
    let free = player.getInventory().getFreeSlots();
    if (free < 1) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    let mirrors = 0, crystals = 0;
    for (const [id, amount] of items) {
      const taking = Math.min(amount, free);
      if (taking < 1) continue;
      player.getInventory().adds(id, taking);
      free -= taking;
      if (id === MIRROR) mirrors += taking;
      else crystals += taking;
    }
    // One kind taken names it; both kinds count items (see the header).
    const both = items.some(([id]) => id === MIRROR) && items.some(([id]) => id !== MIRROR);
    const left = tray(player);
    const mirrorsLeft = left.mirrors[0]?.[1] ?? 0, crystalsLeft = left.crystals.length;
    const listed = (mirrorCount, crystalCount) => both ? count(mirrorCount + crystalCount, "item")
      : mirrorCount ? count(mirrorCount, "mirror") : count(crystalCount, "crystal");
    const rest = mirrors ? (both ? mirrorsLeft + crystalsLeft : mirrorsLeft) : crystalsLeft;
    const restListed = both ? listed(mirrorsLeft, crystalsLeft) : mirrors ? listed(mirrorsLeft, 0) : listed(0, crystalsLeft);
    box(player, `You take ${listed(mirrors, crystals)} from the tray.`
      + (rest ? ` There ${rest === 1 ? "is" : "are"} ${restListed} left in the tray.` : ""));
    sendTrayVarbits(player);
  }

  /** The lever: the first pull fills the tray; every pull puts everything placed back in it and turns the fixed mirrors back. */
  function pullLever(player, lever) {
    if (!usable(player)) return;
    save(player, { ...stateOf(player), pillars: {}, pulled: true });
    player.performAnimation(new Animation(PULL_LEVER_ANIM));
    if (lever) player.getPacketSender().sendObjectAnimation(lever, new Animation(LEVER_LOC_ANIM));
    sound(player, SOUND.lever);
    box(player, "You pull the lever.");
    sendBeams(player);
  }

  function openTray(player, lever) {
    if (!usable(player)) return;
    const { mirrors, crystals } = tray(player);
    const parts = [], options = [];
    if (mirrors.length) {
      parts.push(count(mirrors[0][1], "mirror"));
      options.push(`Take the mirror${mirrors[0][1] === 1 ? "" : "s"}.`, () => take(player, (left) => left.mirrors));
    }
    if (crystals.length) {
      parts.push(count(crystals.length, "crystal"));
      options.push(`Take the crystal${crystals.length === 1 ? "" : "s"}.`, () => take(player, (left) => left.crystals));
    }
    if (parts.length === 2) options.push("Take everything.", () => take(player, (left) => [...left.mirrors, ...left.crystals]));
    const one = parts.length === 1 && (mirrors[0]?.[1] ?? crystals.length) === 1;
    const title = parts.length ? `There ${one ? "is" : "are"} ${parts.join(" and ")} in the tray...` : "There is nothing in the tray...";
    api.sendMultiChatboxPrompt(player, title, ...options,
      "Pull the lever.", () => api.sendMultiChatboxPrompt(player, "Pulling the lever will reset the light maze.",
        "Pull it.", () => pullLever(player, lever), "Don't pull it.", () => {}),
      "Do nothing.", () => {});
  }

  /** Collect on the crystal dispenser: the tray, or nothing where the quest has not reached it (the quest answers). */
  function collect(event) {
    if (!usable(event.player)) return false;
    event.handled = true;
    openTray(event.player, event.object);
    return true;
  }

  /** A light door: through it where its beam has opened it, the barrier's message where it has not. */
  function passDoor(event) {
    const { player, objectId, location } = event;
    const door = DOOR_LOCS[objectId];
    if (!door || (event.option && event.option.toLowerCase() !== "pass-through")) return;
    const [short, axis] = door;
    event.handled = true;
    if (!player.getPacketSender().getVarbit(beams().doorVarbit[short])) {
      player.sendMessage("The light barrier blocks your way.");
      return;
    }
    if (ObstacleRunner.isBusy(player)) return;
    const here = player.getLocation();
    const [dx, dy] = axis === "x" ? [here.getX() < location.x ? 1 : -1, 0] : [0, here.getY() < location.y ? 1 : -1];
    // Both tiles in one tick, drawn as a walk, and free again two ticks later (recorded, ticks 1548-1550). Naming the
    // door's own tile too would make the runner take one tile a tick.
    ObstacleRunner.run({ api, player, core: api.core }, [
      { sound: SOUND.door },
      { walk: [[location.x + dx, location.y + dy]], tilesPerTick: 2, traversalType: 1 },
      { wait: 1 },
    ]);
    player.sendMessage("You step through the white light.");
    if (short === "door_1_c") onDoorPassed(player);
  }

  /** What a chest's contents read as: "a cyan crystal and two mirrors". */
  function found(gives) {
    const crystals = gives.filter((kind) => kind !== "mirror")
      .map((kind) => `a ${kind.startsWith("fractured") ? "fractured" : kind} crystal`);
    const mirrors = gives.length - crystals.length;
    return [...crystals, ...(mirrors ? [`${NUMBER_WORDS[mirrors]} mirror${mirrors === 1 ? "" : "s"}`] : [])].join(" and ");
  }

  /** The chests being opened this tick, so a second click does not give twice. */
  const opening = new WeakSet();

  /** A full chest's parts, a tick after it opens: in the pack, in the box beside them, with the jingle. */
  function giveParts(player, parts, gives) {
    const state = stateOf(player);
    if (state.opened[parts] || !usable(player)) return;
    const items = gives.map((kind) => (kind === "mirror" ? MIRROR : CRYSTALS[kind]));
    if (player.getInventory().getFreeSlots() < items.length) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    for (const id of items) player.getInventory().adds(id, 1);
    save(player, { ...state, opened: { ...state.opened, [parts]: 1 } });
    player.getPacketSender().sendVarbit(parts, 1);
    player.getPacketSender().sendJingle(CHEST_JINGLE);
    const crystal = items.find((id) => id !== MIRROR);
    const text = `You find ${found(gives)}.`;
    if (crystal !== undefined && items.includes(MIRROR)) box2(player, text, crystal, MIRROR);
    else box(player, text, items[0]);
    sendTrayVarbits(player);
  }

  /** The chests standing open, by tile: the open loc, the closed one and the task that shuts it again. */
  const openChests = new Map();
  const tileKey = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;

  /** The chest's open loc, a real one for everyone: a tick after the click, shut again CHEST_OPEN_TICKS later. */
  function standOpen(closedLoc, openId) {
    const key = tileKey(closedLoc.getLocation());
    if (openChests.has(key)) return;
    const openLoc = new GameObject(openId, closedLoc.getLocation().clone(), closedLoc.getType(), closedLoc.getFace(),
      closedLoc.getPrivateArea());
    const task = new (class extends TimedObjectReplacementTask {
      stop() {
        super.stop();
        if (openChests.get(key)?.task === this) openChests.delete(key);
      }
    })(closedLoc, openLoc, CHEST_OPEN_TICKS);
    openChests.set(key, { task, openLoc, closedLoc });
    TaskManager.submit(task);
  }

  /** Shut on an open chest: the closed loc comes back at once, for everyone. */
  function shut(openLoc, closedId) {
    const standing = openChests.get(tileKey(openLoc.getLocation()));
    standing?.task.stop();
    ObjectManager.replaceInPlace(standing?.openLoc ?? openLoc, standing?.closedLoc ?? new GameObject(closedId,
      openLoc.getLocation().clone(), openLoc.getType(), openLoc.getFace(), openLoc.getPrivateArea()));
  }

  /**
   * A chest of light parts, one loc shared by everyone while each player's parts are their own. Open plays the
   * sequence and sound, and a tick later the chest stands open and a player who has not had their parts gets them;
   * an emptied chest opens the same way with no box (recorded, ticks 3333-3334). Search on the open chest gives a
   * player their parts if they still have them to take (a chest someone else opened), else "The chest is empty."
   */
  function chest(event) {
    const { player, objectId, object } = event;
    const closed = CHESTS[objectId];
    const closedId = closed ? objectId : Number(Object.entries(CHESTS).find(([, [id]]) => id === objectId)?.[0]);
    if (!closed && Number.isNaN(closedId)) return;
    if (!usable(player)) return;
    const option = (event.option ?? event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    if (!["open", "search", "shut", "close"].includes(option)) return;
    event.handled = true;
    const [openId, parts, gives] = CHESTS[closedId];
    if (closed && option === "open") {
      if (opening.has(player)) return;
      const full = !stateOf(player).opened[parts];
      if (full && player.getInventory().getFreeSlots() < gives.length) {
        player.sendMessage("You need a free inventory space.");
        return;
      }
      opening.add(player);
      player.performAnimation(new Animation(CHEST_OPEN_ANIM));
      sound(player, SOUND.chest);
      if (object) standOpen(object, openId);
      TaskManager.submit(new (class extends Task {
        constructor() {
          super(1, null, false);
        }
        execute() {
          this.stop();
          opening.delete(player);
          if (full && player.isRegistered?.() !== false) giveParts(player, parts, gives);
        }
      })());
    } else if (!closed && option === "search") {
      if (stateOf(player).opened[parts]) box(player, "The chest is empty.");
      else giveParts(player, parts, gives);
    } else if (!closed && (option === "shut" || option === "close") && object) {
      shut(object, closedId);
    }
  }

  /**
   * The wall supports: an exact move a handhold every two ticks along y 4612, facing south, a roll for each of the
   * eight leaps between them; a failed leap still carries the player on to the next handhold, with the fall's
   * sequence, and drops them to the ground under it.
   */
  function crossWallSupports(player) {
    if (ObstacleRunner.isBusy(player)) return;
    const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
    const chance = level >= 91 ? 1 : Math.min(1, 0.25 + (level - 1) * (0.81 / 98));
    const [start, end] = player.getLocation().getX() < 1906 ? [1901, 1911] : [1911, 1901];
    const way = Math.sign(end - start);
    const looks = way > 0 ? SUPPORTS.east : SUPPORTS.west;
    const steps = [{ walk: [[start, 4612]] }];
    for (let x = start + way; ; x += way) {
      const leaving = x - way;
      const speed = leaving === start ? TWO_TICKS : LATE_START;
      // The handholds are 1902-1910: stepping off the first one onward is a leap, stepping off the last is not.
      const leap = Math.abs(leaving - start) >= 1 && Math.abs(leaving - start) <= 8;
      if (leap && Math.random() >= chance) {
        steps.push({ move: [x, 4612], anim: looks.fall, speed, dir: "south", ticks: 2 }, { tele: [x, 4612, 0] }, { hit: 5 });
        break;
      }
      const { anim, sound: id } = leaving === start ? looks.first : x === end ? looks.last : looks.middle;
      steps.push({ sound: id }, { move: [x, 4612], anim, speed, dir: "south", ticks: 2 });
      if (x === end) break;
    }
    ObstacleRunner.run({ api, player, core: api.core }, steps, { agility: true });
  }

  /** Secures the player's rope to the rocks, in a box with the rope: from then on they lead down. */
  function secureRope(player) {
    if (stateOf(player).rope || player.getInventory().getAmount(ItemIdentifiers.ROPE) < 1) return false;
    player.getInventory().deleteNumber(ItemIdentifiers.ROPE, 1);
    save(player, { ...stateOf(player), rope: true });
    player.getPacketSender().sendVarbit(ROPE_VARBIT, 1);
    box(player, "You secure some rope to the rock.", ItemIdentifiers.ROPE);
    return true;
  }

  /** Down or up the secured rope: the climb's sequence, a tick later its game message and the far end. */
  function climbRope(player, anim, message, to) {
    if (ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ api, player, core: api.core }, [{ anim }, { wait: 1 }, { msg: message }, { tele: to }]);
  }

  /** The temple's traversals: the wall supports, the low walls, and the rope. */
  function traverse(event) {
    const { player, objectId, location } = event;
    const option = (event.option ?? "").toLowerCase();
    const here = player.getLocation();
    if (objectId === WALL_SUPPORT && option === "climb" && location.z === 1 && inTemple(player)) {
      event.handled = true;
      crossWallSupports(player);
      return;
    }
    if (objectId === LOW_WALL && option === "climb-over" && location.z === 1 && inTemple(player)) {
      event.handled = true;
      if (ObstacleRunner.isBusy(player)) return;
      const way = here.getX() < location.x ? 1 : -1;
      // The game message comes a tick after the move starts, the landing a tick after that.
      ObstacleRunner.run({ api, player, core: api.core }, [
        { walk: [[location.x - way, location.y]] },
        { sound: LOW_WALL_SOUND, loops: 3, delay: 4 },
        { move: [location.x + way, location.y], anim: LOW_WALL_ANIM, speed: TWO_TICKS, ticks: 0 },
        { wait: 1 }, { msg: "You climb over the wall." }, { wait: 1 }, { tele: [location.x + way, location.y] },
      ]);
      return;
    }
    if (objectId === ROCK && option === "climb-down" && location.z === 1 && inTemple(player)) {
      event.handled = true;
      if (stateOf(player).rope) climbRope(player, ROPE_DOWN_ANIM, "You climb down the rope.", ROPE_BOTTOM);
      else if (player.getInventory().getAmount(ItemIdentifiers.ROPE) < 1) {
        box(player, "You need to secure a rope here before you can climb down.");
      } else {
        api.sendMultiChatboxPrompt(player, "Do you want to secure a rope here?",
          "Yes.", () => { if (usable(player)) secureRope(player); },
          "No.", () => {});
      }
      return;
    }
    if (objectId === ROPE_MULTI && option === "climb-up" && location.z === 0 && inTemple(player)) {
      event.handled = true;
      if (stateOf(player).rope) climbRope(player, ROPE_UP_ANIM, "You climb up the rope.", ROPE_TOP);
    }
  }

  /** Using a rope on the rocks in the south-west alcove secures it there. */
  function tieRope(event) {
    const { player, objectId } = event;
    if (objectId !== ROCK || !usable(player)) return false;
    if (!inTemple(player)) return false;
    event.handled = true;
    secureRope(player);
    return true;
  }

  /** Searching the blackened crystal. */
  function searchCrystal(event) {
    if (event.objectId !== 9750 || stageOf(event.player) < foundStage) return false;
    event.handled = true;
    box(event.player, "There are many blackened crystal shards here. They are firmly attached. You'll need something suitable to chip one off.",
      ItemIdentifiers.BLACKENED_CRYSTAL);
    return true;
  }

  function reset(player) {
    save(player, { pillars: {}, opened: {}, rope: false, pulled: false });
  }

  function register() {
    ObstacleRunner.init(api);
    api.persistAttribute(STATE, { pillars: {}, opened: {}, rope: false, pulled: false, seeded: false });
    api.onPlayerLogin(({ player }) => refresh(player));
    api.onCustomEvent("player:bootstrap-complete", ({ player }) => refresh(player));
    for (const name of ["Hand mirror", "Yellow crystal", "Cyan crystal", "Blue crystal", "Fractured crystal"]) {
      api.onItemOnObject(name, "Pillar of Light", place, { noted: false });
    }
    api.onObjectInteraction("Pillar of Light", { Search: search });
    api.onObjectInteraction("Crystal dispenser", { Collect: collect });
    api.onObjectInteraction("Crystal", { Search: searchCrystal });
    api.onItemOnObject("Rope", "Rock", tieRope, { noted: false });
    api.onCanBankItem(refuseBanking);
    api.onShouldKeepItemOnDeath(neverKept);
    api.onPlayerDeathItemDrop(dropNothing);
    api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
    api.onInterfaceActionButton([uid(CLOSE), uid(ROTATE), uid(REMOVE)], handlePanel);
    api.onObjectInteraction(passDoor);
    api.onObjectInteraction(chest);
    api.onObjectInteraction(traverse);
  }

  return { register, refresh, reset };
};
