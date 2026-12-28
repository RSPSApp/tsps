/**
 * The Grand Library's light puzzle: what stands in each Pillar of Light, the beams the client is shown for it, and the
 * dispenser that hands out the mirrors and crystals. LibraryBeams.SongOfTheElves.js works out where the light goes.
 *
 * Recorded (rsprox 236/911323 and 911324, the whole library once through):
 * - every change puts out all the beams, then lights them again; the quest's varbit goes up as the seal's own beam is lit;
 * - a mirror opens interface 635 with one of the pictures its pillar offers, or, where there is only one, an item box;
 *   Rotate goes through them. The mirrors of the first seal's room are fixed: Rotate only, and the first picture is none;
 * - crystals have an item box; a taken pillar, an empty one and the wedged black crystals their lines;
 * - the dispenser holds the seal's set, less what the player carries or has placed. Its lever takes back everything
 *   placed (not the first room's mirrors) and leaves the seals as they are;
 * - the sounds, the seal's animation and its line, "from below" when it is solved from the floor above.
 *
 * Ours, as no recording has them: Remove and an empty Rotate; what searching a placed crystal says, and taking it out;
 * searching the two pillars that turn light by themselves; the empty tray, "1 mirror" and "1 item"; no room for the
 * items; a seal solved from the floor below; which picture a new mirror starts with (it differs between visits to the same
 * pillar, so it is random here).
 */
const createBeams = require("./LibraryBeams.SongOfTheElves");

const STATE = "song-of-the-elves:library-light";
/** The fixed route this puzzle replaced: "<seal>:<step>", and how many steps each seal had. */
const OLD_PUZZLE = "quest.song_of_the_elves.library-puzzle";
const OLD_ATTRIBUTES = [OLD_PUZZLE, "quest.song_of_the_elves.library-mirrors",
  "quest.song_of_the_elves.library-crystals", "quest.song_of_the_elves.library-pillar-state"];
const OLD_STEPS = [13, 8, 13, 20, 19, 20, 23, 32];

/** What the dispenser holds in all while each seal is next: the crystals add up. */
const TRAY_MIRRORS = [0, 7, 10, 16, 18, 20, 22, 26];
const TRAY_CRYSTALS = [[], ["red"], ["cyan", "green", "fractured"], ["yellow"], [], [], ["blue"], ["magenta"]];

const PANEL = 635; // lighttemple_pillar
const CLOSE = 1, PILLAR_MODEL = 4, PILLAR_MODEL_ALT = 5, ROTATE = 18, REMOVE = 19;
const MIRROR_PICTURES = [6, 8, 10, 12, 14, 16];
const ROTATE_ALONE = [289, 46];
const SEAL_BREAKING = 8368, PULL_LEVER = 2140;
const SOUND = { crystal: 1293, mirror: 1295, seal: 1296, open: 1297, set: 1306, memory: 1307, lever: 2400, take: 2581 };
const FROM_CHAMBER = "You hear a strange sound coming from the central chamber.";

const uid = (child) => (PANEL << 16) | child;
const fixed = (pillar) => pillar.startsWith("ithell_");
const count = (amount, name) => `${amount} ${name}${amount === 1 ? "" : "s"}`;

/**
 * @param seals the clan seals in order: { name, mapId, tile, tileRotation }
 * @param inLibrary whether the player is in their library
 * @param currentSeal the index of the seal to light next: -1 before the Forgotten memory, seals.length after the last
 * @param sendProgress sends the quest's varbit
 */
