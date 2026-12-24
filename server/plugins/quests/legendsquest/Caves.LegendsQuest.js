/**
 * Legends' Quest, the shaman's caves (upper level): everything there that is not a conversation, a trial
 * of the way down (Trials.LegendsQuest.js, registered from here) or the demon's fight.
 *
 * Every text, kind of message, animation, sound, loc change and tick gap below is the user's capture
 * "Legends' Quest" (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - Cave exit 2903/2904 (t1651-1654, t3738): the message, three ticks, the jungle.
 * - Fire wall 2908/2909: Touch before the demon is beaten (t1545-1549); the blessed bowl of pure water
 *   on a wall (t3351-3354, t3614-3617); Touch or Investigate once he is (t3724, t6292, t6478).
 *   Investigate before that is the conversation's. Wiki for the burn, the bucket and the leap out.
 * - Marked wall 2927: Use before the runes (t2211-2212), Search and the riddle (t2220-2231), the five
 *   runes (t2240-2278), the doorway in (t2281-2288) and back out (t2292-2296). Wiki for a wrong rune,
 *   "No, I'll stay here." and Search once the runes are in.
 * - Carved rocks 2928: Look (t2341), Search (t2350, t2373, t2527), a gem on its rock (t2320-2425), the
 *   seventh gem and the light show (t2438-2481). Wiki for a wrong gem and a gem while the book is held.
 * - Book of Binding 730 Read (t2494-2511). Wiki for Enchant-Vials and holy water (their messages are
 *   neither recorded nor on the Wiki, so none are sent).
 * - Golden bowl at an anvil (t2596-2611). Wiki for one bar, the requirements and a failed forging.
 * - Winch 2934/2935: the rope (t4739, gone from view at t4768), Search with it (t4783, t6675), Climb-down
 *   (t4745-4751), the fear without the potion (t4755-4765), the fall (t4790-4803) and the clean descent
 *   (t6680-6689). Wiki for Search without a rope.
 * - Wiki only: the crate, table, bed and desk, the three notes, the shaman's tome, the buried skeleton.
 */
const { openBook, bookPagesFromSpreads } = require("../QuestRuntime");
const Trials = require("./Trials.LegendsQuest");

const PLANE = 0;

const SEQ = Object.freeze({
  REACH: 832, // human_pickuptable
  PUSH: 810,
  BLOWN: 735, // the gem room's lift
  FORGE: 898,
});
const SFX = Object.freeze({ SMOKEPUFF: 1930, FORGE: 2721, EMPTY: 2401 });
const GFX = Object.freeze({ SMOKEPUFF: 86, SMOKEPUFF_HEIGHT: 64, SHOOTING_STAR: 185, BOOK_EFFECT: 198 });

const JUNGLE_LANDING = Object.freeze([2781, 2934, 0]); // t1654
const EXIT_TICKS = 3;

/**
 * The octagram's walls from the map: the tile a wall stands on is outside, and its `inward` step leads in.
 * Keyed by the loc's shape (0 straight, 9 diagonal) and rotation.
 */
const WALL_INWARD = Object.freeze({
  0: Object.freeze([[-1, 0], [0, 1], [1, 0], [0, -1]]),
  9: Object.freeze([[-1, 1], [1, 1], [1, -1], [-1, -1]]),
});
const OCTAGRAM_CENTRE = Object.freeze([2792.5, 9328.5]);
const LEAP_LANDING = Object.freeze([2790, 9334]); // Ours: the tile the capture's walks out end on (t3724, t6478)
// Ours: the Wiki gives the burn but neither its chance nor its damage.
const BURN_CHANCE = 0.25;
const BURN_DAMAGE = 2;
const BUCKET_OF_WATER = 1929;

const MARKED_WALL_OUTSIDE = Object.freeze([2779, 9305]);
const GEM_ROOM_ENTRY = Object.freeze([2774, 9301, 0]); // t2288
const WALLED_CAVERN = Object.freeze([2780, 9306, 0]); // t2294
const RUNE_NAMES = Object.freeze({
  566: "Soul", 558: "Mind", 557: "Earth", 563: "Law",
  556: "Air", 555: "Water", 554: "Fire", 559: "Body", 564: "Cosmic", 562: "Chaos", 561: "Nature", 560: "Death", 565: "Blood",
});
const RUNE_ORDER = Object.freeze([566, 558, 557, 563, 563]);
/** The box of each rune slid in, in order (t2241, t2263, t2268, t2273, t2278). */
const RUNE_BOXES = Object.freeze([
  "You slide the Soul Rune into the first depression. It glows slightly<br>and then merges with the wall. The letter 'S' appears where the Soul<br>Rune merged with the wall.",
  "You slide the Mind Rune into the second depression. It glows slightly<br>and then merges with the wall. The letter 'M' appears where the<br>Mind Rune merged with the wall.",
  "You slide the Earth Rune into the third depression. It glows slightly<br>and then merges with the wall. The letter 'E' appears where the<br>Earth Rune merged with the wall.",
  "You slide the Law Rune into the fourth depression. It glows slightly<br>and then merges with the wall. The letter 'L' appears where the Law<br>Rune merged with the wall.",
  "You slide the Law Rune into the fifth depression. It glows slightly<br>and then merges with the wall. The letter 'L' appears where the Law<br>Rune merged with the wall.",
]);

const GEM_CENTRE = Object.freeze([2764, 9296]); // t2440
const BOOK_TILE = Object.freeze([2765, 9297, 0]); // t2481
const GEM_ROOM_REACH = 20; // tiles from the book to the far rocks
const GEM_TICKS = 8;
const SHOW_GEM_TICKS = 30;
const BOOK_TICKS = 500;
const ALL_GEMS = 0x7f;

const WINCH_TILE = Object.freeze([2759, 9329, 0]);
const WINCH_FACE = 3;
const ROPE_TICKS = 29; // t4739 -> t4768
const LOWER_LANDING = Object.freeze([2377, 4712, 0]); // t4803
const FALL_DAMAGE = 16; // t4803; Wiki: "moderate (15+)"
// Ours: the Wiki has a successful and an unsuccessful descent but no rule; the capture has one of each.
const FALL_CHANCE = 0.5;

// Wiki: Gold bowl. A failed forging can only happen without the sketch (after the quest); its rate is
// not published. Ours: one in two.
const BOWL_FAIL_CHANCE = 0.5;
const BOWL_SECOND_BAR_CHANCE = 135 / 256; // Wiki: Gold bowl
const BOWL_VIALS = 10; // Wiki: Enchanted vial ("enough water to fill ten vials")

