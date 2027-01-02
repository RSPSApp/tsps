/**
 * Legends' Quest, the Kharazi Jungle above ground: everything there that is not a conversation.
 *
 * Every text, kind of message, animation, sound, loc change and tick gap below is the user's capture
 * "Legends' Quest" (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - Radimus notes 714 Read (t290-302, t304-307): objectbox, the menu, the three briefing boxes; outside
 *   the jungle "Start Mapping" refuses. Complete / Start Mapping (t530-539, t589-598, t639-648): the
 *   boxes, human_mapping before each result, a papyrus per section, the status sheet with its col tags,
 *   and on the last section the swap to 715 with stage 2. Notes 715 Read (t1840-1850). Wiki for a failed
 *   attempt, a section already mapped and "Close.".
 * - Jungle trees 2889/2890 and bushes 2892/2893 (29 crossings, t485-7650): the swing on the click tick,
 *   a roll two ticks in and then every four, "You get some wood." on roll ticks, the landing tile one
 *   past the obstacle in the direction of the click, "You move deeper into the jungle." when that tile
 *   is still thicket, the stump or slashed bush for everyone for 7 ticks.
 * - Bullroarer 716 Swing (t1283-1289, t1405-1411, t6105-6111, t6148-6149, t6179): Gujuo, an Oomlie
 *   bird, "too busy" in combat; the first meeting's "Gujuo approaches." and stage 4. Wiki outside the
 *   jungle. Gujuo's leaving (t1393, t1423, t1764, t1838, t3930, t6144, t8176).
 * - Mossy rocks 2900-2902 Search (t1470-1491 first time, t1866-1882 a failed crawl, t1894-1904);
 *   the crevice shortcut 53242 before the quest is done (t1496-1497).
 * - Tall reeds 2944 (t3239, t3245-3246), the sacred water pool 2942 (t3250-3258, t7674) and the dried
 *   pool (t3800, back to 2942 on that client at t3829). Wiki for Look, Investigate and the other vessels.
 * - Seeds in the bowl (t3713-3716), the mixtures and the bravery potion (t4040-4048), Drink
 *   (t4767-4779), sketch Look (t1852), germinated seeds Look (t7712).
 */
const PLANE = 0;

/** The recorded chathead animation of each line (Gujuo's parting lines are shown from here). */
const LINES = require("./data/lines.json").lines;
const SEQ = Object.freeze({
  MAPPING: 909, // human_mapping
  MACHETE: 910, // human_machette_chop
  BULLROARER: 908, // human_bullroarer
  HERB_VIAL: 363, // human_herbing_vial
});
const SFX = Object.freeze({ WOODCHOP: 2736 /* woodchop_4 */, BULLROARER: 1640 });
const GFX = Object.freeze({ BULLROARER: 81, BULLROARER_HEIGHT: 92 });

/** The jungle south of the thicket's northern edge. Ours: the bounds, from the map. */
const KHARAZI = Object.freeze({ minX: 2720, maxX: 2980, minY: 2880, maxY: 2938 });
/** Map sections by x: the capture mapped West at x=2790 (t530), Middle at 2853 (t589), East at 2913 (t639). */
const SECTION = Object.freeze({ WEST: 1, MIDDLE: 2, EAST: 4, ALL: 7 });
const SECTION_MIDDLE_FROM_X = 2810; // Ours: the two boundaries between the three samples
const SECTION_EAST_FROM_X = 2880;

const CAVE_LANDING = Object.freeze([2772, 9341, 0]); // t1487, t1902
const POLLUTED_TICKS = 29; // t3800 -> t3829
const STUMP_TICKS = 7; // t487 -> t494 and every later crossing
const GUJUO_VIEW = 15;

