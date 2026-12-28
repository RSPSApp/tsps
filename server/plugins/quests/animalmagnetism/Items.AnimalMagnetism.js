/**
 * Animal Magnetism: what the player does outside conversations, as the user's capture AnimalMagnetism
 * (rev 243) plays it. Game messages are the dump's own steps (their text is never written here), sent as
 * live sends them: a game message, or spam for the two twig lines.
 *
 * - Hammer on the selected iron (ticks 2542, 2563, 2571): every try swings (seq 5365, sound 3280); away from
 *   the mine and facing the wrong way only the message follows, facing north in the mine the bar is a magnet
 *   in the same tick.
 * - Undead tree Chop: a mithril axe or better bounces (seq 1254, sound 3274, anma_main 150 -> 160 at 2894)
 *   and its message comes a tick later (2895, 2900). With the blessed axe one click is one try (3404-3440):
 *   a cut plays seq 5383 with the spam line, a twig, 5 Woodcutting XP, the logs-chopped counter and a loot
 *   tracker entry under the tree; a miss plays seq 5384 with its spam line. Twigs do not stop at one (the
 *   capture cuts a second with one held). A cut may also bring a bird nest down (Wiki Undead_tree: about 1 in
 *   268), on a tile beside the player or the tree's own, walkable or not.
 * - Research notes Translate (3520): "You fiddle with the notes." and modal 480 with no setup packets. Each
 *   click on a switch (3524-3555) plays sound 3279 and hides or shows three layers: the switch, its off twin
 *   and the scribble it controls. With switches 1, 3, 4, 6, 7 and 8 off (3555) the notes are translated at
 *   once: message, sound 3283, translated notes and anma_main 200 -> 210, with the interface left open.
 * - Pattern + hard leather + polished buttons (3577): the container with sound 3278, 50 Crafting XP and
 *   anma_main 220 -> 230; no message and no animation.
 * - Wielding an undead chicken plays sound 3277 (3610).
 *
 * Ours: the chance of a cut (one in two; the Wiki gives none), the full-inventory refusal at the tree, the
 * no-axe refusal having no swing, a click on a solved puzzle doing nothing, and every tile a nest can land on
 * being equally likely (Mod Ash on the Wiki's Bird nest page: "biased west", with no number).
 */
const SEQ = { HAMMER: 5365, BOUNCE: 1254, CUT: 5383, MISS: 5384, CHICKEN_SWING: 5439 };
const SOUND = { HAMMER: 3280, BOUNCE: 3274, SWITCH: 3279, SOLVED: 3283, CONTAINER: 3278 };

/** Wiki Undead_tree: "There is approximately a 1/268 to receive a bird nest when chopping undead trees." */
const NEST_CHANCE = 1 / 268;

const NOTES_GROUP = 480;
/** Switches in reading order: [the "on" layer, its clickable model, the "off" layer, its model, the scribble layer]. */
const SWITCHES = [
  [26, 24, 50, 23, 12],
  [28, 27, 51, 25, 8],
  [31, 30, 52, 29, 14],
  [34, 33, 53, 32, 16],
  [37, 36, 54, 35, 6],
  [40, 39, 55, 38, 18],
  [43, 42, 56, 41, 20],
  [46, 45, 57, 44, 22],
  [49, 48, 58, 47, 10],
];
/** The solution: these switches (0-based) off, the 2nd, 5th and 9th left on. */
const SOLUTION = [0, 2, 3, 5, 6, 7];
const NOTES_BUTTONS = SWITCHES.flatMap(([on, onModel, off, offModel]) => [on, onModel, off, offModel].map((child) => (NOTES_GROUP << 16) | child));
const SWITCH_OF = new Map(SWITCHES.flatMap(([on, onModel, off, offModel], index) => [on, onModel, off, offModel].map((child) => [child, index])));