const TEXT = Object.freeze({
  EXIT: "You crawl back out from the cavern...",
  // Wiki: Transcript, "Searching the table" to "Searching the desk again".
  TABLE: "You find a scrap of paper with what looks like nonsense written on it.",
  BED: ["You search the flea-infested rags...", "You find a scrap of paper with spidery writing on it."],
  NOTHING_ELSE: "You cannot find anything else in here.",
  CRATE: "You search the crate.",
  CRATE_FOUND: "After some time you find a scrumpled up piece of paper. It looks like rubbish.",
  CRATE_EMPTY: "You can't find anything else in here.",
  DESK: "You give the desk a good search, and find an interesting tome. It looks heavy and very unique.",
  DESK_EMPTY: "You give the desk a good search, but you find nothing else of interest here.",
  // Wiki: Transcript, "Reading the scrawled note" to "Reading the shaman's tome".
  DECODE: "You try your best to decode the writing. This is what you make out:",
  DECODE_SPLIT: ["You try your best to decode the writing...", "This is what you make out:"],
  SCRAWLED: [
    "Day 1... I have prepared the incantations, and will invoke the spirits of my ancestors to pay them homage.",
    "Though I feel a strange presence in these caves, it is with the heart of a lion that I fight my fears and mark the magical octagram of binding.",
    "Day 2... What have I done? My spirit is overthrown by feelings of fear and evil. I feel helpless, and weak... from my teachings, I know - ",
  ],
  SCRAWLED_END: "The note ends there.",
  SCRIBBLED: [
    "The spirit of an ancient one lurks deep within my soul... I am too weak to cast the curse myself and fight the beast within.",
    "Day 3 ...my last hope is that someone will read this and aid me... I am undone and I fear the worst...",
  ],
  SCRIBBLED_END: "You finish reading the note.",
  SCRUMPLED: "Day 4... is it Day 4? I feel so confused... Day 5... A wizened charm will release me, but never magic that would harm...",
  TOME: "You read the ancient shaman's tome. It is written in a strange sort of language but you manage a rough translation...",
  TOME_TEXT: "...scattered are my hopes that I will ever be released from this flaming Octagram. It is the only thing that will contain this beast within. Although its grip over me is weakened with magic, it is hopeless to know if a saviour would guess this. I am doomed...",
  // Wiki: Transcript, "Searching the buried skeleton".
  SKELETON: "It looks as though some poor unfortunate soul died here.",
  SKELETON_NOTHING: "There's nothing interesting about this remains.",

  TOUCH: "You approach the supernatural flames.",
  TOUCH_HEAT: "They give off an incredibly intense heat.",
  TOUCH_SAFE: "You get close, but step back just in time to avoid getting burned. That could have been nasty!",
  TOUCH_SAFE_SAY: "Whew!",
  TOUCH_BURN: "You get too close and the intense heat burns you!", // Wiki: Transcript, "Touching the fire wall"
  TOUCH_BURN_SAY: "Ouch!",
  SPLASH: "You splash some sacred water on the flames.",
  BUCKET: ["The water evaporates into a cloud of steam...", "...before it gets anywhere near the flames."], // Wiki
  PROTECTED: ["You feel completely fine to walk through these flames.", "The magic of Ungadulu's spell protects you from the flames."],
  // Wiki: Transcript, "Investigating the fire wall from the inside".
  LEAP: [
    "This is quite dangerous, but you find a suitable location to jump.",
    "You take a run up...",
    "You sail over the top of the flame wall...",
    "Getting only slightly singed as you go.",
  ],

  WALL_USE: ["You don't see any way to use that.", "Perhaps you should search the door?"],
  WALL_SEARCH: "You search the wall.",
  WALL_FOUND: "You find five slightly round depressions and some strange markings.<br>There is a lot of dirt and mould growing over the markings, but you<br>clear it out. It looks like some kind of message - would you like to<br>try and read it?",
  WALL_MENU_TITLE: "Read message on wall?",
  WALL_MENU: ["Yes, I'll read it.", "No, I won't read it."],
  WALL_NO: "You decide against reading the message. Who needs clues, anyway?",
  RIDDLE: "'Place five stones of magical power - but place them wrong, and your<br>fate will sour. First is the spirit of man or beast, second the place<br>where fools tread least. Third is the soil where plants do grow - and<br>four and five are the rules you must know. Solve this riddle, and<br>overcome your ignorance; arranged correct, it should make sense.",
  WRONG_RUNE: "The rune burns red hot in your hand!", // Wiki: Transcript, "Using the wrong rune on the marked wall"
  LAST_RUNE: "You place the last rune and the illusory wall fades away, revealing a<br>door. Would you like to go through?",
  DOOR_MENU_TITLE: "Select an option",
  DOOR_MENU: ["Yes, I'll go through!", "No, I'll stay here."],
  DOOR_STAY: "You decide to stay where you are.", // Wiki
  DOORWAY: "You walk through the magical doorway...",
  DOOR_IN: "...and emerge in a large cavern filled with pools of water.",
  DOOR_OUT: ["You appear in a small walled cavern.", "There seems to be an exit to the south east."],
  // Wiki: Transcript, "Searching the marked wall after inserting all the runes".
  SMELL: "You find the word 'SMELL' carved into the rock wall, by the outline of the door. What would you like to do?",
  SMELL_MENU: ["Read the message on the wall?", "Investigate the outline of the door."],

  ROCK_LOOK: "It's meant to look like a stalagmite, but there's something unnatural<br>about it. Looking carefully, you notice a strange carving on the<br>rocky surface.",
  ROCK_SEARCH: "You see a faded inscription.",
  ROCK_INSCRIPTION: "You see a faded inscription on the rock. <col=0000ff>'Once there were crystals to<br><col=0000ff>make the pool shine. <col=0000ff>Ordered in stature to retrieve what's mine.'",
  GEM_CLOSER: "You carefully move the gem closer to the rock.",
  GEM_FADE: "The gem soon begins to fade.",
  GEM_NOTHING: "But nothing happens.", // Wiki: Transcript, "Inserting the wrong gem onto a carved rock"
  // Wiki: Carved rock, with the Book of Binding held.
  GEM_BOOK: ["Nothing seems to happen...", "The 'Book of Binding' seems to vibrate in your inventory."],
  GEM_UNTOUCHABLE: "The gem seems untouchable, as if it wasn't even there.", // Wiki: Carved rock
  BOWL_EMPTIED: "You empty the contents of the bowl on the floor.",
  GEM_GRAB: "The spell fizzles and dies for some unknown reason.",
  FORCE: "You feel a powerful force picking you up....",
  GEMS_APPEAR: "All the gems suddenly appear again...",
  LIGHT: "Suddenly the room is lit up with a brilliant light...",
  BOOK_APPEARS: "...Strangely a book appears near the middle of the room.",

  BOWL_MENU_TITLE: "Would you like to make a golden bowl?",
  BOWL_MENU: ["Yes.", "No."],
  BOWL_FORGED: "You forge a beautiful bowl from solid gold.",
  BOWL_TWO_BARS: "You need two Gold Bars to make a bowl.", // Wiki: Transcript, "Making the golden bowl"
  BOWL_MISTAKE: "You make a mistake forging the bowl.", // Wiki: Gold bowl
  BOWL_SPILL: "You pour molten gold all over the floor.", // Wiki: Gold bowl
  // Ours: live's refusals here are not recorded; the wording is the quest's own for the blessing
  // (Wiki transcript: "You need a Prayer level of at least 42 to complete this task.").
  NEED_LEVEL: (skill, level) => `You need ${/^[AEIOU]/.test(skill) ? "an" : "a"} ${skill} level of at least ${level} to complete this task.`,
  NEED_HAMMER: "You need a hammer to work metal bars.", // Ours: the anvils' own line on this server

  // Wiki: Transcript, "Searching the winch".
  WINCH_NO_ROPE: ["You see nothing special about this...", "Perhaps with a rope, it might be a bit more functional."],
  ROPE_THROWN: "You throw a rope around the winch.",
  ROPE_FOUND: "You search the wooden beams and find the rope you attached.",
  DARK: "It's very dark down there. Are you sure you want to go down?",
  DARK_MENU: ["I'm not scared. Let's go!", "Actually, maybe this is a bad idea..."],
  DARK_NO: "You decide not to shimmy down the rope. It's scary down there!",
  PREPARE: "You prepare to climb down the rope.",
  GULP: "Gulp!",
  FEAR: ["But a terrible fear grips you...", "And you can go no further."],
  FEAR_SAYS: ["No! It's too scary!", "Something funny's going on in these caves... I wonder if the Kharazi can help me get past this?"],
  FALL: ["Fear stabs at your heart...", "...and your hands become sweaty.", "You lose your grip on the rope and fall into the pit!"],
  FALL_SAY: "Ahhhhhhhhhhhh!",
  CLEAN: ["Although fear stabs at your heart...", "...you shimmy down the rope and into the darkness."],
  LEDGE: ["You land on a tall ledge...", "It's a long way down!"],
});