const TEXT = Object.freeze({
  NOTES_LOOK: "You look through the notes Radimus gave you...",
  NOTES_MENU: ["Read Mission Briefing.", "Start Mapping Kharazi Jungle."],
  NOTES_DONE: "The map of the Kharazi Jungle is complete! Radimus<br>Erkle will be pleased.",
  NOTES_DONE_MENU: ["Read Mission Briefing.", "Close."],
  NOTES_AWAY: "You put the notes away.", // Wiki: Transcript, "Reading the complete Radimus notes"
  BRIEFING: [
    "<col=0000ff>Legends' Quest</col><br>Map the Kharazi Jungle, at the Southern tip of Karamja. There are<br>three key areas left to map.<br>Try to contact the Kharazi tribe and establish friendly relations.<br>Bring back a token of the Kharazi's esteem, as proof that you have",
    "completed your task.",
    "<col=0000ff>Note:</col><br>There are foresters nearby who have some basic knowledge of the<br>jungle. It would be wise to speak to them before venturing in.",
  ],
  NOT_IN_JUNGLE: "You're not even in the Kharazi Jungle yet. You need to get to the<br>Southern end of Karamja before you can start mapping.",
  MAP_PREPARE: "You prepare to start mapping this area...",
  MAP_ADDED: "You use your Crafting skill to neatly add a new section<br>to your map.",
  MAP_MORE: "You still have some sections of the map to complete.",
  MAP_DONE: "Well done! You have finished mapping the Kharazi<br>Jungle. Radimus Erkle will be pleased.",
  MAP_MESS: "You make a mess of the map, but you think you can reuse this papyrus.", // Wiki: Transcript, "Completing the Radimus notes"
  MAP_ALREADY: "You have already completed this part of the map.", // Wiki: the same section
  // Ours: neither source has the refusals for missing materials or Crafting below 50.
  MAP_NO_MATERIALS: "You need some papyrus and charcoal to complete the map.",
  MAP_NO_CRAFTING: "You need a Crafting level of at least 50 to complete the map.",

  EVAPORATES: ["The heat in this jungle is terrific.", "The water from your golden bowl evaporates."],
  SWING_TREE: "You swing your axe at the tree.",
  SWING_BUSH: "You swing your machete at the jungle plant.",
  WOOD: "You get some wood.",
  THROUGH_TREE: "You hack your way through the tree.",
  THROUGH_BUSH: "You hack your way through the jungle bush.",
  DEEPER: "You move deeper into the jungle.",
  BLOCKED: "This way is blocked off, no chance to get through here!",
  // Ours: the three refusals below are in no source (the Wiki only names what is needed).
  NO_NOTES: "You'll get lost in this jungle without a map. You decide not to go any further.",
  NO_AXE: "You need an axe you can use to cut through the jungle.",
  NO_MACHETE: "You need a machete to hack through the jungle.",

  SWING: ["You swing the bullroarer above your head.", "You feel a bit silly at first, but soon it makes an interesting sound."],
  MOVEMENT: "You see some movement in the trees...",
  MAN: "...and a tall, dark, charismatic-looking man approaches you.",
  APPROACHES: "Gujuo approaches.",
  OOMLIE: (name) => `The roaring sound attracts a nearby ${name}!`,
  TOO_BUSY: "You're a bit too busy to do that at the moment.",
  NOTHING_MUCH: "Nothing much seems to happen, though.", // Wiki: Transcript, "Swinging the bullroarer anywhere else..."
  GUJUO_GONE: "Gujuo disappears into the Kharazi Jungle as swiftly as he appeared...",
  GUJUO_LEAVING: [
    "I am tired, Bwana, I must go and rest...", // t1393, t1423
    "Ouch! The mosquitoes are biting! I'm going for a<br>swim...", // t1764
    "I must go and hunt now, Bwana...", // t1838, t6144
    "I have work to do Bwana, best of luck on your quest...", // t3930, t8176
    "I have to collect herbs now, Bwana...", // e3c9417b t2796
    "I must check in on my people... these are dangerous times.", // Wiki: Transcript
  ],

  ROCKS_NOTHING: "You search the rocks but see nothing significant.", // Wiki: Transcript, before agreeing to help
  ROCKS_FIRST: "You search the rocks but see nothing significant...",
  ROCKS_AT_FIRST: "...at first.",
  CREVICE: "You see that there is a small crevice that you may be able to crawl through.",
  CREVICE_TITLE: "Crawl through hole?",
  CREVICE_MENU: ["Yes, I'll crawl through. I'm very athletic.", "No, I'm a bit claustrophobic."],
  CREVICE_NO: "You decide against forcing yourself into the tiny crevice.",
  CRAWL: ["You try to crawl through...", "You contort your body to fit the crevice."],
  CRAWL_IN: [
    "You adroitly squeeze, serpent-like, into the crevice.",
    "You find a small narrow tunnel that goes for some distance.",
    "After some time, you find a small cave opening... and walk through.",
  ],
  CRAWL_FAIL: [
    "You get cramped in the tiny space and start to suffocate.",
    "You wriggle and wriggle but you cannot get out...",
    "Eventually you manage to break free.",
    "But you scrape yourself very badly as you force your way out.",
    "And you're totally exhausted from the ordeal.",
  ],
  // Ours: the Wiki gives the level (50 Agility) and no words for lacking it.
  CRAWL_NO_AGILITY: "You need an Agility level of at least 50 to crawl through the crevice.",
  SHORTCUT: "You try to crawl through the gap, but you aren't familiar enough with this cave so get lost and come back out.",

  REEDS_KNIFE: "You need a knife to cut these reeds to size.",
  REED_CUT: "You use your machete to cut down a reed.",
  REED_CUT_KNIFE: "You use your knife to cut down a reed.", // Ours: the machete's line with the tool the box asks for
  POOL_LOOK: "A pretty babbling spring. The water bubbles with a strange effervescence.", // Wiki: Transcript
  POOL_INVESTIGATE: "The water's hard to reach with all these rocks around. There's a narrow gap, but you'll struggle to fit a container through it.", // Wiki
  POLLUTED_LOOK: "Something's wrong with the sacred water!", // Wiki
  POLLUTED_INVESTIGATE: "A slow but steady trickle of mud and filth is making its way to the surface and then disappearing into the ground again. It stinks!", // Wiki
  SIPHON_BLESSED: "You use the hollow reed to siphon some water from the<br>pool into your blessed golden bowl. The water bubbles<br>and sparkles as if alive.",
  // Wiki: Transcript, the three "Using a hollow reed on the pool with ..." sections (the first two as the Wiki has them, sic).
  SIPHON_PLAIN: "You use the hollow reed to siphon some water from the pool into your vial The water doesn't seem as sparkly as it looked in the pool.",
  SIPHON_ENCHANTED: "You use the hollow reed to siphon some water from the pool into your enchanted vial. The water bubbles and sparkles as if alive.",
  REED_SOAKED: "The hollow reed is soaked through with water.",
  POOL_DRIED: "It looks as if this pool has dried up. A thick black sludge has replaced the sparkling pure water, and it smells like death. Maybe Gujuo knows what's happened.",

  SEEDS_IN_BOWL: "You place the seeds into the golden bowl of pure sacred<br>water.",
  GERMINATING: "You start to see little shoots growing on the seeds. They're germinating!",
  SEEDS_LOOK: "These seeds look magical. They need to be germinated in pure sacred water.", // Wiki: Transcript
  GERMINATED_LOOK: "These seeds have been germinated in pure sacred water<br>and are ready to be planted in fertile soil.",
  SKETCH: "It's a hastily-scribbled charcoal drawing, depicting a bowl.<br>This is what Gujuo was referring to when he said that<br>you needed to make a vessel made from the metal of<br>the sun.",
  MIX_ARDRIGAL: "You mix the Ardrigal into the Vial of Water.",
  MIX_SNAKE_WEED: "You mix the Snake Weed into the Vial of Water.", // Ours: the Ardrigal line for the other herb (Wiki: either order works)
  MIX_BOTH: "You mix the two ingredients together",
  BREW: "It makes a heady brew. This must be what Gujuo was<br>talking about. You certainly would need to be brave to<br>drink this!",
  POTION_ASK: "The Bravery Potion bubbles with a strange<br>effervescence, but it smells very strange, like oily burnt<br>oranges. Are you sure you want to drink it?",
  POTION_TITLE: "Drink the so-called 'Bravery Potion'?",
  POTION_MENU: ["Yes, I'll bravely drink the Bravery Potion.", "Actually, let me think it over a while longer; it smells a bit odd."],
  POTION_NO: "You sensibly stopper the vial and place it back in your<br>inventory. You consider that things aren't so desperate<br>yet that you need to rely on strange jungle potions to<br>make you brave.",
  POTION_YES: "You bravely swig down the entire contents of the vial<br>and then wait for some sort of internal explosion. After<br>a few seconds, you realise that you actually feel alright.",
  NOTHING: "Nothing interesting happens.",
});

