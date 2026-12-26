/**
 * The Temple of Light's light puzzle: what stands in each Pillar of Light, the beams the client is shown for it, the
 * crystal dispenser, the light doors, the five chests of light parts, and the temple's rope and wall supports.
 * LightBeams.MourningsEndPartII.js works out where the light goes.
 *
 * On Mourning's End Part II ("The Temple of Light", the cache's varbits 1106-1269 and locs 9748-10040): the dispenser
 * holds the mirrors and crystals the player has earned, less what they carry or have placed; pulling its lever takes
 * back everything placed. A mirror opens interface 635 (lighttemple_pillar) with one of the pictures its pillar
 * offers, or, where there is only one, an item box; Rotate goes through them. The mirrors already standing in 1_1,
 * 1_13 and 1_b are fixed: Rotate only, and they cannot be taken out. Crystals have an item box; taking one out asks
 * first. A light door whose varbit is set shows its pass-through loc and lets the player walk through. Each chest,
 * opened once per player, gives its parts (Wiki chest solutions) and sets its mourning_temple_parts varbit. The rope
 * tied to the rocks in the south-west alcove (varbit 1328) is the way down to the ground floor there, and the wall
 * supports in the south-east cross to the blue chest room: eight leaps, each its own roll (Wiki, Wall support:
 * 25% at level 1 rising to 106% at 99, certain from 91), a fall dropping to the ground floor with five damage.
 * Searching the blackened crystal shows its detail.
 *
 * Ours, as neither recording has the puzzle (rsprox 243/960001's stage 40 passes through it unrecorded, and its
 * dispenser variant is missing in the transcript dump; the Wiki's "Crystal dispenser (Mourning's End Part II)" page
 * says only that it resets the puzzle and returns all mirrors and crystals to the player, and gives no text): no
 * message is invented for pulling the lever, taking from the tray, tying the rope, or a pillar that is neither empty
 * nor searchable (the search shows the crystal's own examine instead). Every dispenser string is Ours, worded as the
 * Song of the Elves library dispenser's (Library.SongOfTheElves.js): the tray titles "There is/are <n> mirror(s)
 * and <n> crystal(s) in the tray..." and "There is nothing in the tray..."; the options "Take the mirror(s).",
 * "Take the crystal(s).", "Take everything.", "Pull the lever." and "Do nothing."; the lever check "Pulling the
 * lever will reset the light beams." with "Pull it." and "Don't pull it."; and a placed crystal's search options
 * "Take it." and "Leave it.".
 * Also Ours: the sound ids are the library's; the magenta crystal fused in 3_2 (the Wiki shows cyan going blue and yellow
 * going red there, which only magenta does); the fall's landing tile and that its five damage cannot kill; the
 * rope's and low walls' landing tiles; which picture a new mirror starts with (it differs between visits to the
 * same pillar in the library recordings, so it is random here); the tray crystal varbits 1107-1111 (Quest Helper
 * reads 1107 as the blue crystal and 1108 as the yellow in the tray; cyan and the fractured pair follow by
 * elimination). The placed-crystal line ("You place the blue crystal in the pillar.") is Quest Helper's widget
 * text from live.
 * A player already past the puzzle when this landed (saved stage at or past the light puzzle) keeps the solved
 * temple: the death-altar setting stands in their pillars and every chest counts as opened.
 */
const createBeams = require("./LightBeams.MourningsEndPartII");

const STATE = "mournings-end-part-ii:light-puzzle";
const TRAY_MIRRORS = 1106, TRAY_BLUE = 1107, TRAY_YELLOW = 1108, TRAY_CYAN = 1109, TRAY_FRACTURED_1 = 1110, TRAY_FRACTURED_2 = 1111;
const ROPE_VARBIT = 1328; // mourning_temple_rope
const PANEL = 635; // lighttemple_pillar
const CLOSE = 1, PILLAR_MODEL = 4, PILLAR_MODEL_ALT = 5, ROTATE = 18, REMOVE = 19;
const MIRROR_PICTURES = [6, 8, 10, 12, 14, 16];
const ROTATE_ALONE = [289, 46];
const PULL_LEVER_ANIM = 2140; // the library dispenser lever's pull (Library.SongOfTheElves.js PULL_LEVER)
const SOUND = { crystal: 1293, mirror: 1295, open: 1297, set: 1306, lever: 2400, take: 2581 };
const CHEST_JINGLE = 139; // open_light_chest
const WALL_SUPPORT = 10033, LOW_WALL = 10035, ROCK = 10036, ROPE_MULTI = 10040;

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
/** The death-altar setting, for a player who already solved the puzzle before it was simulated. */
const SOLVED_PILLARS = {
  "2_9": 1, "2_7": 3, "1_7": 6, "1_6": "fractured_v", "1_3": 5, "1_11": "fractured_h", "1_10": 4, "1_12": 6,
  "2_3": "yellow", "3_3": 4, "3_1": 2, "3_8": 1, "1_b": 6, "3_6": 1, "3_5": "blue", "3_10": 4, "3_11": 1, "3_12": 4,
};