/** The Book of Binding's five spreads, line for line (t2494-2511). */
const BINDING_BOOK = Object.freeze([
  [
    ["", "---------------------------------", "    Book of Binding", "---------------------------------", "", "- A treatise on Demons - "],
    ["", "     -- Indexo --      ", "", "", "      Arcana : I          ", "    Instructo : II         ", "      Defeati : III        ", "    Enchanto : IIII"],
  ],
  [
    ["Arcana I: Use holy water to", "determine possession. ", " Slight appearance changes", "may be perceived when", "doused. ", "",
      " Ye legendary weapon", "Silverlight will help to defeat", "any demon by weakening it."],
    [" Arcana II : Be wary of", "demons, who may have special", "forms of attack. ", "", " Use an Octagram of Fire to",
      "confine unearthly creatures", "of the underworld - the", "perfect geometry confuses", "them.                  ", "Eximus"],
  ],
  [
    ["Instructo : Creation of holy", "water must be undertaken", "with determination and", "urgency. ", "", " You must use empty vials,",
      "free of all liquids. ", "", " Read warily the", "enchantment contained", "herewithin in order to magick", "the vial for the holding of",
      "holy or sacred water.", " Take utmost care as you", "enchant them."],
    [" With great care and", "precision place the sacred", "water into a magicked vial", "and stopper it.", "               Eximus"],
  ],
  [
    ["Defeati... the dreaded demon", "will be of unholy power and", "abilities.", " Present yourself before the", "possessed with good intent",
      "and ready manner.", " With least obstruction and", "utmost solemnity hold open", "the pages of this great tome", "in order that the good light",
      "falls upon the victim", "completely.", " Be prepared in every", "capacity, for the demon's", "tricks and wiles will swiftly"],
    ["outwit the unready", "adventurer.", " Attack with vigour and zest", "if you hope to see another", "day.", "                Eximus"],
  ],
  [
    ["Enchanto... ", "", " Possessus valius emptious,", "projectus spellicus avoir valius", "magicus. ", "", " Castus enchanto avoir ",
      "createur valius magicus ", "holious avour defeati ", "Demonicus Absolutus. ", "", " ", " Extralias projectus Magicus", "Holarius "],
    [" Attackanie Demonicus ", "Absolutus distancie airus", "throwus armiues. ", "", "", "                Eximus"],
  ],
]);

/** What this unit's two files share: levels, boxes with their overhead lines, and who sees a loc change. */
function createKit(api, common) {
  const { Skill, World } = api.core;
  const skills = (player) => player.getSkillManager();
  const level = (player, skill) => skills(player).getCurrentLevel(Skill[skill]);
  const xp = (player, skill, amount) => skills(player).addExperiences(Skill[skill], amount);
  const drain = (player, skill, amount) => skills(player).setCurrentLevel(Skill[skill], Math.max(0, level(player, skill) - amount), true);
  const tile = (player) => [player.getLocation().getX(), player.getLocation().getY()];

  /**
   * Chatbox entries one box at a time: an entry's `say` (overhead), `anim` and `with(player)` happen as
   * its box opens, and `then(player)` as the last one is continued. Each box is its own chain, so the
   * step between two boxes runs on the continue itself.
   */
  function boxes(player, entries, then, index = 0) {
    if (index >= entries.length) return then?.(player);
    const entry = entries[index];
    if (entry.say) player.forceChat(entry.say);
    if (entry.anim != null) common.anim(player, entry.anim);
    entry.with?.(player);
    common.chain(player, [entry], () => boxes(player, entries, then, index + 1));
  }

  /** Runs `change(sender)` for every client with the tile in its scene (a loc change the zone sees). */
  function toScene([x, y], change) {
    World.forEachNetworkPlayer((viewer) => {
      if (!viewer.getSession().isTileInScene(x, y, PLANE)) return;
      change(viewer.getPacketSender());
    });
  }

  /** Whether the player meets a level; tells them when not. */
  function meets(player, skill, name, needed) {
    if (level(player, skill) >= needed) return true;
    common.message(player, TEXT.NEED_LEVEL(name, needed));
    return false;
  }

  return { level, xp, drain, tile, boxes, toScene, meets };
}