module.exports = function createLibraryPuzzle(api, { seals, inLibrary, currentSeal, sendProgress }) {
  const { ActionDialogue, Animation, CacheDefinitions, CountdownTask, DialogueChainBuilder, GameObject, ItemIdentifiers,
    ItemStatementDialogue, Location, Misc, StatementDialogue, TaskManager } = api.core;
  const MIRROR = ItemIdentifiers.HAND_MIRROR_2;
  const BLACK_CRYSTAL = 23782; // sote_crystal_black
  const CRYSTALS = {
    red: ItemIdentifiers.RED_CRYSTAL_2, yellow: ItemIdentifiers.YELLOW_CRYSTAL_2,
    green: ItemIdentifiers.GREEN_CRYSTAL_2, cyan: ItemIdentifiers.CYAN_CRYSTAL_2,
    blue: ItemIdentifiers.BLUE_CRYSTAL_2, magenta: ItemIdentifiers.MAGENTA_CRYSTAL_2,
    fractured: ItemIdentifiers.FRACTURED_CRYSTAL_3,
  };
  /** The pillar whose mirror the player has open. */
  const open = new WeakMap();
  let graph = null;
  const beams = () => graph ??= createBeams(CacheDefinitions.getVarbitNames());

  const stateOf = (player) => {
    const saved = player?.getAttribute(STATE);
    return { pillars: saved?.pillars ?? {}, lit: Number(saved?.lit) || 0 };
  };
  const contentOf = (player, pillar) => stateOf(player).pillars[pillar];
  const sound = (player, ...ids) => ids.forEach((id) => player.getPacketSender().sendSound(id, 1, 0));
  const pillarAt = (location) => beams().pillarAt(location?.x ?? location?.getX?.(), location?.y ?? location?.getY?.(),
    location?.z ?? location?.getZ?.());

  /** Whether a pillar takes a mirror or crystal: those before a seal and the closed ones have no Search. */
  const takesItems = (event, pillar) => beams().placeable(pillar) && !fixed(pillar)
    && !!event.definition?.getInteractions?.()?.includes("Search");

  function box(player, text, itemId = null, then = null) {
    const chain = new DialogueChainBuilder()
      .add(itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text));
    if (then) chain.add(new ActionDialogue(1, { execute: () => then(player) }));
    player.getDialogueManager().startDialogues(chain);
  }

  /** Whether the seal's light has reached it: once lit it stays so, whatever becomes of the beams. */
  function isLit(player, index) {
    const state = stateOf(player);
    return (state.lit & (1 << index)) !== 0
      || beams().trace(state.pillars).some(({ seal }) => seal === seals[index]?.name);
  }

  /** Puts out what the client has lit and lights the beams again. Returns the seal this solved, or null. */
  function sendBeams(player) {
    const sender = player.getPacketSender();
    for (const varbit of beams().varbits) if (sender.getVarbit(varbit)) sender.sendVarbit(varbit, 0);
    const current = currentSeal(player);
    const state = stateOf(player);
    let solved = null;
    for (const { varbit, value, seal } of beams().trace(state.pillars)) {
      sender.sendVarbit(varbit, value);
      if (!seal || seals[current]?.name !== seal || state.lit & (1 << current) || solved) continue;
      solved = seals[current];
      player.setAttribute(STATE, { ...state, lit: state.lit | (1 << current) });
      sendProgress(player);
    }
    return solved;
  }

  /** Sets what stands in a pillar (undefined for nothing) and shows the light that makes. */
  function put(player, pillar, content) {
    const { pillars, lit } = stateOf(player);
    const next = { ...pillars, [pillar]: content };
    if (content === undefined) delete next[pillar];
    player.setAttribute(STATE, { pillars: next, lit });
    return sendBeams(player);
  }

  function sealSounds(player, seal) {
    const [x, y, z] = seal.tile;
    const floor = player.getLocation().getZ();
    const from = floor === z ? "the nearby seal" : floor > z ? "below" : "above";
    const text = `You hear a strange sound coming from ${from}.`;
    player.sendMessage(`<col=ef1020>${text}</col>`);
    if (floor === z) {
      player.getPacketSender().sendObjectAnimation(
        new GameObject(seal.mapId, new Location(x, y, z), 10, seal.tileRotation, null), new Animation(SEAL_BREAKING));
    }
    sound(player, SOUND.seal);
    return text;
  }

  function drawPanel(player, pillar) {
    const sender = player.getPacketSender();
    const facing = contentOf(player, pillar);
    sender.sendInterfaceDisplayState(uid(PILLAR_MODEL), true);
    sender.sendInterfaceDisplayState(uid(PILLAR_MODEL_ALT), false);
    MIRROR_PICTURES.forEach((child, index) => sender.sendInterfaceDisplayState(uid(child), index + 1 !== facing));
    if (!fixed(pillar)) return;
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
    const facings = fixed(pillar) ? [undefined, ...beams().facings(pillar)] : beams().facings(pillar);
    const solved = put(player, pillar, facings[(facings.indexOf(contentOf(player, pillar)) + 1) % facings.length]);
    const text = solved && sealSounds(player, solved);
    sound(player, SOUND.set);
    openPanel(player, pillar);
    if (text) box(player, text);
  }

  /** Whether the inventory takes these [id, amount] pairs, stacks counting once. */
  function hasRoom(player, items) {
    const inventory = player.getInventory();
    const slots = items.filter(([id]) => id !== MIRROR || inventory.getAmount(id) < 1).length;
    return inventory.getFreeSlots() >= slots;
  }

  function takeOut(player, pillar) {
    const content = contentOf(player, pillar);
    if (content === undefined || fixed(pillar)) return;
    const itemId = typeof content === "number" ? MIRROR : CRYSTALS[content];
    if (!hasRoom(player, [[itemId, 1]])) {
      box(player, "You don't have enough inventory space.");
      return;
    }
    player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().adds(itemId, 1);
    put(player, pillar, undefined);
    sound(player, SOUND.set);
  }

  function handlePanel(event) {
    const { player, buttonId } = event;
    const pillar = open.get(player);
    // Mourning's End Part II's light puzzle uses the same panel: a press that is not ours goes on to it.
    if (!pillar || player.getPacketSender().getChatboxGroupId() !== PANEL || !inLibrary(player)) return false;
    event.handled = true;
    if (buttonId === uid(CLOSE)) player.getPacketSender().sendInterfaceRemoval();
    else if (buttonId === uid(REMOVE)) takeOut(player, pillar);
    else if (typeof contentOf(player, pillar) === "number" || fixed(pillar)) rotate(player, pillar);
  }

  /** Search on a Pillar of Light. */
  function search(event) {
    const { player } = event;
    const pillar = inLibrary(player) ? pillarAt(event.location) : null;
    if (!pillar) return false;
    event.handled = true;
    const content = contentOf(player, pillar);
    if (pillar in beams().WEDGED) {
      box(player, "There is a black crystal in this pillar. It has been wedged in place and can't be removed.", BLACK_CRYSTAL);
    } else if (fixed(pillar) || typeof content === "number") openPanel(player, pillar);
    else if (content) {
      api.sendMultiChatboxPrompt(player, `There is a ${content} crystal in the pillar.`,
        "Take it.", () => { if (inLibrary(player) && contentOf(player, pillar) === content) takeOut(player, pillar); },
        "Leave it.", () => {});
    } else box(player, beams().placeable(pillar) ? "There is nothing in the pillar." : "There's already something in this pillar.");
    return true;
  }

  /** A mirror or crystal used on a Pillar of Light. */
  function place(event) {
    const { player, itemId } = event;
    const pillar = inLibrary(player) ? pillarAt(event.location) : null;
    const crystal = Object.keys(CRYSTALS).find((name) => CRYSTALS[name] === itemId);
    if (!pillar || (itemId !== MIRROR && !crystal)) return false;
    event.handled = true;
    if (!takesItems(event, pillar) || contentOf(player, pillar) !== undefined) {
      box(player, "There's already something in this pillar.");
      return true;
    }
    if (player.getInventory().getAmount(itemId) < 1) return true;
    player.getInventory().deleteNumber(itemId, 1);
    const facings = crystal ? [] : beams().facings(pillar);
    const solved = put(player, pillar, crystal ?? facings[Misc.getRandom(facings.length - 1)]);
    sound(player, crystal ? SOUND.crystal : SOUND.mirror);
    const text = solved && sealSounds(player, solved);
    sound(player, SOUND.set);
    if (facings.length > 1) openPanel(player, pillar);
    else box(player, `You place the ${crystal ? `${crystal} crystal` : "mirror"} in the pillar.`, itemId);
    // Live leaves what the placing opened for the rest of the tick.
    if (text) TaskManager.submit(new CountdownTask(player, 1, () => { if (inLibrary(player)) box(player, text); }));
    return true;
  }

  /** What is left in the dispenser, as [item id, amount] pairs. */
  function tray(player) {
    const index = currentSeal(player);
    const last = Math.min(Math.max(index, 0), seals.length - 1);
    const placed = Object.entries(stateOf(player).pillars).filter(([pillar]) => !fixed(pillar)).map(([, content]) => content);
    const left = (id, total, matches) =>
      [id, Math.max(0, total - placed.filter(matches).length - player.getInventory().getAmount(id))];
    const mirrors = left(MIRROR, TRAY_MIRRORS[last], (content) => typeof content === "number");
    const crystals = TRAY_CRYSTALS.slice(0, last + 1).flat().map((name) => left(CRYSTALS[name], 1, (content) => content === name));
    return { mirrors: [mirrors].filter(([, amount]) => amount), crystals: crystals.filter(([, amount]) => amount) };
  }

  function take(player, pick) {
    if (!inLibrary(player)) return;
    const items = pick(tray(player));
    if (!items.length) return;
    if (!hasRoom(player, items)) {
      box(player, "You don't have enough inventory space.");
      return;
    }
    for (const [id, amount] of items) player.getInventory().adds(id, amount);
    sound(player, SOUND.take);
    box(player, `You take ${count(items.reduce((sum, [, amount]) => sum + amount, 0), "item")} from the tray.`);
  }

  function pullLever(player) {
    if (!inLibrary(player)) return;
    const { pillars, lit } = stateOf(player);
    player.setAttribute(STATE, { pillars: Object.fromEntries(Object.entries(pillars).filter(([pillar]) => fixed(pillar))), lit });
    player.performAnimation(new Animation(PULL_LEVER));
    sound(player, SOUND.lever);
    sendBeams(player);
    box(player, "You pull the lever.", null, openTray);
  }

  function openTray(player) {
    if (!inLibrary(player)) return;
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

  /** Live rings the central chamber as each memory ends. */
  function chamberSound({ player, kind, text }) {
    if (kind !== "message" || text !== FROM_CHAMBER || !inLibrary(player)) return;
    player.sendMessage(`<col=ef1020>${FROM_CHAMBER}</col>`);
    sound(player, SOUND.memory);
  }

  /** A save from the fixed route: a seal it had lit stays lit, and what was placed is in the dispenser again. */
  function moveOldState({ player }) {
    const old = player.getAttribute(OLD_PUZZLE);
    if (old === undefined || old === null) return;
    const [seal, step] = String(old).split(":").map(Number);
    if (step >= OLD_STEPS[seal]) {
      const { pillars, lit } = stateOf(player);
      player.setAttribute(STATE, { pillars, lit: lit | (1 << seal) });
    }
    for (const key of OLD_ATTRIBUTES) player.setAttribute(key, null);
  }

  function register() {
    api.persistAttribute(STATE, { pillars: {}, lit: 0 });
    for (const key of OLD_ATTRIBUTES) api.persistAttribute(key);
    api.onPlayerLogin(moveOldState);
    api.onItemOnObject("Hand mirror", "Pillar of Light", place, { noted: false });
    for (const crystal of Object.keys(CRYSTALS)) {
      api.onItemOnObject(`${crystal[0].toUpperCase()}${crystal.slice(1)} crystal`, "Pillar of Light", place, { noted: false });
    }
    api.onObjectInteraction("Pillar of Light", { Search: search });
    api.onInterfaceActionButton([uid(CLOSE), uid(ROTATE), uid(REMOVE)], handlePanel);
    api.onCustomEvent("npc-dialogue:action", chamberSound);
  }

  return { register, sendBeams, isLit, openTray };
};