const VARIANT = {
  HAMMER_AWAY: "magnetism-helpful-witch-using-hammer-on-selected-iron-without-being-in-rimmington-mine",
  HAMMER_FACING: "magnetism-helpful-witch-using-hammer-on-selected-iron-without-facing-north",
  HAMMER_DONE: "magnetism-helpful-witch-using-hammer-on-selected-iron-as-intended",
  TREE_NO_AXE: "the-bark-has-bite-handing-the-magnet-to-ava-trying-to-chop-an-undead-tree-without-mithril-axe-or-better-or-without-carrying-an-axe",
  TREE_BOUNCE: "the-bark-has-bite-handing-the-magnet-to-ava-trying-to-chop-an-undead-tree-with-mithril-axe-or-better",
  TREE_MISS: "the-bark-has-bite-a-slayer-s-perspective-failing-to-chop-an-undead-tree",
  TREE_CUT: "the-bark-has-bite-a-slayer-s-perspective-successfully-chopping-an-undead-tree",
  TREE_WOODCUTTING: "attempting-to-chop-without-35-woodcutting",
  TREE_SLAYER: "attempting-to-chop-without-18-slayer",
  NOTES_SOLVED: "research-and-development-talking-to-ava-again-successfully-translating-the-notes",
  NO_PATTERN: "the-final-component-handing-in-the-notes-trying-to-combine-buttons-and-leather-without-a-pattern",
  NO_LEATHER: "the-final-component-handing-in-the-notes-trying-to-combine-buttons-with-pattern-without-hard-leather",
  NO_BUTTONS: "the-final-component-handing-in-the-notes-trying-to-combine-hard-leather-with-pattern-without-buttons",
  EQUIP_AMULET: "the-alive-undead-chickens-obtaining-the-amulet-trying-to-equip-the-crone-made-amulet",
};

/** The Undead tree's own Wiki page, for what it says to a player below either level. */
const TREE_PAGE = "Undead tree";
const TREE_WOODCUTTING_LEVEL = 35;
const TREE_SLAYER_LEVEL = 18;