function register(api, common) {
  const { Location, Item, ItemOnGroundManager } = api.core;
  const { STAGE, ITEM, LOC, ATTR } = common;
  const kit = createKit(api, common);
  const { level, xp, drain, tile, boxes, meets } = kit;
  const { ownLocs } = common;

  /** The carved rocks, in the order the capture placed them; the bits are the older plugin's. */
  const ROCKS = [
    { tile: [2781, 9291], bit: 1, item: ITEM.SAPPHIRE, name: "sapphire" },
    { tile: [2774, 9287], bit: 2, item: ITEM.DIAMOND, name: "diamond" },
    { tile: [2767, 9289], bit: 4, item: ITEM.RUBY, name: "ruby" },
    { tile: [2772, 9295], bit: 8, item: ITEM.RED_TOPAZ, name: "red topaz" },
    { tile: [2771, 9303], bit: 16, item: ITEM.JADE, name: "jade" },
    { tile: [2757, 9297], bit: 32, item: ITEM.EMERALD, name: "emerald" },
    { tile: [2764, 9309], bit: 64, item: ITEM.OPAL, name: "opal" },
  ];
  const GEM_ITEMS = new Set(ROCKS.map((rock) => rock.item));
  /** Per player: the gems lying on rocks right now (`bit -> ground item`) and whether the light show runs. */
  const gemViews = new WeakMap();
  const gemView = (player) => {
    let view = gemViews.get(player);
    if (!view) gemViews.set(player, view = { lying: new Map(), show: false });
    return view;
  };

  // ---- the way out and the shaman's room -----------------------------------------------------------

  function leaveCave({ player }) {
    if (common.isBusy(player)) return;
    common.run(player, [{ msg: TEXT.EXIT }, { wait: EXIT_TICKS }, { tele: JUNGLE_LANDING }]);
  }

  /** Wiki: a note is found while it is not held. */
  function searchTable({ player }) {
    if (common.has(player, ITEM.SCRIBBLED_NOTE)) return common.message(player, TEXT.NOTHING_ELSE);
    common.give(player, ITEM.SCRIBBLED_NOTE);
    common.itemBox(player, ITEM.SCRIBBLED_NOTE, TEXT.TABLE);
  }
  function searchBed({ player }) {
    if (common.has(player, ITEM.SCRUMPLED_NOTE)) return common.message(player, TEXT.NOTHING_ELSE);
    common.message(player, TEXT.BED[0]);
    common.give(player, ITEM.SCRUMPLED_NOTE);
    common.message(player, TEXT.BED[1]);
  }
  function searchCrate({ player }) {
    if (common.has(player, ITEM.SCRAWLED_NOTE)) return common.message(player, TEXT.CRATE_EMPTY);
    common.message(player, TEXT.CRATE);
    common.give(player, ITEM.SCRAWLED_NOTE);
    common.itemBox(player, ITEM.SCRAWLED_NOTE, TEXT.CRATE_FOUND);
  }
  function searchDesk({ player }) {
    if (common.has(player, ITEM.SHAMANS_TOME)) return common.mesbox(player, TEXT.DESK_EMPTY);
    common.give(player, ITEM.SHAMANS_TOME);
    common.itemBox(player, ITEM.SHAMANS_TOME, TEXT.DESK);
  }
  function searchSkeleton({ player }) {
    common.mesbox(player, TEXT.SKELETON, () => common.message(player, TEXT.SKELETON_NOTHING));
  }

  function readScrawled(player) {
    common.message(player, TEXT.DECODE);
    common.chain(player, TEXT.SCRAWLED.map((text) => ({ item: ITEM.SCRAWLED_NOTE, text })), () => common.message(player, TEXT.SCRAWLED_END));
  }
  function readScribbled(player) {
    for (const line of TEXT.DECODE_SPLIT) common.message(player, line);
    common.chain(player, TEXT.SCRIBBLED.map((text) => ({ item: ITEM.SCRIBBLED_NOTE, text })), () => common.message(player, TEXT.SCRIBBLED_END));
  }
  function readScrumpled(player) {
    common.message(player, TEXT.DECODE);
    common.itemBox(player, ITEM.SCRUMPLED_NOTE, TEXT.SCRUMPLED);
  }
  function readTome(player) {
    common.chain(player, [{ item: ITEM.SHAMANS_TOME, text: TEXT.TOME }, { text: TEXT.TOME_TEXT }]);
  }

  // ---- the fire wall -------------------------------------------------------------------------------

  /** Where a wall stands, which side of it the player is on, and the tiles either side. */
  function flames(player, object) {
    const at = object.getLocation();
    const wall = [at.getX(), at.getY()];
    const straight = object.getType() === 0;
    const inward = WALL_INWARD[straight ? 0 : 9][object.getFace()] ?? [0, 0];
    const [px, py] = tile(player);
    const inside = (px - wall[0]) * inward[0] + (py - wall[1]) * inward[1] > 0;
    return {
      wall, straight, inside,
      within: [wall[0] + inward[0], wall[1] + inward[1]],
      beyond: [wall[0] - inward[0], wall[1] - inward[1]],
    };
  }

  /** Inside the octagram: its square and the four points. */
  function insideOctagram(player) {
    const at = player.getLocation();
    if (at.getZ() !== PLANE) return false;
    const dx = Math.abs(at.getX() - OCTAGRAM_CENTRE[0]);
    const dy = Math.abs(at.getY() - OCTAGRAM_CENTRE[1]);
    return (dx <= 3.5 && dy <= 3.5) || (dx <= 4.5 && dy <= 0.5) || (dy <= 4.5 && dx <= 0.5);
  }

  /** Once Nezikchened is beaten here the flames let the player through (t3724, t6292, t6478). */
  function walkThroughFlames(player, object) {
    const { inside, within, beyond } = flames(player, object);
    common.run(player, [
      { msg: TEXT.PROTECTED[0] },
      { msg: TEXT.PROTECTED[1] },
      { walk: [inside ? beyond : within], arrive: true, tilesPerTick: 2 },
      { wait: 2 },
    ]);
  }

  function touchFlames({ player, object }) {
    if (common.isBusy(player)) return;
    if (common.stage(player) >= STAGE.DEMON_FIRE) return walkThroughFlames(player, object);
    const burnt = Math.random() < BURN_CHANCE;
    common.run(player, [
      { msg: TEXT.TOUCH },
      { wait: 2 },
      { msg: TEXT.TOUCH_HEAT },
      { msg: burnt ? TEXT.TOUCH_BURN : TEXT.TOUCH_SAFE },
      burnt && { hit: BURN_DAMAGE },
      { wait: 2 },
      { say: burnt ? TEXT.TOUCH_BURN_SAY : TEXT.TOUCH_SAFE_SAY },
    ]);
  }

  function investigateFlames({ player, object }) {
    if (common.isBusy(player)) return;
    if (common.stage(player) >= STAGE.DEMON_FIRE) return walkThroughFlames(player, object);
    common.units.talk?.investigateFireWall?.(player, object, { inside: flames(player, object).inside });
  }

  /**
   * Wiki: "Leap out of the flaming octagram." from the conversation's menu inside the flames.
   * Ours: the two-tick gaps and the landing; the Wiki has the four lines only.
   */
  function leapOut(player) {
    if (common.isBusy(player)) return false;
    common.run(player, [
      { msg: TEXT.LEAP[0] },
      { wait: 2 },
      { msg: TEXT.LEAP[1] },
      { wait: 2 },
      { msg: TEXT.LEAP[2] },
      { tele: [...LEAP_LANDING, PLANE] },
      { wait: 2 },
      { msg: TEXT.LEAP[3] },
    ]);
    return true;
  }

  /**
   * The blessed bowl's pure water on a wall (t3351-3354, t3614-3617): two ticks on the wall's tile, then
   * the splash, the puff, the wall gone for a tick on this client and the step across. The bowl keeps
   * its water (no inventory change either time).
   */
  function splashFlames(player, object) {
    if (common.isBusy(player)) return;
    const { wall, straight, inside, within, beyond } = flames(player, object);
    // Ours: only the way in over a straight wall is recorded. The way out ends on the wall's tile, and a
    // diagonal wall, whose own tile cannot be stood on, is crossed to the tile past it.
    const to = straight ? (inside ? wall : within) : (inside ? beyond : within);
    const [px, py] = tile(player);
    const onWall = px === wall[0] && py === wall[1];
    common.run(player, [
      straight && !inside && !onWall && { walk: [wall], arrive: true },
      { wait: 2 },
      { msg: TEXT.SPLASH },
      { anim: SEQ.REACH },
      { run: () => {
        common.tileGfx(player, GFX.SMOKEPUFF, [...wall, PLANE], GFX.SMOKEPUFF_HEIGHT);
        ownLocs.show(player, LOC.INVISWALL, [...wall, PLANE], { type: object.getType(), face: object.getFace(), ticks: 1 });
      } },
      { areaSound: SFX.SMOKEPUFF, at: [...wall, PLANE], radius: 5 },
      { walk: [to], arrive: true, tilesPerTick: straight ? 1 : 2 },
    ]);
  }

  // ---- the marked wall -----------------------------------------------------------------------------

  const runes = (player) => common.attr(player, ATTR.RUNES);
  const leadsIn = (object) => object.getLocation().getX() === MARKED_WALL_OUTSIDE[0] && object.getLocation().getY() === MARKED_WALL_OUTSIDE[1];

  function throughDoorway(player, inward) {
    common.mesbox(player, TEXT.DOORWAY, () => {
      if (inward) {
        common.message(player, TEXT.DOOR_IN);
        common.moveTo(player, GEM_ROOM_ENTRY);
        return;
      }
      common.message(player, TEXT.DOOR_OUT[0]);
      common.moveTo(player, WALLED_CAVERN);
      common.later(player, 2, () => common.message(player, TEXT.DOOR_OUT[1]));
    });
  }

  function offerDoorway(player, inward) {
    common.mesbox(player, TEXT.LAST_RUNE, () => common.menu(player, TEXT.DOOR_MENU_TITLE, [
      [TEXT.DOOR_MENU[0], () => throughDoorway(player, inward)],
      [TEXT.DOOR_MENU[1], () => common.message(player, TEXT.DOOR_STAY)],
    ]));
  }

  function useMarkedWall({ player, object }) {
    if (common.isBusy(player)) return;
    if (runes(player) >= RUNE_ORDER.length) return throughDoorway(player, leadsIn(object));
    common.run(player, [{ msg: TEXT.WALL_USE[0] }, { wait: 1 }, { msg: TEXT.WALL_USE[1] }], { busyVarbit: false });
  }

  function searchMarkedWall({ player, object }) {
    if (common.isBusy(player)) return;
    common.message(player, TEXT.WALL_SEARCH);
    const riddle = () => common.mesbox(player, TEXT.RIDDLE);
    if (runes(player) >= RUNE_ORDER.length) {
      return common.mesbox(player, TEXT.SMELL, () => common.menu(player, TEXT.DOOR_MENU_TITLE, [
        [TEXT.SMELL_MENU[0], riddle],
        [TEXT.SMELL_MENU[1], () => offerDoorway(player, leadsIn(object))],
      ]));
    }
    common.mesbox(player, TEXT.WALL_FOUND, () => common.menu(player, TEXT.WALL_MENU_TITLE, [
      [TEXT.WALL_MENU[0], riddle],
      [TEXT.WALL_MENU[1], () => common.mesbox(player, TEXT.WALL_NO)],
    ]));
  }

  function runeOnWall(player, object, itemId) {
    if (common.isBusy(player)) return;
    const placed = runes(player);
    if (placed >= RUNE_ORDER.length) return false;
    if (itemId !== RUNE_ORDER[placed]) {
      // Wiki: the rune is dropped at the player's feet.
      common.message(player, TEXT.WRONG_RUNE);
      common.message(player, `You drop the ${RUNE_NAMES[itemId]} Rune to the floor.`);
      common.take(player, itemId, 1);
      ItemOnGroundManager.registerLocation(player, new Item(itemId, 1), player.getLocation().clone());
      return true;
    }
    common.run(player, [
      { anim: SEQ.REACH },
      { run: () => { common.take(player, itemId, 1); common.setAttr(player, ATTR.RUNES, placed + 1); } },
      { wait: 1 },
      { run: () => common.mesbox(player, RUNE_BOXES[placed], () => {
        if (placed + 1 >= RUNE_ORDER.length) offerDoorway(player, leadsIn(object));
      }) },
    ], { busyVarbit: false });
    return true;
  }

  // ---- the gem room --------------------------------------------------------------------------------

  const rockAt = (object) => {
    const at = object.getLocation();
    return ROCKS.find((rock) => rock.tile[0] === at.getX() && rock.tile[1] === at.getY()) ?? null;
  };

  /** The gem over its rock for a moment, for this player alone. */
  function showGem(player, rock, ticks) {
    const view = gemView(player);
    // One gem a rock: the one shown before goes.
    const before = view.lying.get(rock.bit);
    if (before) ItemOnGroundManager.deregister(before);
    const lying = common.privateItem(player, rock.item, [...rock.tile, PLANE], ticks);
    view.lying.set(rock.bit, lying);
    return lying;
  }

  function lookRock({ player }) {
    common.mesbox(player, TEXT.ROCK_LOOK);
  }

  function searchRock({ player, object }) {
    const rock = rockAt(object);
    common.message(player, TEXT.ROCK_SEARCH);
    if (bookDue(player)) return bookAppears(player);
    common.mesbox(player, TEXT.ROCK_INSCRIPTION, () => {
      if (!rock || !common.hasFlag(player, ATTR.GEMS, rock.bit) || gemView(player).show) return;
      common.message(player, `A barely visible ${rock.name} becomes visible again, spinning above the rock.`);
      showGem(player, rock, GEM_TICKS);
      common.message(player, TEXT.GEM_FADE);
    });
  }

  function gemOnRock(player, object, itemId) {
    const rock = rockAt(object);
    if (!rock || common.isBusy(player) || gemView(player).show) return;
    common.message(player, TEXT.GEM_CLOSER);
    if (bookDue(player)) return bookAppears(player);
    if (common.has(player, ITEM.BINDING_BOOK)) {
      for (const line of TEXT.GEM_BOOK) common.message(player, line);
      return;
    }
    // Ours: a gem on a rock that already holds this player's gem does what a wrong gem does.
    if (itemId !== rock.item || common.hasFlag(player, ATTR.GEMS, rock.bit)) return common.message(player, TEXT.GEM_NOTHING);
    common.take(player, itemId, 1);
    common.setFlag(player, ATTR.GEMS, rock.bit);
    common.message(player, `The ${rock.name} glows and starts spinning as it hovers above the rock.`);
    showGem(player, rock, GEM_TICKS);
    common.message(player, TEXT.GEM_FADE);
    if ((common.attr(player, ATTR.GEMS) & ALL_GEMS) !== ALL_GEMS) return common.anim(player, SEQ.REACH);
    lift(player);
  }

  /** The seventh gem (t2438-2451): lifted to the middle of the room, then the light show. */
  function lift(player) {
    const view = gemView(player);
    view.show = true;
    common.message(player, TEXT.FORCE);
    common.anim(player, -1);
    const from = tile(player);
    common.run(player, [
      { wait: 2 },
      { move: GEM_CENTRE, from, speed: [31, 213], dir: 1024, anim: SEQ.BLOWN, delay: 30, ticks: 0 },
      { tele: [...GEM_CENTRE, PLANE], preserveForceMovement: true },
      { wait: 7 },
      { anim: -1 },
      { wait: 4 },
      { run: () => lightShow(player) },
    ], { onFinish: (completed) => { if (!completed) view.show = false; } });
  }

  /** t2451-2481: the gems back on their rocks, fifteen volleys of stars to the middle, then the book. */
  function lightShow(player) {
    const view = gemView(player);
    const sender = player.getPacketSender();
    const target = new Location(BOOK_TILE[0], BOOK_TILE[1], PLANE);
    common.message(player, TEXT.GEMS_APPEAR);
    for (const rock of ROCKS) showGem(player, rock, SHOW_GEM_TICKS);
    common.message(player, TEXT.LIGHT);
    for (let volley = 0; volley < 15; volley++) {
      common.later(player, 2 + volley * 2, () => {
        for (const rock of ROCKS) {
          const distance = Math.max(Math.abs(rock.tile[0] - BOOK_TILE[0]), Math.abs(rock.tile[1] - BOOK_TILE[1]));
          sender.sendProjectile(new Location(rock.tile[0], rock.tile[1], PLANE), target, 0, 46 + 10 * distance, GFX.SHOOTING_STAR, 48, 0, null, 0, 45, 45);
        }
      });
    }
    // [ticks after the gems appear, client delay, height] of each bookofbinding_effect.
    for (const [ticks, delay, height] of [[12, 10, 112], [22, 5, 117], [26, 3, 126], [30, 1, 125]]) {
      common.later(player, ticks, () => common.tileGfx(player, GFX.BOOK_EFFECT, BOOK_TILE, height, delay));
    }
    common.later(player, 30, () => bookAppears(player));
  }

  /** The seven gems are spent as the book appears; the rocks are bare from then on (t2527: only the inscription). */
  function bookAppears(player) {
    const view = gemView(player);
    view.show = false;
    for (const lying of view.lying.values()) ItemOnGroundManager.deregister(lying);
    view.lying.clear();
    common.setAttr(player, ATTR.GEMS, 0);
    common.message(player, TEXT.BOOK_APPEARS);
    common.privateItem(player, ITEM.BINDING_BOOK, BOOK_TILE, BOOK_TICKS);
  }

  /**
   * All seven gems are in and the show is not running: it was cut short (death, a teleport, a logout). Ours:
   * the book then comes at the next login in the room, or as any rock is used.
   */
  function bookDue(player) {
    if (gemView(player).show || (common.attr(player, ATTR.GEMS) & ALL_GEMS) !== ALL_GEMS) return false;
    // The older plugin kept the seven flags after giving the book: those saves are owed nothing.
    if (!common.ownsAnywhere(player, ITEM.BINDING_BOOK) && common.stage(player) <= STAGE.BOOK_USED) return true;
    common.setAttr(player, ATTR.GEMS, 0);
    return false;
  }

  function login({ player }) {
    const here = player.getLocation();
    const [x, y, z] = [here.getX(), here.getY(), here.getZ()];
    if (z !== PLANE || Math.max(Math.abs(x - BOOK_TILE[0]), Math.abs(y - BOOK_TILE[1])) > GEM_ROOM_REACH) return;
    if (bookDue(player)) common.later(player, 2, () => { if (bookDue(player)) bookAppears(player); });
  }

  /** Wiki (Carved rock): Telekinetic Grab on a gem over its rock; nothing is spent. */
  function gemGrabbed(request) {
    const { player, groundItem } = request;
    if (request.allow === false || ![...(gemViews.get(player)?.lying.values() ?? [])].includes(groundItem)) return;
    request.allow = false;
    common.message(player, TEXT.GEM_GRAB);
  }

  /** Wiki: a gem lying on its rock can be taken back; during the light show it cannot. */
  function gemTaken(event) {
    const { player, groundItem, groundItemId } = event;
    if (!player || !GEM_ITEMS.has(groundItemId)) return;
    const view = gemViews.get(player);
    if (!view) return;
    for (const [bit, lying] of view.lying) {
      if (lying !== groundItem) continue;
      if (view.show) {
        event.handled = true;
        common.message(player, TEXT.GEM_UNTOUCHABLE);
        return;
      }
      // The engine refuses a pick-up without room; the gem then stays the rock's.
      if (common.freeSlots(player) < 1) return;
      view.lying.delete(bit);
      common.setAttr(player, ATTR.GEMS, common.attr(player, ATTR.GEMS) & ~bit);
      return;
    }
  }

  // ---- the Book of Binding -------------------------------------------------------------------------

  function readBook(player) {
    openBook(player, "Book of Binding", bookPagesFromSpreads(BINDING_BOOK));
  }

  /**
   * Wiki: Binding book, Enchanted vial. Each empty vial costs 5 Magic and 5 Prayer levels, both must be
   * at 10 or more, and at most ten are made at once. Ours: every vial that can be made is made (live
   * asks how many).
   */
  function enchantVials(player) {
    let made = 0;
    while (made < BOWL_VIALS && common.has(player, ITEM.VIAL) && level(player, "MAGIC") >= 10 && level(player, "PRAYER") >= 10) {
      common.replaceInSlot(player, ITEM.VIAL, ITEM.ENCHANTED_VIAL, 1);
      drain(player, "MAGIC", 5);
      drain(player, "PRAYER", 5);
      made++;
    }
    return made;
  }

  /** Wiki: Enchanted vial. The blessed bowl's pure water fills ten enchanted vials. */
  function fillVial(player) {
    if (!common.replaceInSlot(player, ITEM.ENCHANTED_VIAL, ITEM.HOLY_WATER, 1)) return;
    const used = common.attr(player, ATTR.BOWL_USES) + 1;
    if (used < BOWL_VIALS) return common.setAttr(player, ATTR.BOWL_USES, used);
    common.setAttr(player, ATTR.BOWL_USES, 0);
    common.replaceInSlot(player, ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL, 1);
  }

  // ---- the golden bowl -----------------------------------------------------------------------------

  /**
   * Wiki: Sketch, "must have the sketch on them" during the quest; Gold bowl, "not required, but without it,
   * there is a failure chance". Ours: needed until the sacred water is drawn, for as long as Gujuo hands out
   * another; from then on the bowl is known, so one lost later can be forged again.
   */
  const knowsBowl = (player) => common.stage(player) >= STAGE.SACRED_WATER
    || (common.stage(player) >= STAGE.VESSEL && common.has(player, ITEM.SKETCH));

  function forgeBowl(player) {
    if (common.isBusy(player)) return;
    // Wiki: 50 Smithing and a hammer.
    if (!meets(player, "SMITHING", "Smithing", 50)) return;
    if (!common.has(player, ITEM.HAMMER)) return common.message(player, TEXT.NEED_HAMMER);
    if (!common.has(player, ITEM.GOLD_BAR, 2)) return common.mesbox(player, TEXT.BOWL_TWO_BARS);
    const failed = !common.has(player, ITEM.SKETCH) && Math.random() < BOWL_FAIL_CHANCE;
    common.run(player, [
      { anim: SEQ.FORGE },
      { sound: SFX.FORGE },
      { wait: 4 },
      { run: () => {
        if (!common.has(player, ITEM.GOLD_BAR, 2)) return;
        if (failed) {
          common.message(player, TEXT.BOWL_MISTAKE);
          common.take(player, ITEM.GOLD_BAR, 1);
          if (Math.random() < BOWL_SECOND_BAR_CHANCE) {
            common.message(player, TEXT.BOWL_SPILL);
            common.take(player, ITEM.GOLD_BAR, 1);
          }
          return;
        }
        common.message(player, TEXT.BOWL_FORGED);
        common.take(player, ITEM.GOLD_BAR, 2);
        common.give(player, ITEM.GOLD_BOWL);
        xp(player, "SMITHING", 30);
      } },
    ]);
  }

  function offerBowl(player, declined = () => {}) {
    common.menu(player, TEXT.BOWL_MENU_TITLE, [[TEXT.BOWL_MENU[0], forgeBowl], [TEXT.BOWL_MENU[1], declined]]);
  }

  /**
   * Smith on an anvil with gold bars: live asks before anything else, and "No." with nothing else to make closes the box
   * and says nothing (t2596-2606). Ours: with something else to make, "No." offers the click to it (Lunar Diplomacy's helm),
   * then goes on to the usual Smith click ("smithing:anvil-smith" in Anvil.Smithing.js), so the gold bars don't close the
   * anvil to other work.
   */
  function smithAtAnvil(request) {
    const { player } = request;
    if (request.handled || request.bowlDeclined || !player || !common.has(player, ITEM.GOLD_BAR) || !knowsBowl(player)) return;
    request.handled = true;
    offerBowl(player, () => {
      const proceed = () => request.proceed?.({ quiet: true });
      const again = { ...request, handled: false, bowlDeclined: true, proceed };
      api.emitCustomEvent("smithing:anvil-smith", again);
      if (!again.handled) proceed();
    });
  }

  /** Wiki: Gold bowl ("using two gold bars on an anvil"). Ours: the bar on an anvil asks what Smith asks. */
  function barOnAnvil(event) {
    const { player, object } = event;
    const definition = event.definition ?? object.getDefinition?.();
    if (definition?.getName?.() !== "Anvil" || !knowsBowl(player)) return false;
    // Anvils kept for their own work (Wiki: Anvil) do not make it.
    const special = ["chasm_anvil", "ds2_ac_forge_anvil"].map((name) => api.core.CacheDefinitions.getLocId(name));
    if (special.includes(event.objectId) || special.includes(definition.id)) return false;
    const access = { player, object, denied: false };
    api.emitCustomEvent("smithing:anvil-access", access);
    if (!access.denied) offerBowl(player);
    return true;
  }

  // ---- the winch -----------------------------------------------------------------------------------

  const showRope = (player) => ownLocs.show(player, LOC.WINCH_ROPE, WINCH_TILE, { type: 10, face: WINCH_FACE, ticks: ROPE_TICKS });

  function searchWinch({ player }) {
    if (!common.attr(player, ATTR.ROPE)) {
      for (const line of TEXT.WINCH_NO_ROPE) common.message(player, line);
      return;
    }
    common.message(player, TEXT.ROPE_FOUND);
    showRope(player);
  }

  function ropeOnWinch(player) {
    if (common.attr(player, ATTR.ROPE)) return false;
    common.message(player, TEXT.ROPE_THROWN);
    common.take(player, ITEM.ROPE, 1);
    common.setAttr(player, ATTR.ROPE, 1);
    showRope(player);
    return true;
  }

  function land(player) {
    common.advance(player, STAGE.LOWER_CAVES);
    common.moveTo(player, LOWER_LANDING);
    common.units.lower?.arrive?.(player);
  }

  function descend(player) {
    if (common.isBusy(player)) return;
    const prepare = { msg: TEXT.PREPARE };
    // Wiki: the potion is not needed again once the player has been down.
    if (!common.attr(player, ATTR.BRAVERY) && common.stage(player) < STAGE.LOWER_CAVES) {
      return common.run(player, [
        prepare,
        { wait: 3 },
        { msg: TEXT.FEAR[0] },
        { say: TEXT.GULP },
        { wait: 3 },
        { msg: TEXT.FEAR[1] },
        { run: () => common.chain(player, [
          { player: TEXT.FEAR_SAYS[0], expression: 596 },
          { player: TEXT.FEAR_SAYS[1], expression: 597 },
        ]) },
      ]);
    }
    if (Math.random() < FALL_CHANCE) {
      return common.run(player, [
        prepare,
        { wait: 3 },
        { msg: TEXT.FALL[0] },
        { say: TEXT.GULP },
        { wait: 2 },
        { msg: TEXT.FALL[1] },
        { wait: 2 },
        { msg: TEXT.FALL[2] },
        { wait: 2 },
        { say: TEXT.FALL_SAY },
        { wait: 2 },
        { msg: TEXT.LEDGE[0] },
        { wait: 2 },
        { msg: TEXT.LEDGE[1] },
        { run: () => land(player) },
        { hit: FALL_DAMAGE },
      ]);
    }
    common.run(player, [
      prepare,
      { wait: 3 },
      { msg: TEXT.CLEAN[0] },
      { say: TEXT.GULP },
      { wait: 2 },
      { msg: TEXT.CLEAN[1] },
      { wait: 2 },
      { msg: TEXT.LEDGE[0] },
      { wait: 2 },
      { msg: TEXT.LEDGE[1] },
      { run: () => land(player) },
    ]);
  }

  function climbDown({ player }) {
    if (common.isBusy(player)) return;
    common.mesbox(player, TEXT.DARK, () => common.menu(player, TEXT.DOOR_MENU_TITLE, [
      [TEXT.DARK_MENU[0], descend],
      [TEXT.DARK_MENU[1], () => common.mesbox(player, TEXT.DARK_NO)],
    ]));
  }

  // ---- hooks ---------------------------------------------------------------------------------------

  const CLICKS = new Map([
    [`${LOC.CAVE_EXIT_L}:walk through`, leaveCave], [`${LOC.CAVE_EXIT_R}:walk through`, leaveCave],
    [`${LOC.TABLE}:search`, searchTable], [`${LOC.BED}:search`, searchBed],
    [`${LOC.CRATE}:search`, searchCrate], [`${LOC.DESK}:search`, searchDesk],
    [`${LOC.BURIED_SKELETON}:search`, searchSkeleton],
    [`${LOC.FIRE_WALL_STRAIGHT}:touch`, touchFlames], [`${LOC.FIRE_WALL_DIAGONAL}:touch`, touchFlames],
    [`${LOC.FIRE_WALL_STRAIGHT}:investigate`, investigateFlames], [`${LOC.FIRE_WALL_DIAGONAL}:investigate`, investigateFlames],
    [`${LOC.MARKED_WALL}:use`, useMarkedWall], [`${LOC.MARKED_WALL}:search`, searchMarkedWall],
    [`${LOC.CARVED_ROCK}:look`, lookRock], [`${LOC.CARVED_ROCK}:search`, searchRock],
    [`${LOC.WINCH}:search`, searchWinch], [`${LOC.WINCH_ROPE}:search`, searchWinch],
    [`${LOC.WINCH_ROPE}:climb-down`, climbDown],
  ]);

  function objectClick(event) {
    if (event.handled) return;
    const action = CLICKS.get(`${event.objectId}:${String(event.option ?? "").toLowerCase()}`);
    if (!action) return;
    event.handled = true;
    action(event);
  }

  function itemOnObject(event) {
    if (event.handled || !event.object) return;
    const { player, itemId, objectId, object } = event;
    let taken = false;
    if (objectId === LOC.FIRE_WALL_STRAIGHT || objectId === LOC.FIRE_WALL_DIAGONAL) {
      if (itemId === ITEM.BLESSED_BOWL_PURE) { splashFlames(player, object); taken = true; }
      else if (itemId === BUCKET_OF_WATER) { for (const line of TEXT.BUCKET) common.message(player, line); taken = true; }
    } else if (objectId === LOC.MARKED_WALL && RUNE_NAMES[itemId]) {
      taken = runeOnWall(player, object, itemId) !== false;
    } else if (objectId === LOC.CARVED_ROCK && GEM_ITEMS.has(itemId)) {
      gemOnRock(player, object, itemId);
      taken = true;
    } else if (objectId === LOC.WINCH && itemId === ITEM.ROPE) {
      taken = ropeOnWinch(player);
    } else if (itemId === ITEM.GOLD_BAR) {
      taken = barOnAnvil(event);
    }
    if (taken) event.handled = true;
  }

  /**
   * Wiki (Golden bowl): a full bowl has Empty. Ours: the line and sound, those live sends for a Bowl of water
   * (EmptyContainers.plugin.js); the golden bowl's own are not recorded.
   */
  function emptyBowl(full, empty) {
    return (player) => {
      if (!common.replaceInSlot(player, full, empty, 1)) return;
      if (full === ITEM.BLESSED_BOWL_PURE) common.setAttr(player, ATTR.BOWL_USES, 0);
      common.sound(player, SFX.EMPTY);
      common.message(player, TEXT.BOWL_EMPTIED);
    };
  }

  const ITEM_OPTIONS = new Map([
    [`${ITEM.BOWL_WATER}:empty`, emptyBowl(ITEM.BOWL_WATER, ITEM.GOLD_BOWL)],
    [`${ITEM.BOWL_PURE}:empty`, emptyBowl(ITEM.BOWL_PURE, ITEM.GOLD_BOWL)],
    [`${ITEM.BLESSED_BOWL_WATER}:empty`, emptyBowl(ITEM.BLESSED_BOWL_WATER, ITEM.BLESSED_BOWL)],
    [`${ITEM.BLESSED_BOWL_PURE}:empty`, emptyBowl(ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL)],
    [`${ITEM.SCRAWLED_NOTE}:read`, readScrawled],
    [`${ITEM.SCRIBBLED_NOTE}:read`, readScribbled],
    [`${ITEM.SCRUMPLED_NOTE}:read`, readScrumpled],
    [`${ITEM.SHAMANS_TOME}:read`, readTome],
    [`${ITEM.BINDING_BOOK}:read`, readBook],
    [`${ITEM.BINDING_BOOK}:enchant-vials`, enchantVials],
  ]);

  function itemOption(event) {
    const action = ITEM_OPTIONS.get(`${event.itemId}:${String(event.option ?? "").toLowerCase()}`);
    if (!action || event.handled) return;
    event.handled = true;
    action(event.player);
  }

  function itemOnItem(event) {
    if (event.handled) return;
    const pair = [event.usedItemId, event.usedWithItemId];
    // Wiki (Enchanted vial): made by "using the binding book on an empty glass vial", as Enchant-Vials.
    if (pair.includes(ITEM.BINDING_BOOK) && pair.includes(ITEM.VIAL)) {
      event.handled = true;
      enchantVials(event.player);
      return;
    }
    if (!pair.includes(ITEM.BLESSED_BOWL_PURE) || !pair.includes(ITEM.ENCHANTED_VIAL)) return;
    event.handled = true;
    fillVial(event.player);
  }

  function logout({ player }) {
    ownLocs.clearAll(player, { quiet: true });
    for (const lying of gemViews.get(player)?.lying.values() ?? []) ItemOnGroundManager.deregister(lying);
    gemViews.delete(player);
  }

  common.units.caves = { ...common.units.caves, insideOctagram, leapOut, showRope, offerDoorway };

  api.persistAttribute(ATTR.RUNES, 0);
  api.persistAttribute(ATTR.GEMS, 0);
  api.persistAttribute(ATTR.ROPE, 0);
  api.persistAttribute(ATTR.BOWL_USES, 0);
  api.onBeforeObjectInteraction(objectClick);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onItemOnItem(itemOnItem);
  api.onItemAction(itemOption);
  api.onGroundItemPickup(gemTaken);
  api.onCustomEvent("magic:can-telekinetic-grab", gemGrabbed);
  api.onPlayerLogin(login);
  api.onCustomEvent("smithing:anvil-smith", smithAtAnvil);
  // Between a Rock...'s golden helmet asks first; its "No." comes here.
  api.onCustomEvent("smithing:gold-bar-on-anvil", (event) => { if (!event.handled && barOnAnvil(event)) event.handled = true; });
  api.onPlayerLogout(logout);

  Trials.register(api, common, kit);
}

module.exports = {
  register, createKit, TEXT, RUNE_BOXES, SEQ, SFX, GFX, BINDING_BOOK, JUNGLE_LANDING, GEM_ROOM_ENTRY, WALLED_CAVERN, GEM_CENTRE, BOOK_TILE,
  WINCH_TILE, ROPE_TICKS, LOWER_LANDING, FALL_DAMAGE, LEAP_LANDING,
};