const colour = (done) => (done ? "<col=0000ff>" : "<col=ff0000>");
const state = (done) => (done ? "*** Completed ***" : "*** Incomplete ***");
/** The notes' status sheet (t536, t596, t645): red while a section is open, blue once mapped. */
function statusSheet(bits) {
  const east = (bits & SECTION.EAST) !== 0;
  const middle = (bits & SECTION.MIDDLE) !== 0;
  const west = (bits & SECTION.WEST) !== 0;
  return `*** Mapping the Kharazi Jungle ***<br>${colour(east)}Eastern Kharazi Jungle - ${state(east)}<br>`
    + `${colour(middle)}Middle Kharazi Jungle- ${state(middle)}<br>${colour(west)}Western Kharazi Jungle- ${state(west)}`;
}

function sectionAt(x) {
  if (x < SECTION_MIDDLE_FROM_X) return SECTION.WEST;
  return x < SECTION_EAST_FROM_X ? SECTION.MIDDLE : SECTION.EAST;
}

function register(api, common) {
  const {
    Location, Skill, Item, GameObject, ObjectManager, MapObjects, RegionManager, CombatFactory, World, ChatType,
  } = api.core;
  const { STAGE, NPC, ITEM, LOC, ATTR } = common;

  const { ownLocs } = common;
  const MACHETES = [ITEM.MACHETE, ITEM.OPAL_MACHETE, ITEM.JADE_MACHETE, ITEM.RED_TOPAZ_MACHETE];
  const TREES = new Map([[LOC.JUNGLE_TREE_1, LOC.JUNGLE_STUMP_1], [LOC.JUNGLE_TREE_2, LOC.JUNGLE_STUMP_2]]);
  const BUSHES = new Map([[LOC.JUNGLE_PLANT_1, LOC.JUNGLE_PLANT_SLASHED], [LOC.JUNGLE_PLANT_2, LOC.JUNGLE_PLANT_SLASHED]]);
  const THICKET = new Set([...TREES.keys(), ...TREES.values(), ...BUSHES.keys(), LOC.JUNGLE_PLANT_SLASHED, LOC.JUNGLE_TREE_LOGS]);
  /** What the bullroarer can anger (Wiki: Transcript), by cache name. */
  const ANGERED = new Map([["jungle wolf", "Jungle Wolf"], ["oomlie bird", "Oomlie Bird"], ["tormented warrior", "Tormented Warrior"]]);
  const npcName = (npc) => String(npc.getDefinition?.()?.getName?.() ?? "").toLowerCase();

  // ---- helpers --------------------------------------------------------------------------------------
  const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const holdsMachete = (player) => MACHETES.some((id) => common.carries(player, id));
  function inJungle(player) {
    const [x, y, z] = xyz(player.getLocation());
    return z === PLANE && x >= KHARAZI.minX && x <= KHARAZI.maxX && y >= KHARAZI.minY && y <= KHARAZI.maxY;
  }
  function usableAxe(player) {
    const request = { player, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    return request.axe;
  }
  const options = (texts, actions) => texts.map((text, index) => [text, actions[index]]);

  // ---- Radimus notes --------------------------------------------------------------------------------
  function readBriefing(player) {
    common.chain(player, TEXT.BRIEFING.map((text) => ({ text })));
  }

  function readNotes(player) {
    common.itemBox(player, ITEM.RADIMUS_NOTES, TEXT.NOTES_LOOK,
      () => common.menu(player, "Select an option", options(TEXT.NOTES_MENU, [readBriefing, startMapping])));
  }

  function readCompleteNotes(player) {
    common.itemBox(player, ITEM.RADIMUS_NOTES_COMPLETE, TEXT.NOTES_DONE,
      () => common.menu(player, "Select an option", options(TEXT.NOTES_DONE_MENU, [readBriefing, putNotesAway])));
  }

  function putNotesAway(player) {
    common.closeChat(player);
    common.message(player, TEXT.NOTES_AWAY);
  }

  const showStatus = (player) => common.itemBox(player, ITEM.RADIMUS_NOTES, statusSheet(common.attr(player, ATTR.MAP)));

  function startMapping(player) {
    if (!common.has(player, ITEM.RADIMUS_NOTES)) return;
    // Ours: every section is drawn but a box was closed before the notes were finished; they are finished now.
    if ((common.attr(player, ATTR.MAP) & SECTION.ALL) === SECTION.ALL) {
      sectionDrawn(player);
      return;
    }
    if (!inJungle(player)) {
      common.mesbox(player, TEXT.NOT_IN_JUNGLE);
      return;
    }
    const section = sectionAt(player.getLocation().getX());
    if (common.hasFlag(player, ATTR.MAP, section)) {
      common.itemBox(player, ITEM.RADIMUS_NOTES, TEXT.MAP_ALREADY, showStatus);
      return;
    }
    if (!common.has(player, ITEM.PAPYRUS) || !common.has(player, ITEM.CHARCOAL)) {
      common.mesbox(player, TEXT.MAP_NO_MATERIALS);
      return;
    }
    // Wiki (Legends' Quest): 50 Crafting, boostable, to map the jungle with the notes.
    if (level(player, Skill.CRAFTING) < 50) {
      common.mesbox(player, TEXT.MAP_NO_CRAFTING);
      return;
    }
    common.mesbox(player, TEXT.MAP_PREPARE, () => {
      common.anim(player, SEQ.MAPPING);
      common.after(player, 1, () => drawSection(player, section));
    });
  }

  function drawSection(player, section) {
    if (!common.has(player, ITEM.RADIMUS_NOTES) || !common.has(player, ITEM.PAPYRUS) || !common.has(player, ITEM.CHARCOAL)) return;
    if (level(player, Skill.CRAFTING) < 50) return common.mesbox(player, TEXT.MAP_NO_CRAFTING);
    // Wiki: an attempt can fail and keep the papyrus. Ours: one attempt in four (no source has the chance).
    if (Math.random() < 0.25) {
      common.itemBox(player, ITEM.RADIMUS_NOTES, TEXT.MAP_MESS);
      return;
    }
    common.take(player, ITEM.PAPYRUS, 1);
    common.setFlag(player, ATTR.MAP, section);
    common.itemBox(player, ITEM.RADIMUS_NOTES, TEXT.MAP_ADDED, () => {
      common.anim(player, SEQ.MAPPING);
      common.after(player, 1, () => sectionDrawn(player));
    });
  }

  function sectionDrawn(player) {
    if (!common.has(player, ITEM.RADIMUS_NOTES)) return;
    if ((common.attr(player, ATTR.MAP) & SECTION.ALL) !== SECTION.ALL) {
      common.message(player, TEXT.MAP_MORE);
      showStatus(player);
      return;
    }
    common.itemBox(player, ITEM.RADIMUS_NOTES_COMPLETE, TEXT.MAP_DONE, () => common.after(player, 1, () => {
      if (!common.replaceInSlot(player, ITEM.RADIMUS_NOTES, ITEM.RADIMUS_NOTES_COMPLETE, 1)) return;
      common.advance(player, STAGE.MAPPED);
      showStatus(player);
    }));
  }

  // ---- hacking into the jungle ----------------------------------------------------------------------
  const chopping = new WeakMap();
  const canNavigate = (player) => common.complete(player)
    || (common.stage(player) >= STAGE.STARTED && common.hasAny(player, [ITEM.RADIMUS_NOTES, ITEM.RADIMUS_NOTES_COMPLETE]));

  function worldObject(id, [x, y, z]) {
    return MapObjects.get(id, new Location(x, y, z), null);
  }

  /** The stump or slashed bush, for everyone, and the plant back after 7 ticks (t487 -> t494). */
  function fell(object, stumpId) {
    const id = object.getId();
    const tile = xyz(object.getLocation());
    ObjectManager.replaceInPlace(object, new GameObject(stumpId, object.getLocation().clone(), object.getType(), object.getFace(), null));
    common.worldLater(STUMP_TICKS, () => {
      const stump = worldObject(stumpId, tile);
      if (stump) ObjectManager.replaceInPlace(stump, new GameObject(id, stump.getLocation().clone(), stump.getType(), stump.getFace(), null));
    });
  }

  const inThicket = ([x, y, z]) => (MapObjects.getObjectsAt(new Location(x, y, z), null) ?? []).some((object) => THICKET.has(object.getId()));

  /**
   * The full bowl loses its water as a plant is cut, before the swing's message (t7626). Ours: the chance, per
   * click; the Wiki says "has a chance". The Wiki's teleport rule is left out: the bowl stayed full at t7276.
   */
  function evaporate(player) {
    if (!common.has(player, ITEM.BLESSED_BOWL_PURE) || Math.random() >= 0.25) return;
    for (const line of TEXT.EVAPORATES) common.message(player, line);
    common.replaceInSlot(player, ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL, 1);
    common.setAttr(player, ATTR.BOWL_USES, 0);
  }

  function chopDown({ player, object }) {
    const id = object.getId();
    const tree = TREES.has(id);
    if (!canNavigate(player)) {
      common.mesbox(player, TEXT.NO_NOTES);
      return;
    }
    // Wiki (Kharazi Jungle): "A machete and a Woodcutting axe are required to hack through the dense jungle".
    const axe = usableAxe(player);
    if (!axe) {
      common.message(player, TEXT.NO_AXE);
      return;
    }
    if (!holdsMachete(player)) {
      common.message(player, TEXT.NO_MACHETE);
      return;
    }
    evaporate(player);
    common.message(player, tree ? TEXT.SWING_TREE : TEXT.SWING_BUSH);
    const running = chopping.get(player);
    // A second click on the plant being cut only swings again (t833, t3098): the rolls keep their clock.
    if (running && running.object === object && running.at.equals(player.getLocation())) {
      if (!tree) common.sound(player, SFX.WOODCHOP);
      return;
    }
    const chop = { object, id, tree, axe, at: player.getLocation().clone(), tick: 0 };
    chopping.set(player, chop);
    if (tree) common.anim(player, axe.animationId);
    else common.sound(player, SFX.WOODCHOP);
    common.later(player, 1, () => chopTick(player, chop));
  }

  function stillChopping(player, chop) {
    return chopping.get(player) === chop && player.getLocation().equals(chop.at) && player.getHitpoints() > 0
      && !player.isTeleportingReturn() && chop.object.getId() === chop.id && MapObjects.exists(chop.object) && canNavigate(player) && holdsMachete(player);
  }

  /** Rolls come two ticks after the swing and then every four (t485-487, t699-705, t791-821). */
  function chopTick(player, chop) {
    if (!stillChopping(player, chop)) {
      if (chopping.get(player) === chop) chopping.delete(player);
      return;
    }
    chop.tick++;
    const roll = chop.tick >= 2 && (chop.tick - 2) % 4 === 0;
    if (!chop.tree) common.sound(player, SFX.WOODCHOP);
    if (roll) {
      if (!chop.tree) common.sound(player, SFX.WOODCHOP);
      rollWood(player, chop);
      // Ours: the chance of getting through on a roll (16 of 68 tree rolls and 13 of 17 bush rolls in the
      // capture, at 64 Woodcutting with a rune axe; neither source has a rule).
      if (Math.random() < (chop.tree ? 0.25 : 0.75)) {
        chopping.delete(player);
        through(player, chop);
        return;
      }
    }
    if (chop.tree) { if (roll) common.anim(player, chop.axe.animationId); } else common.anim(player, SEQ.MACHETE);
    common.later(player, 1, () => chopTick(player, chop));
  }

  function rollWood(player, chop) {
    // Ours: the chance (about one roll in four on trees, one in two on bushes in the capture), and the XP of
    // ordinary logs (the capture's update_stat does not show the amount).
    if (Math.random() >= (chop.tree ? 0.25 : 0.5) || common.freeSlots(player) < 1) return;
    common.message(player, TEXT.WOOD);
    api.emitCustomEvent("woodcutting:count-log", { player }); // tracking_logs_chopped, once per log (t485)
    player.getInventory().add(new Item(ITEM.LOGS, 1));
    player.getSkillManager().addExperiences(Skill.WOODCUTTING, 25);
  }

  function through(player, chop) {
    const [px, py, pz] = xyz(player.getLocation());
    const [ox, oy] = xyz(chop.object.getLocation());
    const dx = Math.sign(ox - px);
    const dy = Math.sign(oy - py);
    common.message(player, chop.tree ? TEXT.THROUGH_TREE : TEXT.THROUGH_BUSH);
    common.anim(player, -1);
    player.setPositionToFace(null);
    fell(chop.object, (chop.tree ? TREES : BUSHES).get(chop.id));
    // Standing on the plant's own tile there is nowhere to come out (t3975).
    if (dx === 0 && dy === 0) {
      common.message(player, TEXT.BLOCKED);
      return;
    }
    // One tile past the plant, in the direction it was cut from (t705: from (2933,2936) through the
    // tree at (2932,2937) to (2931,2938); t1236: three tiles, through a two-tile tree).
    const landing = [ox + dx, oy + dy, pz];
    if (inThicket(landing)) common.message(player, TEXT.DEEPER);
    // Ours: placed on the landing tile in this tick (live sends the two or three tiles as one walk step).
    common.moveTo(player, landing);
  }

  // ---- bullroarer and Gujuo -------------------------------------------------------------------------
  const approaching = new WeakMap();

  function swingBullroarer(player) {
    if (common.isBusy(player)) return;
    if (CombatFactory.inCombat(player)) {
      common.message(player, TEXT.TOO_BUSY);
      return;
    }
    const outcome = swingOutcome(player);
    common.run(player, [
      { run: () => {
        for (const line of TEXT.SWING) common.message(player, line);
        common.gfx(player, GFX.BULLROARER, GFX.BULLROARER_HEIGHT);
        common.anim(player, SEQ.BULLROARER);
        common.sound(player, SFX.BULLROARER);
      } },
      { wait: 1 },
      ...outcome,
    ]);
  }

  function swingOutcome(player) {
    if (!inJungle(player)) {
      const forester = nearby(player, (npc) => npc.getId() === NPC.FORESTER_M || npc.getId() === NPC.FORESTER_F, 8);
      // Wiki (Transcript, "Swinging the bullroarer near a jungle forester"): the forester answers.
      if (forester && common.units.talk?.foresterHearsBullroarer) {
        return [{ run: () => common.after(player, 1, () => common.units.talk.foresterHearsBullroarer(player, forester)) }];
      }
      return [{ msg: TEXT.NOTHING_MUCH }];
    }
    // Wiki: "Occasionally when swinging the bullroarer near a monster in the jungle". Ours: one swing in
    // eight with such a monster within eight tiles (one of the capture's seven jungle swings, t6148).
    const monster = Math.random() < 0.125 ? nearby(player, (npc) => ANGERED.has(npcName(npc)), 8) : null;
    if (monster) {
      return [{ run: () => {
        common.message(player, TEXT.OOMLIE(ANGERED.get(npcName(monster))));
        monster.getCombat().attack(player);
      } }];
    }
    return [{ msg: TEXT.MOVEMENT }, { wait: 1 }, { run: () => {
      common.message(player, TEXT.MAN);
      gujuoComes(player);
    } }];
  }

  function nearby(player, matches, range) {
    const [px, py, pz] = xyz(player.getLocation());
    let best = null;
    let bestDistance = range + 1;
    for (const npc of World.getNpcs()) {
      if (!npc || npc.getHitpoints?.() <= 0 || !matches(npc)) continue;
      const [x, y, z] = xyz(npc.getLocation());
      const distance = Math.max(Math.abs(x - px), Math.abs(y - py));
      if (z === pz && distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  /**
   * Gujuo steps out of the trees a few tiles off, facing south, and walks up (t1285: (2858,2924) for a
   * player at (2863,2928); t6107: (2771,2932) for (2776,2936); t6189: (2781,2935) for (2778,2931)).
   * Ours: which tile, three to five tiles off on each axis, with a clear walk to the player; in a pocket of
   * the jungle too small for that, the nearest free tile beside them.
   */
  function clearWalk([x, y, z], [px, py]) {
    while (Math.max(Math.abs(px - x), Math.abs(py - y)) > 1) {
      const nx = x + Math.sign(px - x);
      const ny = y + Math.sign(py - y);
      if (!RegionManager.canMove(x, y, nx, ny, z, 1, 1, null)) return false;
      x = nx;
      y = ny;
    }
    // Within arm's reach of the player, not across a plant or a wall.
    return RegionManager.canMove(x, y, px, py, z, 1, 1, null);
  }

  /** `from`: the tile he comes out on, from the player, when the way is clear. `speaks`: see `gujuoWalks`. */
  function gujuoComes(player, { from = null, speaks = false } = {}) {
    common.despawn(player, NPC.GUJUO);
    const [px, py, pz] = xyz(player.getLocation());
    const offsets = [-5, -4, -3, 3, 4, 5];
    const clear = (candidate) => !RegionManager.blocked(new Location(...candidate), null) && clearWalk(candidate, [px, py]);
    const tiles = from && clear([px + from[0], py + from[1], pz]) ? [[px + from[0], py + from[1], pz]]
      : offsets.flatMap((dx) => offsets.map((dy) => [px + dx, py + dy, pz])).filter(clear);
    let tile = tiles[Math.floor(Math.random() * tiles.length)];
    tile ??= [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => [px + dx, py + dy, pz])
      .find(clear);
    const npc = common.spawn(player, NPC.GUJUO, tile ?? [px, py - 1, pz], {});
    if (!npc) return;
    const walk = { npc, speaks, ticks: 0, firstMeeting: common.stage(player) < STAGE.MET_GUJUO };
    approaching.set(player, walk);
    common.later(player, 1, () => gujuoWalks(player, walk));
  }

  /**
   * `walk.speaks`, at the replaced pole: he speaks first as he reaches a player who stands still (fa746e61 t8263), not one on
   * the move (e3c9417b t2764-2766). Inferred: he speaks once they stop, as he does after the bullroarer (189a3dd8 t3673-3676). Ours: with a box or a window up he waits to be talked to, and there he stays for a
   * player who goes off.
   */
  function gujuoWalks(player, walk) {
    const { npc } = walk;
    if (approaching.get(player) !== walk || common.findSpawn(player, NPC.GUJUO) !== npc) return;
    const [px, py, pz] = xyz(player.getLocation());
    let [x, y, z] = xyz(npc.getLocation());
    const far = () => Math.max(Math.abs(px - x), Math.abs(py - y));
    // Ours: out of sight he is gone without a word (the capture only shows him leave a client's view, t3235).
    if (z !== pz || far() > GUJUO_VIEW) {
      approaching.delete(player);
      if (!walk.speaks) common.despawn(player, NPC.GUJUO);
      return;
    }
    walk.ticks++;
    npc.setPositionToFace(player.getLocation());
    if (far() > 1) {
      const dx = Math.sign(px - x);
      const dy = Math.sign(py - y);
      npc.getMovementQueue().walkStep(dx, dy);
      x += dx;
      y += dy;
    }
    // The first time he speaks as his last step lands (t1289); Ours: also once he has been held up for 12 ticks.
    if (walk.firstMeeting && (far() <= 1 || walk.ticks >= 12)) {
      approaching.delete(player);
      if (common.stage(player) >= STAGE.MET_GUJUO) return;
      common.message(player, TEXT.APPROACHES);
      common.advance(player, STAGE.MET_GUJUO);
      common.units.talk?.gujuo?.(player, npc, { firstMeeting: true });
      watchGujuo(player, npc);
      return;
    }
    if (walk.speaks && far() <= 1 && !player.getMovementQueue().hasPendingWork()) {
      approaching.delete(player);
      const quiet = !common.talks.covered(player) && player.getPacketSender().getChatboxGroupId() < 0 && !player.getDialogueManager().isActive();
      if (quiet && !common.talks.gone(player)) common.units.talk?.gujuo?.(player, npc, {});
      return;
    }
    if (!walk.firstMeeting && !walk.speaks && far() <= 1) {
      approaching.delete(player);
      // With the pool just found dry he speaks first again (t3811); on the capture's other visits he waits to be talked to
      // (t1411, t1674, t1773, t3170, t6111, t6191). Open: on four such visits in public recordings he speaks first to a
      // player who stands or comes to stand (827919fb t1329, t3640, t5210; 189a3dd8 t3676).
      if (common.stage(player) === STAGE.POOL_DRIED && !player.getDialogueManager().isActive()) common.units.talk?.gujuo?.(player, npc, {});
      watchGujuo(player, npc);
      return;
    }
    common.later(player, 1, () => gujuoWalks(player, walk));
  }

  /** Ours: once he has arrived he stays until a farewell, or goes unseen when the player is out of sight. */
  function watchGujuo(player, npc) {
    common.later(player, 5, () => {
      if (common.findSpawn(player, NPC.GUJUO) !== npc || approaching.has(player)) return;
      const [px, py, pz] = xyz(player.getLocation());
      const [x, y, z] = xyz(npc.getLocation());
      if (z !== pz || Math.max(Math.abs(px - x), Math.abs(py - y)) > GUJUO_VIEW) common.despawn(player, NPC.GUJUO);
      else watchGujuo(player, npc);
    });
  }

  /**
   * Gujuo goes: the message, the NPC removed and his parting line, all in one tick (t1393). `line` picks
   * the line; without it one of the recorded and Wiki ones is drawn.
   */
  function gujuoLeaves(player, { line, silent = false } = {}) {
    approaching.delete(player);
    common.despawn(player, NPC.GUJUO);
    // `silent`: he has led the player out of the jungle himself, and only goes.
    if (silent) return;
    common.message(player, TEXT.GUJUO_GONE);
    const text = line ?? TEXT.GUJUO_LEAVING[Math.floor(Math.random() * TEXT.GUJUO_LEAVING.length)];
    common.chain(player, [{ npc: NPC.GUJUO, text, expression: LINES[`Gujuo|${text.replace(/<br>/g, " ")}`] }]);
  }

  // ---- the cave entrance ----------------------------------------------------------------------------
  function searchRocks({ player }) {
    if (common.isBusy(player)) return;
    const stage = common.stage(player);
    if (stage < STAGE.AGREED) {
      common.message(player, TEXT.ROCKS_NOTHING);
      return;
    }
    if (stage > STAGE.AGREED) {
      offerCrevice(player);
      return;
    }
    common.run(player, [
      { msg: TEXT.ROCKS_FIRST },
      { wait: 3 },
      { run: () => {
        common.message(player, TEXT.ROCKS_AT_FIRST);
        common.advance(player, STAGE.FOUND_CAVE);
      } },
    ], { onFinish: (completed) => { if (completed !== false) offerCrevice(player); } });
  }

  function offerCrevice(player) {
    if (common.isBusy(player)) return;
    common.mesbox(player, TEXT.CREVICE,
      () => common.menu(player, TEXT.CREVICE_TITLE, options(TEXT.CREVICE_MENU, [crawlIn, declineCrevice])));
  }

  const declineCrevice = (player) => common.mesbox(player, TEXT.CREVICE_NO);

  function crawlIn(player) {
    common.closeChat(player);
    if (common.isBusy(player) || common.stage(player) < STAGE.FOUND_CAVE) return;
    // Wiki (Legends' Quest): 50 Agility, boostable, to squeeze past the rocks.
    if (level(player, Skill.AGILITY) < 50) {
      common.mesbox(player, TEXT.CRAWL_NO_AGILITY);
      return;
    }
    // Ours: one crawl in four fails (one of the capture's three, t1870; no source has the chance) for the
    // recorded 5 damage.
    const fails = Math.random() < 0.25;
    const start = [{ msg: TEXT.CRAWL[0] }, { wait: 1 }, { msg: TEXT.CRAWL[1] }, { wait: 1 }];
    if (fails) {
      const steps = [...start];
      for (const line of TEXT.CRAWL_FAIL) steps.push({ msg: line }, { wait: 2 });
      steps.push({ hit: 5 });
      common.run(player, steps);
      return;
    }
    common.run(player, [
      ...start,
      { msg: TEXT.CRAWL_IN[0] },
      { wait: 2 },
      { msg: TEXT.CRAWL_IN[1] },
      { tele: CAVE_LANDING },
      { wait: 2 },
      { msg: TEXT.CRAWL_IN[2] },
      { wait: 2 },
    ]);
  }

  /** Before the quest is done the shortcut only turns the player back; afterwards it is the Agility shortcut's. */
  function squeezeShortcut(event) {
    if (common.complete(event.player)) return false;
    common.mesbox(event.player, TEXT.SHORTCUT);
    return true;
  }

  // ---- reeds and the pool ---------------------------------------------------------------------------
  /** Ours: the pool is dry from the germinated seeds (13) until the bowl is filled at the source (25). */
  const poolDry = (player) => common.stage(player) >= STAGE.GERMINATED && common.stage(player) < STAGE.SOURCE_WATER;
  /** The sludge is on screen only after the player found the pool dry (stage 14), as live changes the loc then. */
  const poolFoul = (player) => poolDry(player) && common.stage(player) >= STAGE.POOL_DRIED;

  function takeReeds({ player }) {
    if (!common.has(player, ITEM.KNIFE)) {
      common.mesbox(player, TEXT.REEDS_KNIFE);
      return;
    }
    cutReed(player, TEXT.REED_CUT_KNIFE);
  }

  function cutReed(player, text) {
    if (common.isBusy(player)) return;
    common.run(player, [
      { anim: SEQ.MACHETE },
      { wait: 1 },
      { run: () => {
        common.message(player, text);
        common.give(player, ITEM.HOLLOW_REED, 1);
      } },
    ], { busyVarbit: false });
  }

  function lookPool({ player }) {
    common.mesbox(player, poolFoul(player) ? TEXT.POLLUTED_LOOK : TEXT.POOL_LOOK);
  }

  function investigatePool({ player }) {
    common.mesbox(player, poolFoul(player) ? TEXT.POLLUTED_INVESTIGATE : TEXT.POOL_INVESTIGATE);
  }

  /** Vessels the reed fills, in the order tried. Ours: the order, when several are carried. */
  const VESSELS = [
    { empty: ITEM.BLESSED_BOWL, full: ITEM.BLESSED_BOWL_PURE, text: TEXT.SIPHON_BLESSED, blessed: true },
    { empty: ITEM.ENCHANTED_VIAL, full: ITEM.HOLY_WATER, text: TEXT.SIPHON_ENCHANTED },
    { empty: ITEM.GOLD_BOWL, full: ITEM.BOWL_WATER, text: TEXT.SIPHON_PLAIN },
    { empty: ITEM.VIAL, full: ITEM.VIAL_OF_WATER, text: TEXT.SIPHON_PLAIN },
  ];

  function siphon(player, object) {
    const tile = xyz(object.getLocation());
    if (poolDry(player)) {
      common.advance(player, STAGE.POOL_DRIED);
      ownLocs.show(player, LOC.SACRED_WATER_POLLUTED, tile, { ticks: POLLUTED_TICKS });
      common.mesbox(player, TEXT.POOL_DRIED);
      return;
    }
    const vessel = VESSELS.find((entry) => common.has(player, entry.empty));
    if (!vessel) {
      common.message(player, TEXT.NOTHING);
      return;
    }
    common.replaceInSlot(player, vessel.empty, vessel.full, 1);
    common.take(player, ITEM.HOLLOW_REED, 1);
    if (vessel.blessed) {
      common.setAttr(player, ATTR.BOWL_USES, 0);
      // Only the blessed bowl's water moves the quest on (t3251), and only from Gujuo's blessing (8).
      if (common.stage(player) === STAGE.VESSEL) common.advance(player, STAGE.SACRED_WATER);
    }
    common.chain(player, [{ item: vessel.full, text: vessel.text }, { item: ITEM.HOLLOW_REED, text: TEXT.REED_SOAKED }]);
  }

  // ---- items ----------------------------------------------------------------------------------------
  function germinate(player) {
    common.doubleBox(player, [ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE], TEXT.SEEDS_IN_BOWL, () => common.after(player, 1, () => {
      const seeds = player.getInventory().getAmount(ITEM.YOMMI_SEEDS);
      if (seeds < 1 || !common.has(player, ITEM.BLESSED_BOWL_PURE)) return;
      // Wiki: "this will empty all your bowls if you had more than one".
      while (common.replaceInSlot(player, ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL, 1));
      common.setAttr(player, ATTR.BOWL_USES, 0);
      common.replaceInSlot(player, ITEM.YOMMI_SEEDS, ITEM.YOMMI_SEEDS_GERMINATED, seeds);
      if (common.stage(player) === STAGE.DEMON_FIRE) common.advance(player, STAGE.GERMINATED);
      common.mesbox(player, TEXT.GERMINATING);
    }));
  }

  /** Wiki (Bravery potion): it can only be made once Gujuo has told how, and still after the quest. */
  const knowsPotion = (player) => common.stage(player) >= STAGE.SOURCE;

  function mixHerb(player, herb, mixture, text) {
    if (common.isBusy(player)) return;
    common.run(player, [
      { wait: 1 },
      { run: () => {
        player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
        common.anim(player, SEQ.HERB_VIAL);
      } },
      { wait: 1 },
      { run: () => {
        if (!common.has(player, herb) || !common.has(player, ITEM.VIAL_OF_WATER)) return;
        common.take(player, herb, 1);
        common.replaceInSlot(player, ITEM.VIAL_OF_WATER, mixture, 1);
      } },
    ], { keepAnimation: true });
  }

  function brew(player, herb, mixture) {
    common.doubleBox(player, [herb, mixture], TEXT.MIX_BOTH, () => {
      if (!common.has(player, herb) || !common.has(player, mixture)) return;
      common.anim(player, SEQ.HERB_VIAL);
      common.take(player, herb, 1);
      common.replaceInSlot(player, mixture, ITEM.BRAVERY_POTION, 1);
      common.itemBox(player, ITEM.BRAVERY_POTION, TEXT.BREW);
    });
  }

  function drinkPotion(player) {
    common.itemBox(player, ITEM.BRAVERY_POTION, TEXT.POTION_ASK,
      () => common.menu(player, TEXT.POTION_TITLE, options(TEXT.POTION_MENU, [swigPotion, stopperPotion])));
  }

  function swigPotion(player) {
    if (!common.has(player, ITEM.BRAVERY_POTION)) return;
    common.take(player, ITEM.BRAVERY_POTION, 1);
    common.give(player, ITEM.VIAL, 1);
    common.setAttr(player, ATTR.BRAVERY, 1);
    common.itemBox(player, ITEM.BRAVERY_POTION, TEXT.POTION_YES);
  }

  const stopperPotion = (player) => common.itemBox(player, ITEM.BRAVERY_POTION, TEXT.POTION_NO);

  // ---- hooks ----------------------------------------------------------------------------------------
  const ITEM_OPTIONS = new Map([
    [`${ITEM.RADIMUS_NOTES}:read`, readNotes],
    [`${ITEM.RADIMUS_NOTES}:complete`, startMapping],
    [`${ITEM.RADIMUS_NOTES_COMPLETE}:read`, readCompleteNotes],
    [`${ITEM.BULLROARER}:swing`, swingBullroarer],
    [`${ITEM.SKETCH}:look`, (player) => common.itemBox(player, ITEM.SKETCH, TEXT.SKETCH)],
    [`${ITEM.YOMMI_SEEDS}:look`, (player) => common.itemBox(player, ITEM.YOMMI_SEEDS, TEXT.SEEDS_LOOK)],
    [`${ITEM.YOMMI_SEEDS_GERMINATED}:look`, (player) => common.itemBox(player, ITEM.YOMMI_SEEDS_GERMINATED, TEXT.GERMINATED_LOOK)],
    [`${ITEM.BRAVERY_POTION}:drink`, drinkPotion],
  ]);

  function itemOption(event) {
    const action = ITEM_OPTIONS.get(`${event.itemId}:${String(event.option ?? "").toLowerCase()}`);
    if (!action || event.handled) return;
    event.handled = true;
    action(event.player);
  }

  function itemOnItem(event) {
    if (event.handled) return;
    const { player } = event;
    const pair = [event.usedItemId, event.usedWithItemId];
    const both = (a, b) => pair.includes(a) && pair.includes(b);
    let action = null;
    if (both(ITEM.YOMMI_SEEDS, ITEM.BLESSED_BOWL_PURE)) action = () => germinate(player);
    else if (!knowsPotion(player)) return;
    else if (both(ITEM.ARDRIGAL, ITEM.VIAL_OF_WATER)) action = () => mixHerb(player, ITEM.ARDRIGAL, ITEM.ARDRIGAL_MIXTURE, TEXT.MIX_ARDRIGAL);
    else if (both(ITEM.SNAKE_WEED, ITEM.VIAL_OF_WATER)) action = () => mixHerb(player, ITEM.SNAKE_WEED, ITEM.SNAKEWEED_MIXTURE, TEXT.MIX_SNAKE_WEED);
    else if (both(ITEM.SNAKE_WEED, ITEM.ARDRIGAL_MIXTURE)) action = () => brew(player, ITEM.SNAKE_WEED, ITEM.ARDRIGAL_MIXTURE);
    else if (both(ITEM.ARDRIGAL, ITEM.SNAKEWEED_MIXTURE)) action = () => brew(player, ITEM.ARDRIGAL, ITEM.SNAKEWEED_MIXTURE);
    if (!action) return;
    event.handled = true;
    action();
  }

  function itemOnObject(event) {
    if (event.handled || !event.object) return;
    const { player, itemId, objectId } = event;
    if (objectId === LOC.TALL_REEDS && (MACHETES.includes(itemId) || itemId === ITEM.KNIFE)) {
      event.handled = true;
      cutReed(player, itemId === ITEM.KNIFE ? TEXT.REED_CUT_KNIFE : TEXT.REED_CUT);
    } else if ((objectId === LOC.SACRED_WATER || objectId === LOC.SACRED_WATER_POLLUTED) && itemId === ITEM.HOLLOW_REED) {
      event.handled = true;
      siphon(player, event.object);
    }
  }

  const CLICKS = new Map([
    [`${LOC.JUNGLE_TREE_1}:1`, chopDown], [`${LOC.JUNGLE_TREE_2}:1`, chopDown],
    [`${LOC.JUNGLE_PLANT_1}:1`, chopDown], [`${LOC.JUNGLE_PLANT_2}:1`, chopDown],
    [`${LOC.CAVE_ROCK_1}:1`, searchRocks], [`${LOC.CAVE_ROCK_2}:1`, searchRocks], [`${LOC.CAVE_ROCK_3}:1`, searchRocks],
    [`${LOC.CAVE_SHORTCUT}:1`, squeezeShortcut],
    [`${LOC.TALL_REEDS}:1`, takeReeds],
    [`${LOC.SACRED_WATER}:1`, lookPool], [`${LOC.SACRED_WATER}:2`, investigatePool],
    [`${LOC.SACRED_WATER_POLLUTED}:1`, lookPool],
  ]);

  function objectClick(event) {
    const action = CLICKS.get(`${event.objectId}:${event.clickType}`);
    if (action && action(event) !== false) event.handled = true;
  }

  function logout({ player }) {
    chopping.delete(player);
    approaching.delete(player);
    common.despawn(player, NPC.GUJUO);
    ownLocs.clearAll(player, { quiet: true });
  }

  common.units.jungle = { ...common.units.jungle, gujuoLeaves, gujuoComes, inJungle };

  api.onItemAction(itemOption);
  api.onItemOnItem(itemOnItem);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onObjectInteraction(objectClick);
  api.onPlayerLogout(logout);
}

module.exports = {
  register, statusSheet, sectionAt, TEXT, SEQ, SFX, GFX, SECTION, CAVE_LANDING, KHARAZI, POLLUTED_TICKS, STUMP_TICKS,
};