function createItems(api, common, { random = () => Math.random() } = {}) {
  const { Animation, ChatType, CountdownTask, Direction, Equipment, Item, Location, NPC: NpcClass, NpcDefinition, TaskManager, World } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, Skill, has } = common;

  /** The message steps of one of a page's variants (the quest's own, unless named), in order. */
  function messages(variant, page = PAGE) {
    const steps = loadTranscripts(api)?.[page]?.variants?.[variant];
    if (!Array.isArray(steps)) throw new Error(`${page}: no "${variant}" transcript`);
    return steps.filter((step) => step.type === "message").map((step) => step.text);
  }
  const say = (player, variant, page) => messages(variant, page).forEach((text) => player.sendMessage(text));
  const spam = (player, variant) => messages(variant).forEach((text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text));
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
  const holdsBlessedAxe = (player) => has(player, ITEM.BLESSED_AXE) || player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === ITEM.BLESSED_AXE;

  // ---------------------------------------------------------------------------
  // Hammer and container
  // ---------------------------------------------------------------------------

  const CONTAINER_PARTS = new Set([ITEM.PATTERN, ITEM.HARD_LEATHER, ITEM.BUTTONS]);

  function itemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = new Set([usedItemId, usedWithItemId]);
    if (ids.has(ITEM.HAMMER) && ids.has(ITEM.SELECTED_IRON)) {
      if (!has(player, ITEM.SELECTED_IRON) || !has(player, ITEM.HAMMER)) return;
      event.handled = true;
      player.performAnimation(new Animation(SEQ.HAMMER));
      sound(player, SOUND.HAMMER);
      if (!common.inMine(player.getLocation())) return say(player, VARIANT.HAMMER_AWAY);
      if (player.getFacingDirection() !== Direction.NORTH) return say(player, VARIANT.HAMMER_FACING);
      player.getInventory().deleteNumber(ITEM.SELECTED_IRON, 1);
      player.getInventory().adds(ITEM.MAGNET, 1);
      return say(player, VARIANT.HAMMER_DONE);
    }
    if (ids.size !== 2 || !CONTAINER_PARTS.has(usedItemId) || !CONTAINER_PARTS.has(usedWithItemId)) return;
    // Ava hands out a replacement pattern at 230 when the container is lost, so it can be made again there.
    const stage = common.stage(player);
    if (stage !== STAGE.BUILD && stage !== STAGE.CONTAINER) return;
    event.handled = true;
    if (!has(player, ITEM.PATTERN)) return say(player, VARIANT.NO_PATTERN);
    if (!has(player, ITEM.HARD_LEATHER)) return say(player, VARIANT.NO_LEATHER);
    if (!has(player, ITEM.BUTTONS)) return say(player, VARIANT.NO_BUTTONS);
    const inventory = player.getInventory();
    for (const part of CONTAINER_PARTS) inventory.deleteNumber(part, 1);
    inventory.adds(ITEM.CONTAINER, 1);
    sound(player, SOUND.CONTAINER);
    if (stage === STAGE.BUILD) {
      // The Crafting XP is paid with the first container only (the capture's 220 -> 230, tick 3577).
      player.getSkillManager().addExperiences(Skill.CRAFTING, 50);
      common.advance(player, STAGE.CONTAINER);
    }
  }

  // ---------------------------------------------------------------------------
  // Research notes
  // ---------------------------------------------------------------------------

  /** player -> Set of switches (0-based) currently off; absent when the puzzle is not open. */
  const puzzles = new WeakMap();

  function translate(event) {
    const { player, itemId } = event;
    if (itemId !== ITEM.NOTES || !has(player, ITEM.NOTES)) return;
    event.handled = true;
    // Captured game message (tick 3520); the Wiki's transcript has no line for opening the notes.
    player.sendMessage("You fiddle with the notes.");
    puzzles.set(player, new Set());
    player.getPacketSender().sendInterface(NOTES_GROUP);
  }

  function notesButton(event) {
    const { player, buttonId } = event;
    if ((buttonId >> 16) !== NOTES_GROUP) return;
    const index = SWITCH_OF.get(buttonId & 0xffff);
    const off = puzzles.get(player);
    if (index === undefined || !off || player.getInterfaceId() !== NOTES_GROUP) return;
    event.handled = true;
    // Stage 210 too: Ava hands the research notes out again when the translated ones are lost (Ours).
    const stage = common.stage(player);
    if ((stage !== STAGE.TRANSLATE && stage !== STAGE.GIVE_NOTES) || !has(player, ITEM.NOTES)) return;
    const turningOff = !off.has(index);
    if (turningOff) off.add(index);
    else off.delete(index);
    const [onLayer, , offLayer, , scribble] = SWITCHES[index];
    const sender = player.getPacketSender();
    sound(player, SOUND.SWITCH);
    sender.sendInterfaceDisplayState((NOTES_GROUP << 16) | onLayer, turningOff);
    sender.sendInterfaceDisplayState((NOTES_GROUP << 16) | offLayer, !turningOff);
    sender.sendInterfaceDisplayState((NOTES_GROUP << 16) | scribble, turningOff);
    if (off.size !== SOLUTION.length || !SOLUTION.every((wanted) => off.has(wanted))) return;
    say(player, VARIANT.NOTES_SOLVED);
    sound(player, SOUND.SOLVED);
    player.getInventory().deleteNumber(ITEM.NOTES, 1);
    player.getInventory().adds(ITEM.TRANSLATED, 1);
    common.advance(player, STAGE.GIVE_NOTES);
  }

  /** Closing discards the switches; the interface opens with all nine on again. */
  function interfaceClosed(event) {
    if (event.interfaceId === NOTES_GROUP) puzzles.delete(event.player);
  }
  const forget = ({ player }) => puzzles.delete(player);

  // ---------------------------------------------------------------------------
  // Undead trees
  // ---------------------------------------------------------------------------

  // Wiki Undead_tree: 0-3 melee, ordinary tolerance; the capture's tree swings seq 73 every 4 ticks (3426, 3430, 3434).
  const TREE_COMBAT = { aggressive: true, maxHit: 3, attackAnim: 73, attackSpeed: 4, huntRange: 1, combatFollowDistance: 0 };
  const TREES = [NPC.TREE_BASE, NPC.TREE_PLAIN, NPC.TREE];

  /** Solid, stationary trunks with ordinary melee, including deferred spawns. */
  function npcAdded({ npc }) {
    if (!TREES.includes(npc.getId())) return;
    npc.setFlag(NpcClass.BLOCKS_PLAYERS_FLAG, true);
    npc.getMovementQueue().setBlockMovement(true).reset();
    for (const treeId of TREES) Object.assign(NpcDefinition.forId(treeId), TREE_COMBAT);
    npc.isAggressiveTo = () => true;
  }

  /** Wiki Undead_tree: a nest lands on a tile beside the player, also one out of reach, or on the tree's own. */
  function nestTile(player, tree) {
    const at = player.getLocation();
    const tiles = [tree.getLocation()];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
        if ((dx || dy) && !tile.equals(tiles[0])) tiles.push(tile);
      }
    }
    return tiles[Math.floor(random() * tiles.length)].clone();
  }

  const chopped = new WeakMap();

  function chop(event) {
    const { player, npc } = event;
    const stage = common.stage(player);
    if (stage < STAGE.TREE) return false;
    event.handled = true;
    // One swing a tick, as a client sends one click a tick (ours: the recorded swings are 3 and 6 ticks apart).
    const now = World.getProcessCycle();
    if (chopped.get(player) === now) return;
    chopped.set(player, now);
    if (stage >= STAGE.TWIGS && holdsBlessedAxe(player)) {
      // Wiki Undead_tree: "Chopping them requires a blessed axe [...], 35 Woodcutting, and 18 Slayer."
      const skills = player.getSkillManager();
      if (skills.getCurrentLevel(Skill.WOODCUTTING) < TREE_WOODCUTTING_LEVEL) return say(player, VARIANT.TREE_WOODCUTTING, TREE_PAGE);
      if (skills.getCurrentLevel(Skill.SLAYER) < TREE_SLAYER_LEVEL) return say(player, VARIANT.TREE_SLAYER, TREE_PAGE);
      if (random() >= 0.5) {
        player.performAnimation(new Animation(SEQ.MISS));
        return spam(player, VARIANT.TREE_MISS);
      }
      const inventory = player.getInventory();
      if (inventory.getAddableAmount(new Item(ITEM.TWIGS, 1)) < 1) {
        // Ours: no recording or Wiki line covers a full inventory here.
        return player.sendMessage("You don't have enough inventory space.");
      }
      player.performAnimation(new Animation(SEQ.CUT));
      spam(player, VARIANT.TREE_CUT);
      inventory.adds(ITEM.TWIGS, 1);
      // Wiki Undead_twigs: "Each twig procured gives 5 Woodcutting experience."
      player.getSkillManager().addExperiences(Skill.WOODCUTTING, 5);
      api.emitCustomEvent("woodcutting:count-log", { player });
      api.emitCustomEvent("loot-tracker:add-npc", { player, npcId: NPC.TREE, items: [[ITEM.TWIGS, 1]] });
      api.emitCustomEvent("woodcutting:roll-nest", { player, chance: NEST_CHANCE, position: nestTile(player, npc) });
      return;
    }
    if (!common.hasGoodAxe(player) && !holdsBlessedAxe(player)) return say(player, VARIANT.TREE_NO_AXE);
    player.performAnimation(new Animation(SEQ.BOUNCE));
    sound(player, SOUND.BOUNCE);
    common.advance(player, STAGE.TURAEL);
    TaskManager.submit(new CountdownTask(player, 1, () => say(player, VARIANT.TREE_BOUNCE)));
  }

  // ---------------------------------------------------------------------------
  // Worn items
  // ---------------------------------------------------------------------------

  /** The crone-made amulet is ghost-only wear. (The undead chicken's squawk, 3277, is its equip sound in the engine's table.) */
  function canEquip(event) {
    const itemId = event.item?.getId?.();
    if (itemId === ITEM.CRONE_AMULET || itemId === ITEM.CRONE_AMULET_2) {
      event.allow = false;
      say(event.player, VARIANT.EQUIP_AMULET);
    }
  }

  /** An undead chicken swung as a weapon: anma_human_sack_attack with the unarmed punch (1950). */
  function registerWeapon() {
    api.registerWeaponProfile({ itemIds: [ITEM.CHICKEN], attackAnimation: SEQ.CHICKEN_SWING, attackSound: api.core.Sound.WEAPON_UNARMED_PUNCH });
  }

  return {
    registerWeapon,
    NEST_CHANCE, NOTES_GROUP, NOTES_BUTTONS, SWITCHES, SOLUTION, SEQ, SOUND, VARIANT,
    itemOnItem, translate, notesButton, interfaceClosed, forget, npcAdded, chop, canEquip,
  };
}

module.exports = { createItems };