/**
 * @param stageOf the quest's saved stage for a player
 * @param playVariant plays a Temple of Light transcript variant swearing by Arianwyn's chathead
 * @param onSolved called when the final pillar first lights the altar door
 * @param onDoorPassed called when the player first steps through the altar door (any light door reports its own pass)
 */
module.exports = function createLightPuzzle(api, { stageOf, playVariant, onSolved, onDoorPassed, minStage = 5, foundStage = 3 }) {
  const { ActionDialogue, Animation, CacheDefinitions, DialogueChainBuilder, GameObject, ItemDefinition, ItemIdentifiers,
    ItemStatementDialogue, Location, Misc, Skill, StatementDialogue } = api.core;
  const MIRROR = ItemIdentifiers.HAND_MIRROR;
  const BLACKENED = ItemIdentifiers.BLACKENED_CRYSTAL;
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
  const examineOfKind = (kind) => examineOf(kind === "mirror" ? MIRROR : CRYSTALS[kind]);

  /** The pillar whose mirror the player has open. */
  const open = new WeakMap();

  const stateOf = (player) => {
    const saved = player?.getAttribute(STATE);
    return { pillars: saved?.pillars ?? {}, opened: saved?.opened ?? {}, rope: saved?.rope === true };
  };
  const save = (player, state) => player.setAttribute(STATE, state);
  const contentOf = (player, pillar) => stateOf(player).pillars[pillar] ?? beams().PREPLACED[pillar];
  const usable = (player) => stageOf(player) >= minStage;
  const sound = (player, ...ids) => ids.forEach((id) => player.getPacketSender().sendSound(id, 1, 0));
  const pillarAt = (location) => beams().pillarAt(location?.x ?? location?.getX?.(), location?.y ?? location?.getY?.(),
    location?.z ?? location?.getZ?.());

  function box(player, text, itemId = null, then = null) {
    const chain = new DialogueChainBuilder()
      .add(itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text));
    if (then) chain.add(new ActionDialogue(1, { execute: () => then(player) }));
    player.getDialogueManager().startDialogues(chain);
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

  /** What is left in the dispenser, as [item id, amount] pairs. */
  function tray(player) {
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
    const { beams: lit, doors, solved } = beams().trace(stateOf(player).pillars);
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
    if (stageOf(player) < minStage + 1 || state.seeded === true
      || Object.keys(state.pillars).length > 0 || Object.keys(state.opened).length > 0) return;
    save(player, {
      pillars: { ...SOLVED_PILLARS },
      opened: { 1113: 1, 1114: 1, 1115: 1, 1116: 1, 1117: 1 },
      rope: false, seeded: true,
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
    if (!(pillar in beams().PREPLACED)) return;
    sender.sendInterfaceDisplayState(uid(REMOVE), true);
    sender.sendInterfacePosition(uid(ROTATE), ...ROTATE_ALONE);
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
    const next = facings[(facings.indexOf(contentOf(player, pillar)) + 1) % facings.length];
    put(player, pillar, next);
    sound(player, SOUND.set);
    openPanel(player, pillar);
  }


  function takeOut(player, pillar) {
    const content = contentOf(player, pillar);
    if (content === undefined || pillar in beams().PREPLACED || pillar in beams().FUSED) return;
    const itemId = typeof content === "number" ? MIRROR : CRYSTALS[content];
    if (!hasRoom(player, [[itemId, 1]])) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().adds(itemId, 1);
    put(player, pillar, undefined);
    sound(player, SOUND.set);
    if (typeof content === "string" && content.startsWith("fractured")) {
      playVariant(player, "the-temple-of-light-fractured-crystal-taking-the-crystal");
    }
  }

  function handlePanel(event) {
    const { player, buttonId } = event;
    const pillar = open.get(player);
    if (!pillar || player.getPacketSender().getChatboxGroupId() !== PANEL || !usable(player)) return;
    event.handled = true;
    if (buttonId === uid(CLOSE)) player.getPacketSender().sendInterfaceRemoval();
    else if (buttonId === uid(REMOVE)) takeOut(player, pillar);
    else if (typeof contentOf(player, pillar) === "number") rotate(player, pillar);
  }

  /** Search on a Pillar of Light. */
  function search(event) {
    const { player } = event;
    const pillar = usable(player) ? pillarAt(event.location) : null;
    if (!pillar) return false;
    event.handled = true;
    if (pillar in beams().FUSED) {
      if (beams().FUSED[pillar] === "green") {
        playVariant(player, "the-temple-of-light-searching-the-pillar-of-light-with-the-green-crystal");
      } else box(player, examineOf(ItemIdentifiers.MAGENTA_CRYSTAL), ItemIdentifiers.MAGENTA_CRYSTAL);
      return true;
    }
    const content = contentOf(player, pillar);
    if (typeof content === "number") openPanel(player, pillar);
    else if (content) {
      api.sendMultiChatboxPrompt(player, examineOfKind(content),
        "Take it.", () => { if (usable(player) && contentOf(player, pillar) === content) takeOut(player, pillar); },
        "Leave it.", () => {});
    }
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
    if (!beams().placeable(pillar) || contentOf(player, pillar) !== undefined
      || (fractured && beams().levelSides(pillar) < 3)) {
      if (fractured && beams().placeable(pillar) && contentOf(player, pillar) === undefined) {
        playVariant(player, "the-temple-of-light-fractured-crystal-incompatible-pillar");
      }
      return true;
    }
    if (player.getInventory().getAmount(itemId) < 1) return true;
    player.getInventory().deleteNumber(itemId, 1);
    const facings = kind === "mirror" ? beams().facings(pillar) : [];
    put(player, pillar, kind === "mirror" ? facings[Misc.getRandom(facings.length - 1)] : kind);
    sound(player, kind === "mirror" ? SOUND.mirror : SOUND.crystal);
    sound(player, SOUND.set);
    if (fractured) {
      playVariant(player, kind === "fractured_h"
        ? "the-temple-of-light-fractured-crystal-placing-the-horizontal-crystal"
        : "the-temple-of-light-fractured-crystal-placing-the-vertical-crystal");
    } else if (facings.length > 1) openPanel(player, pillar);
    else if (kind !== "mirror") box(player, `You place the ${kind} crystal in the pillar.`, itemId);
    return true;
  }

  function take(player, pick) {
    if (!usable(player)) return;
    const items = pick(tray(player));
    if (!items.length) return;
    if (!hasRoom(player, items)) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    for (const [id, amount] of items) player.getInventory().adds(id, amount);
    sound(player, SOUND.take);
    sendTrayVarbits(player);
  }

  function pullLever(player) {
    if (!usable(player)) return;
    const state = stateOf(player);
    const keep = {};
    for (const [pillar, content] of Object.entries(state.pillars)) {
      if (pillar in beams().PREPLACED) keep[pillar] = content;
    }
    save(player, { ...state, pillars: keep });
    player.performAnimation(new Animation(PULL_LEVER_ANIM));
    sound(player, SOUND.lever);
    sendBeams(player);
    openTray(player);
  }

  function openTray(player) {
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
      "Pull the lever.", () => api.sendMultiChatboxPrompt(player, "Pulling the lever will reset the light beams.",
        "Pull it.", () => pullLever(player), "Don't pull it.", () => {}),
      "Do nothing.", () => {});
  }

  /** Collect on the crystal dispenser: the tray, or nothing where the quest has not reached it (the quest answers). */
  function collect(event) {
    if (!usable(event.player)) return false;
    event.handled = true;
    openTray(event.player);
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
    const here = player.getLocation();
    if (axis === "x") {
      const step = here.getX() < location.x ? 1 : -1;
      player.moveTo(new Location(location.x + step, location.y, location.z));
    } else {
      const step = here.getY() < location.y ? 1 : -1;
      player.moveTo(new Location(location.x, location.y + step, location.z));
    }
    if (short === "door_1_c") onDoorPassed(player);
  }

  const viewOf = (event, id) => new GameObject(id, new Location(event.location.x, event.location.y, event.location.z),
    event.object.getType(), event.object.getFace(), null);

  /** A chest of light parts: opening it once gives its contents; after that it only shows open or shut. */
  function chest(event) {
    const { player, objectId } = event;
    const closed = CHESTS[objectId];
    const openId = closed?.[0] ?? Object.values(CHESTS).find(([id]) => id === objectId)?.[0];
    if (!closed && openId === undefined) return;
    if (!usable(player)) return;
    const option = (event.option ?? event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    if (!["open", "search", "shut", "close"].includes(option)) return;
    event.handled = true;
    if (closed && option === "open") {
      const [, parts, gives] = closed;
      const state = stateOf(player);
      if (!state.opened[parts]) {
        const items = gives.map((kind) => [kind === "mirror" ? MIRROR : CRYSTALS[kind], 1]);
        const slots = items.length;
        if (player.getInventory().getFreeSlots() < slots) {
          player.sendMessage("You need a free inventory space.");
          return;
        }
        for (const [id] of items) player.getInventory().adds(id, 1);
        save(player, { ...state, opened: { ...state.opened, [parts]: 1 } });
        player.getPacketSender().sendVarbit(parts, 1);
        player.getPacketSender().sendJingle(CHEST_JINGLE);
        sendTrayVarbits(player);
      }
      player.getPacketSender().sendObject(viewOf(event, closed[0]));
    } else if (!closed && option === "search") {
      box(player, "You search the chest but find nothing.");
    } else if (!closed && option === "shut") {
      const closedId = Number(Object.entries(CHESTS).find(([, [id]]) => id === objectId)[0]);
      player.getPacketSender().sendObject(viewOf(event, closedId));
    }
  }

  /** The temple's traversals: the wall supports, the low walls, and the rope. */
  function traverse(event) {
    const { player, objectId, location } = event;
    const option = (event.option ?? "").toLowerCase();
    const here = player.getLocation();
    const inTemple = here.getX() >= 1850 && here.getX() <= 1920 && here.getY() >= 4605 && here.getY() <= 4675;
    if (objectId === WALL_SUPPORT && option === "climb" && location.z === 1 && inTemple) {
      event.handled = true;
      const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
      const chance = level >= 91 ? 1 : Math.min(1, 0.25 + (level - 1) * (0.81 / 98));
      let crossed = true;
      for (let leap = 0; leap < 8 && crossed; leap++) crossed = Math.random() < chance;
      if (crossed) {
        player.moveTo(new Location(here.getX() < 1911 ? 1911 : 1901, 4613, 1));
      } else {
        player.moveTo(new Location(1905, 4613, 0));
        player.setHitpoints(Math.max(1, player.getHitpoints() - 5));
      }
      return;
    }
    if (objectId === LOW_WALL && option === "climb-over" && location.z === 1 && inTemple) {
      event.handled = true;
      player.moveTo(new Location(here.getX() <= 1883 ? 1886 : 1880, location.y, 1));
      return;
    }
    if (objectId === ROCK && option === "climb-down" && location.z === 1 && inTemple) {
      event.handled = true;
      if (stateOf(player).rope) player.moveTo(new Location(1877, 4621, 0));
      return;
    }
    if (objectId === ROPE_MULTI && option === "climb-up" && location.z === 0 && inTemple) {
      event.handled = true;
      if (stateOf(player).rope) player.moveTo(new Location(1880, 4621, 1));
    }
  }

  /** Tying the rope to the rocks in the south-west alcove. */
  function tieRope(event) {
    const { player, objectId } = event;
    if (objectId !== ROCK || !usable(player)) return false;
    const here = player.getLocation();
    if (here.getX() < 1850 || here.getX() > 1920 || here.getY() < 4605 || here.getY() > 4675) return false;
    event.handled = true;
    const state = stateOf(player);
    if (!state.rope) {
      player.getInventory().deleteNumber(ItemIdentifiers.ROPE, 1);
      save(player, { ...state, rope: true });
      player.getPacketSender().sendVarbit(ROPE_VARBIT, 1);
    }
    return true;
  }

  /** Searching the blackened crystal. */
  function searchCrystal(event) {
    if (event.objectId !== 9750 || stageOf(event.player) < foundStage) return false;
    event.handled = true;
    box(event.player, "A blackened crystal sample.", BLACKENED);
    return true;
  }

  function reset(player) {
    save(player, { pillars: {}, opened: {}, rope: false });
  }

  function register() {
    api.persistAttribute(STATE, { pillars: {}, opened: {}, rope: false, seeded: false });
    api.onPlayerLogin(({ player }) => refresh(player));
    api.onCustomEvent("player:bootstrap-complete", ({ player }) => refresh(player));
    for (const name of ["Hand mirror", "Yellow crystal", "Cyan crystal", "Blue crystal", "Fractured crystal"]) {
      api.onItemOnObject(name, "Pillar of Light", place, { noted: false });
    }
    api.onObjectInteraction("Pillar of Light", { Search: search });
    api.onObjectInteraction("Crystal dispenser", { Collect: collect });
    api.onObjectInteraction("Crystal", { Search: searchCrystal });
    api.onItemOnObject("Rope", "Rock", tieRope, { noted: false });
    api.onInterfaceActionButton([uid(CLOSE), uid(ROTATE), uid(REMOVE)], handlePanel);
    api.onObjectInteraction(passDoor);
    api.onObjectInteraction(chest);
    api.onObjectInteraction(traverse);
  }

  return { register, refresh, reset };
};
