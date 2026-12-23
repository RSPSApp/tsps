/**
 * Legends' Quest, the Viyeldi caves (the lower caves, stages 16-25): everything there that is not a
 * Talk-to conversation or Nezikchened's fight.
 *
 * Every timing, message, animation, sound and loc change below is the user's capture "Legends' Quest"
 * (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - The blue hat 740 (t4811-4830, t6695-6707): a world ground item that is never picked up. Take: Viyeldi
 *   appears on the hat's tile the tick after, the player steps north and faces him, the box three ticks
 *   on; his speech is the Talk unit's, and `viyeldiLeaves` removes him with the recorded message.
 * - Rocky ledges 2959-2961 and rocks 2962-2964 (t4839-4892, t5616-5620, t6709-6787): going down a box
 *   and a menu, forced walks two ticks apart, the slip (t6717-6727) and the fall (t4889-4892); going up
 *   no question. Ours: the fail chance and what the unrecorded falls look like.
 * - The three heroes 3964-3966 (t4917-5031, t5059-5173, t5194-5316): Talk-to's overhead and challenge,
 *   the opening lines on a direct attack's first swing, and the death: no death animation, the crystal
 *   piece into the inventory with the hero's line and the item box.
 * - The furnace 2966 (t5337-5373), the heart crystal's Look-at (t5388), the mossy rock 2965 (t5385-5394),
 *   the recess 2969/2970 (t5411-5430, t6818-6832) and the shimmering field 2971 (t5420-5422, t5580).
 * - The Boulders 3967 (t5441-5446, t6843-6868, t7126-7193): the first push's box, Echned Zekin three
 *   tiles off, "The shapeless form slowly floats towards you." and stage 19; once the demon is beaten
 *   the push from the east, the pool 2941 for 29 ticks and the bowl filled in it (stage 25).
 * - The dark dagger's Investigate (t5665) and Holy force cast with Echned Zekin out (t6872's effects).
 * - The climbing rope 2958 back up: neither source has it. Ours: straight up to the winch.
 */
const HAT_TILE = [2379, 4712, 0];
const HAT_ASIDE = [2379, 4713, 0];
const WINCH_TOP = [2761, 9328, 0]; // the tile the capture left the winch from (t4803)
const CAVES = Object.freeze({ minX: 2350, maxX: 2440, minY: 4660, maxY: 4745 });

const SEQ = Object.freeze({
  PUSH: 810, // human_push
  PICKUP_TABLE: 832, // human_pickuptable
  FURNACE: 899, // human_furnace
  HANG: 795, // human_stumble_and_hang
  HANG_CLIMB: 797, // human_stumble_and_hang_climbup
  FALL: 770, // human_wobbleandfall_l
});
const SFX = Object.freeze({ STUMBLE: 2493, FOUND_GEM: 2655, SNAP: 2414, GRATE: 69 });
const GFX = Object.freeze({ SPLASH: 68 }); // watersplash

const AGILITY_REQUIRED = 50; // Wiki (Legends' Quest): the quest's Agility requirement
const CRAFTING_REQUIRED = 50; // Wiki (Heart crystal): 50 Crafting, boostable, to fuse the pieces
const SLIP_DAMAGE = 9; // capture t6727
const SLIP_DRAIN = 6; // capture t6727: Agility 74 to 68
const POOL_TICKS = 29; // capture t7133-7162
const RECESS_TICKS = 14; // capture t5416-5430, t6818-6832
const ECHNED_DISTANCE = 3; // capture t5445, t6844, t6867

/**
 * `top` is the side nearer the winch, `bottom` the side nearer the heroes. `on` and `off` are where the
 * capture's forced walks went (2964 going down steps east of the rock and off it two tiles in one tick).
 * `hang` and `fall` are the recorded exactmove tiles; where none was recorded the failure plays over
 * the obstacle's own tiles.
 */
const OBSTACLES = Object.freeze([
  { id: 2959, kind: "ledge", at: [2377, 4717], top: [2378, 4717], bottom: [2376, 4717], offWait: 0, endWait: 0,
    start: "You carefully step forward onto the pathway.", hang: [[2377, 4718], [2376, 4718]],
    box: "This walkway looks dangerous. Are you sure you want to take this path?" },
  { id: 2960, kind: "ledge", at: [2377, 4728], top: [2377, 4727], bottom: [2378, 4728], offWait: 2, endWait: 2,
    start: "You start to climb the precarious rocks.",
    box: "This walkway looks dangerous, are you sure you want to take this path?" },
  { id: 2961, kind: "ledge", at: [2382, 4729], top: [2382, 4730], bottom: [2382, 4728], offWait: 2, endWait: 2,
    start: "You carefully step forward onto the pathway.",
    box: "This walkway looks dangerous, are you sure you want to take this path?" },
  { id: 2962, kind: "rock", at: [2387, 4728], top: [2387, 4727], bottom: [2388, 4728], fall: [2385, 4730] },
  { id: 2963, kind: "rock", at: [2390, 4724], top: [2390, 4725], bottom: [2390, 4723] },
  { id: 2964, kind: "rock", at: [2390, 4718], top: [2390, 4719], bottom: [2390, 4717], on: [2391, 4719] },
]);

const TEXT = Object.freeze({
  HAT: "Your hand passes through the hat as though it wasn't there at all. Instantly, the other clothes begin to animate and walk towards you!",
  // Wiki: Transcript, "Trying to take the hat while Viyeldi is walking around"
  HAT_OUT: "Your hand passes through the hat as though it wasn't there at all.",
  // Wiki: Transcript, "Trying to take the wizard hat after killing Viyeldi"
  HAT_SLAIN: "Your hand passes straight through the hat as though it wasn't there at all. Nothing else seems to happen though.",
  VIYELDI_LEAVES: "The clothes slump to the floor again after he has finished.",
  VIYELDI_LEAVES_AGAIN: "The clothes slump to the floor again.", // Wiki: Transcript, "Picking up the blue hat"

  LEDGE_TITLE: "Walk along dangerous path?",
  LEDGE_YES: "Yes, I can think of nothing more exciting!",
  LEDGE_NO: "No, I'm having second thoughts.",
  LEDGE_STAY: "You decide to stay where you are.",
  LEDGE_OVER: "You climb confidently over the rocks and hold your balance well.",
  LEDGE_UP: ["You step confidently onto the rocky ledge.", "You climb confidently over the rocks and hold your balance well."], // Wiki
  ROCK_BOX: "There's a sharp drop on either side of the path. Are you sure you want to risk climbing over these rocks?",
  ROCK_TITLE: "Climb over rocks?",
  ROCK_YES: "Yes, I want to climb over the rocks.",
  ROCK_NO: "No thanks, I've changed my mind.",
  ROCK_STAY: "You decide not to climb the rocks.", // Wiki: Transcript, "Crossing the rocks"
  ROCK_START: "You attempt to climb over the rocks.",
  ROCK_OVER: "You climb over the rocks quite easily.",
  ROCK_UP: "You easily climb over the rocks...",
  ROCK_UP_OTHER: "You easily climb over the rocks.", // Wiki: the other line it lists for the way up
  SLIP: "You slip and fall!",
  SLIP_SAY: "Ahhhhhhhhhh!",
  NERVOUS: "You feel a little nervous from your near fall...",
  LOSE_AGILITY: ["You lose some Agility!", "You wrench your arm as you grab for a handhold."],
  FALL: "You take a nasty fall down the side of the cliff...",
  FALL_MAJOR: "...and take major damage.",
  FALL_LIGHT: "...and take light damage.", // Wiki: Transcript, "Crossing the rocky ledges"
  FALL_NONE: "...but you use your Agility to avoid any damage.", // Wiki, as above

  FURNACE_SEARCH: "You search the lava furnace and find a small compartment with oddly-shaped sections. It looks designed to fuse things together at extremely high temperatures.",
  FURNACE_EMPTY: "The compartment in the furnace looks like it should hold something. It's divided into three seperate sections.",
  FURNACE_TWO: "The compartment in the furnace looks like it should hold something. It looks like it needs two more pieces.",
  FURNACE_ONE: "The compartment in the furnace looks like it should hold something. It looks like it needs one more piece.",
  PLACE: "You place the piece of crystal into a specially shaped compartment of the furnace.",
  PLACE_CHUNK: "You place the piece of crystal into a specially-shaped compartment of the furnace.",
  FINAL: "You place the final segment of the crystal into the strangely shaped compartment. All the pieces seem to fit. You use your Crafting skill to control the furnace.",
  HEAT: "The heat in the furnace slowly rises and soon fuses the parts together. As soon as the item cools, you pick it up.",
  VOICE: "As the crystal touches your hands a voice inside of your head says... <col=ff0000>Bring life to the dragon's eye.",
  // Ours: the Wiki gives the 50 Crafting requirement and no refusal text.
  NO_CRAFTING: `You need a Crafting level of ${CRAFTING_REQUIRED} to control the furnace.`,
  LOOK: "As the crystal touches your hands, a voice inside of your head says... <col=0000ff>'Bring life to the dragon's eye.'",
  // Wiki: Transcript, "Looking at the activated heart crystal"
  LOOK_GLOWING: "This crystal seems to glow and has a mystical aura about it. It seems to be vaguely heart shaped.",
  MOSSY_ROCK: "These rocks look somehow manufactured.",
  GLOW: "You carefully place the dragon crystal on the rock. The rocks seem to vibrate and hum and the crystal starts to glow. The vibration in the area diminishes, but the crystal continues to glow.",
  // Wiki: Heart crystal
  GLOW_AGAIN: ["The magic in the stones doesn't seem to work.", "The glowing dragon heart crystal in your Inventory", "throbs and vibrates."],
  RECESS: "You see a heart-shaped depression in the wall. A message reads... <col=0000ff>All ye who stand 'ere the dragons teeth, <col=0000ff>Place your full true heart <col=0000ff>within, and proceed...",
  RECESS_PLACED: "You've placed the dragon heart crystal in the wall, and now have access to the cavern.",
  // Wiki: Transcript, "Searching the filled recess"
  RECESS_FULL: "You see a magical, glowing crystal shape in the wall. It grants access to the cavern.",
  RECESS_PLACE: "You carefully place the glowing, heart-shaped crystal into the depression. It slots in perfectly and glows even brighter. You hear a snapping sound coming from in front of the cave.",
  // Wiki: Transcript, "Placing the inactive heart crystal in the recess"
  RECESS_INACTIVE: "The crystal seems to fit into the recess perfectly, but nothing interesting happens.",
  RECESS_OPEN: "The cave is already open to you.", // Wiki: Heart crystal
  // Wiki: Transcript, "Attempting to pass through the shimmering field"
  BARRIER_REFUSED: "You walk into an invisible barrier. Some kind of magical force will not allow you to pass into the cavern. You notice something interesting on the wall to the left.",
  BARRIER: ["", "You walk carefully through the magical barrier and", "into the darkness of the cavern."],

  PUSH: "You attempt to push the boulder out of the way.",
  MIST: "A thick green mist seems to emanate from the water... It slowly congeals into the shape of a body.",
  FLOATS: "The shapeless form slowly floats towards you.",
  FADES: "The spirit slowly fades and then disappears.",
  WRONG_ANGLE: "You don't seem to be able to push it from this angle.",
  PUSHED: "You push the boulder out of the way.",
  ALREADY_PUSHED: ["This boulder has already", "been pushed as far as it can go."], // Wiki: Transcript, "Pushing a boulder"
  MOTIONLESS: "The rock is motionless and impossible to budge.", // Wiki: Transcript, "Trying to push the boulder"
  SCOOP: "You scoop some sacred water into the golden blessed bowl.",
  // Wiki: Transcript, "Looking at the sacred water"
  POOL_LOOK: "You see some sparkling, effervescent water, just like the kind you saw above ground.",
  DAGGER: "Although the dagger does not look particularly strong, it instils you with a sense of dread.",
  // The first two of the six lines; the other four are the Demon unit's as Nezikchened appears.
  HOLY_FORCE: ["The spirit lets out an unearthly, blood-curdling scream.", "A terrible fear comes over you... "],
  NOTHING: "Nothing interesting happens.",
});

/**
 * `challenge` is the overhead Talk-to gets, `opening` the two chat lines of the fight's start (the second
 * is also said overhead), `yield` and `box` the death with the piece, `spent` and `beaten` the lines
 * for a player who has the piece already.
 */
const HEROES = Object.freeze({
  3964: {
    name: "San Tojalon", piece: 741, bit: 1,
    challenge: "Are you ready to have your mettle tested?", // Wiki: Transcript, "Talking to San Tojalon"
    opening: ["San Tojalon: Prepare yourself...", "San Tojalon will test your mettle."], say: "Prepare yourself...",
    yield: "You have proved yourself an honourable foe.", yieldInChat: true,
    box: "A chunk of crystal forms mid-air and falls to the floor. You place the crystal chunk into your Inventory.",
    spent: "You have defeated me in battle, and still you search for the source?", // Wiki, as above
    beaten: "You have fought the good fight this day.", // Wiki: Transcript, "Fighting San Tojalon"
  },
  3965: {
    name: "Irvig Senay", piece: 742, bit: 2,
    challenge: "Your destiny awaits, adventurer...",
    opening: ["Irvig Senay: Greetings brave warrior, your destiny has arrived.", "Irvig Senay: Ready your weapon and defend yourself."],
    say: "Ready your weapon and defend yourself.",
    yield: "I am humbled by your honourable deeds.",
    // Wiki: Transcript, "Fighting Irvig Senay" (the capture's box was closed before it showed)
    box: "A hunk of crystal forms mid-air and falls to the floor. You place the crystal hunk into your inventory.",
    spent: "You have bested me. Go forth, and discover the source.", // Wiki: Transcript, "Talking to Irvig Senay"
    beaten: "You fought well, adventurer.", // Wiki: Transcript, "Fighting Irvig Senay"
  },
  3966: {
    name: "Ranalph Devere", piece: 743, bit: 4,
    challenge: "Your destiny awaits, adventurer...",
    opening: ["Ranalph Devere: Upon my honour, I will defend the source to the bitter end.", "Ranalph Devere: May your aim be true, challenger..."],
    say: "May your aim be true, challenger...",
    yield: "You have proved yourself worthy of this prize.",
    // As live words it: a "hunk" for the lump.
    box: "A hunk of crystal forms mid-air and falls to the floor. You place the crystal hunk into your inventory.",
    spent: "My duty is done. I hope the source brings you all that you hoped for...", // Wiki: Transcript, "Talking to Ranalph Devere"
    beaten: "Your aim was true, challenger.", // Wiki: Transcript, "Fighting Ranalph Devere"
  },
});
const PIECES = Object.freeze([741, 742, 743]);
const ALL_PIECES = 7;

function register(api, common) {
  const { Location, RegionManager, Skill } = api.core;
  const { STAGE, NPC, ITEM, LOC, ATTR, ownLocs } = common;
  const stage = (player) => common.stage(player);

  // ---- helpers ------------------------------------------------------------------------------------
  const xy = (location) => [location.getX(), location.getY()];
  const inCaves = (location) => location.getZ() === 0 && location.getX() >= CAVES.minX && location.getX() <= CAVES.maxX
    && location.getY() >= CAVES.minY && location.getY() <= CAVES.maxY;
  const distance = ([ax, ay], [bx, by]) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const { ownsAnywhere } = common;
  const alive = (npc) => npc && npc.isRegistered?.() !== false && npc.getHitpoints?.() > 0;

  function dropPool(player) {
    const tile = ownLocs.tileOf(player, LOC.SOURCE_POOL);
    if (tile) ownLocs.clear(player, tile);
  }

  // ---- arrival, the hat and Viyeldi ---------------------------------------------------------------
  /** The Caves unit calls this as the player lands below the winch: nothing of an earlier visit is left. */
  function arrive(player) {
    common.despawn(player, NPC.VIYELDI);
    common.despawn(player, NPC.ECHNED_ZEKIN);
    // Only this unit's: the player's Yommi tree in the jungle stays as it is.
    for (const id of [LOC.RECESS_FULL, LOC.SOURCE_POOL]) {
      const tile = ownLocs.tileOf(player, id);
      if (tile) ownLocs.clear(player, tile);
    }
  }

  /** The hat is never picked up by hand, so Telekinetic Grab does not get it either; no source has a line for the spell. */
  function refuseHatTelegrab(request) {
    const { groundItem } = request;
    const at = groundItem?.getPosition?.();
    if (groundItem?.getItem?.().getId() !== ITEM.BLUE_HAT || groundItem.isStaticSpawn?.() !== true || !at) return;
    if (at.getX() === HAT_TILE[0] && at.getY() === HAT_TILE[1] && at.getZ() === HAT_TILE[2]) request.allow = false;
  }

  function hatTaken(event) {
    const { player, groundItemId, location } = event;
    if (!player || groundItemId !== ITEM.BLUE_HAT) return;
    const x = Number(location?.getX?.() ?? location?.x);
    const y = Number(location?.getY?.() ?? location?.y);
    if (x !== HAT_TILE[0] || y !== HAT_TILE[1]) return;
    event.handled = true;
    if (common.isBusy(player)) return;
    if (common.attr(player, ATTR.VIYELDI)) return common.mesbox(player, TEXT.HAT_SLAIN);
    if (alive(common.findSpawn(player, NPC.VIYELDI))) return common.mesbox(player, TEXT.HAT_OUT);
    let viyeldi = null;
    common.run(player, [
      { wait: 1 },
      { run: () => { viyeldi = common.spawn(player, NPC.VIYELDI, HAT_TILE); } },
      { walk: [HAT_ASIDE] },
      { face: HAT_TILE },
      { run: () => viyeldi?.setPositionToFace?.(common.at(HAT_ASIDE)) },
      { wait: 2 },
      { run: () => common.mesbox(player, TEXT.HAT, () => common.units.talk?.viyeldi?.(player, viyeldi)) },
    ]);
  }

  /**
   * Viyeldi goes once the Talk unit's conversation is over. After his speech the clothes slump (t4830;
   * `again`: the Wiki's shorter line for a later speech); attacked or stabbed, the conversation's own
   * last line has said it already.
   */
  function viyeldiLeaves(player, { again = false, attacked = false, stabbed = false } = {}) {
    if (!attacked && !stabbed) common.message(player, again ? TEXT.VIYELDI_LEAVES_AGAIN : TEXT.VIYELDI_LEAVES);
    common.despawn(player, NPC.VIYELDI);
    common.busy(player, false);
  }

  // ---- the rope, the ledges and the rocks ---------------------------------------------------------
  function climbRope(player) {
    if (common.isBusy(player)) return;
    // Ours: neither the capture nor the Wiki has the climb; the rope puts the player by the winch.
    common.moveTo(player, WINCH_TOP);
  }

  const obstacleAt = (object) => OBSTACLES.find((o) => o.id === object.getId()
    && o.at[0] === object.getLocation().getX() && o.at[1] === object.getLocation().getY());
  /** Down is away from the winch: a player nearer the top side than the bottom side is going down. */
  const goingDown = (player, o) => {
    const at = xy(player.getLocation());
    const far = ([x, y]) => (at[0] - x) ** 2 + (at[1] - y) ** 2;
    return far(o.top) <= far(o.bottom);
  };
  const beside = (player, o) => distance(xy(player.getLocation()), o.at) <= 1 && player.getLocation().getZ() === 0;

  /**
   * Ours: neither source gives the chance. The quest asks 50 Agility, and the capture slipped twice in nine
   * crossings at 74, so: 35% at 50, falling a point for every two levels, never under 5%.
   */
  function failChance(player) {
    const agility = level(player, Skill.AGILITY);
    return Math.max(0.05, Math.min(0.6, (AGILITY_REQUIRED + 70 - agility) / 200));
  }

  function climbOver(player, object) {
    const o = obstacleAt(object);
    if (!o || common.isBusy(player)) return;
    if (!goingDown(player, o)) return crossUp(player, o);
    const ledge = o.kind === "ledge";
    common.mesbox(player, ledge ? o.box : TEXT.ROCK_BOX, () => common.menu(player, ledge ? TEXT.LEDGE_TITLE : TEXT.ROCK_TITLE, [
      [ledge ? TEXT.LEDGE_YES : TEXT.ROCK_YES, (p) => crossDown(p, o)],
      [ledge ? TEXT.LEDGE_NO : TEXT.ROCK_NO, (p) => common.message(p, ledge ? TEXT.LEDGE_STAY : TEXT.ROCK_STAY)],
    ]));
  }

  function crossUp(player, o) {
    // Wiki: going up cannot fail, and says one of two lines; 2964's is the capture's (t5616).
    const pick = (lines) => lines[Math.floor(Math.random() * lines.length)];
    const line = o.kind === "ledge" ? pick(TEXT.LEDGE_UP) : o.id === 2964 ? TEXT.ROCK_UP : pick([TEXT.ROCK_UP, TEXT.ROCK_UP_OTHER]);
    common.run(player, [
      { msg: line }, { walk: [o.at] }, { wait: 1 }, { walk: [o.top], arrive: true }, { wait: 2 },
    ]);
  }

  function crossDown(player, o) {
    if (common.isBusy(player) || !beside(player, o) || !goingDown(player, o)) return;
    const ledge = o.kind === "ledge";
    const steps = [{ msg: ledge ? o.start : TEXT.ROCK_START }, { walk: [o.on ?? o.at] }, { wait: 1 }];
    // One roll decides it all, so a fall's kind is no likelier at one Agility level than another.
    const roll = Math.random() / failChance(player);
    if (roll < 1) {
      // Ours: the Wiki lists both failures for ledges and rocks alike and no odds; an even choice.
      steps.push(...(roll < 0.5 ? slipSteps(player, o) : fallSteps(o, (roll - 0.5) * 2)));
    } else if (ledge) {
      steps.push({ msg: TEXT.LEDGE_OVER }, o.offWait ? { wait: o.offWait } : null, { walk: [o.bottom], arrive: true },
        o.endWait ? { wait: o.endWait } : null);
    } else {
      steps.push({ msg: TEXT.ROCK_OVER }, { walk: [o.bottom], tilesPerTick: 2, arrive: true }, { wait: 2 });
    }
    common.run(player, steps);
  }

  /** The slip (t6717-6727): hanging off the ledge, the climb back eight ticks on, the wrench two after. */
  function slipSteps(player, o) {
    // Ours: where no slip was recorded it plays on the obstacle and ends on its far side.
    const [hang, up] = o.hang ?? [o.at, o.bottom];
    return [
      { msg: TEXT.SLIP }, { say: TEXT.SLIP_SAY },
      { move: hang, anim: SEQ.HANG, delay: 30, speed: [37, 70], dir: "east", ticks: 0 }, { tele: hang, preserveForceMovement: true },
      { sound: SFX.STUMBLE, loops: 10 },
      { wait: 8 },
      { msg: TEXT.NERVOUS },
      { move: up, anim: SEQ.HANG_CLIMB, delay: 30, speed: [37, 70], dir: "east", ticks: 0 }, { tele: up, preserveForceMovement: true },
      { sound: SFX.STUMBLE, loops: 10 },
      { wait: 2 },
      { msg: TEXT.LOSE_AGILITY },
      // Ours: the recorded 9 damage and 6 levels every time (neither source gives a rule).
      { hit: SLIP_DAMAGE },
      { run: () => player.getSkillManager().setCurrentLevel(Skill.AGILITY, Math.max(0, level(player, Skill.AGILITY) - SLIP_DRAIN)) },
    ];
  }

  /** The fall (t4889-4892): thrown off the path, the damage three ticks on. */
  function fallSteps(o, roll) {
    // Ours: where no fall was recorded the player lands on the obstacle's far side.
    const landing = o.fall ?? o.bottom;
    // Wiki: a fall does no, light or major damage. Ours: an even choice; major is the capture's half of
    // the hitpoints left (24 of 49), light a tenth.
    const outcome = roll < 1 / 3 ? { msg: TEXT.FALL_NONE }
      : roll < 2 / 3 ? { msg: TEXT.FALL_LIGHT, hit: { percent: 10, plus: 1 } }
        : { msg: TEXT.FALL_MAJOR, hit: { percent: 50 } };
    return [
      { msg: TEXT.SLIP },
      { move: landing, anim: SEQ.FALL, delay: 30, speed: [52, 100], dir: "east", ticks: 0 }, { tele: landing, preserveForceMovement: true },
      { sound: SFX.STUMBLE, loops: 10 },
      { wait: 3 },
      { msg: [TEXT.FALL, outcome.msg] },
      outcome.hit ? { hit: outcome.hit } : null,
    ];
  }

  // ---- the three heroes ---------------------------------------------------------------------------
  /** The hero's world spawns in these caves; the ones Nezikchened summons at the totem are the Demon unit's. */
  const heroOf = (npc) => (typeof npc?.getId === "function" && inCaves(npc.getLocation()) ? HEROES[npc.getId()] : undefined);
  /**
   * Wiki (Heart crystal): a piece is not given after the recess is filled, nor to a player who owns that
   * piece or a heart crystal, "even if stored within the bank or the nearby furnace".
   */
  const owed = (player, hero) => stage(player) >= STAGE.LOWER_CAVES && stage(player) < STAGE.RECESS
    && !common.hasFlag(player, ATTR.CRYSTALS, hero.bit)
    && ![hero.piece, ITEM.HEART_CRYSTAL, ITEM.HEART_CRYSTAL_GLOWING].some((id) => ownsAnywhere(player, id));
  /** hero NPC -> the player it has opened a fight with. */
  const challenged = new WeakMap();

  function open(player, npc, hero) {
    challenged.set(npc, player);
    for (const line of hero.opening) common.message(player, line);
    npc.forceChat(hero.say);
  }

  function talkToHero(player, npc, hero) {
    if (!owed(player, hero)) return npc.forceChat(hero.spent);
    npc.forceChat(hero.challenge);
    // A fight he has already opened; one the player left is opened again.
    if (challenged.get(npc) === player && npc.getCombat().getTarget() === player) return;
    common.later(player, 1, () => {
      if (!alive(npc) || distance(xy(player.getLocation()), xy(npc.getLocation())) > 2) return;
      open(player, npc, hero);
      npc.getCombat().attack(player);
    });
  }

  /** A direct attack: the opening lines come with the player's first swing (t5199). */
  function firstSwing(event) {
    const { attacker, target } = event;
    const hero = heroOf(target);
    if (!hero || typeof attacker?.getInventory !== "function" || challenged.get(target) === attacker) return;
    open(attacker, target, hero);
  }

  /** No hero plays a death animation: he goes the tick after the last hit. */
  function heroDying(event) {
    if (heroOf(event.npc)) event.animateAtOnce = true;
  }

  function heroDied(event) {
    const hero = heroOf(event.npc);
    const player = event.killer ?? event.lastDamager;
    if (!hero) return;
    challenged.delete(event.npc);
    if (!player || typeof player.sendMessage !== "function") return;
    if (!owed(player, hero)) return common.chain(player, [{ npc: event.npc.getId(), text: hero.beaten }]);
    common.give(player, hero.piece);
    if (hero.yieldInChat) common.message(player, `${hero.name}: ${hero.yield}`);
    common.chain(player, [{ npc: event.npc.getId(), text: hero.yield }, { item: hero.piece, text: hero.box }]);
  }

  /** The pieces come from the hero's hand, never from his drop table. */
  function noPieceDrop(event) {
    if (!HEROES[event.npcId] || !Array.isArray(event.drops)) return;
    for (let index = event.drops.length - 1; index >= 0; index--) {
      const id = event.drops[index]?.itemId ?? event.drops[index]?.getId?.();
      if (PIECES.includes(id)) event.drops.splice(index, 1);
    }
  }

  // ---- the furnace --------------------------------------------------------------------------------
  const placed = (player) => PIECES.filter((_, index) => common.hasFlag(player, ATTR.CRYSTALS, 1 << index)).length;
  const compartment = (player) => [TEXT.FURNACE_EMPTY, TEXT.FURNACE_TWO, TEXT.FURNACE_ONE][Math.min(placed(player), 2)];

  /** All three pieces in and no heart crystal yet: a box closed on the way, or a save of the older plugin. */
  const ready = (player) => common.attr(player, ATTR.CRYSTALS) === ALL_PIECES && stage(player) < STAGE.RECESS
    && ![ITEM.HEART_CRYSTAL, ITEM.HEART_CRYSTAL_GLOWING].some((id) => ownsAnywhere(player, id));

  function heat(player) {
    common.anim(player, SEQ.FURNACE);
    common.mesbox(player, TEXT.FINAL, () => {
      common.anim(player, SEQ.FURNACE);
      common.mesbox(player, TEXT.HEAT, fuse);
    });
  }

  function searchFurnace(player) {
    // Ours: the search goes on where the last piece's boxes were closed.
    if (ready(player)) return heat(player);
    common.chain(player, [{ text: TEXT.FURNACE_SEARCH }, { text: compartment(player) }]);
  }

  function pieceOnFurnace(player, itemId) {
    const bit = 1 << PIECES.indexOf(itemId);
    // Ours: a second copy of a piece already in the furnace (the Wiki's drop trick) has nowhere to go.
    if (common.hasFlag(player, ATTR.CRYSTALS, bit)) return common.message(player, TEXT.NOTHING);
    const last = (common.attr(player, ATTR.CRYSTALS) | bit) === ALL_PIECES;
    if (last && level(player, Skill.CRAFTING) < CRAFTING_REQUIRED) return common.mesbox(player, TEXT.NO_CRAFTING);
    common.anim(player, SEQ.PICKUP_TABLE);
    common.itemBox(player, itemId, itemId === ITEM.CHUNK_OF_CRYSTAL ? TEXT.PLACE_CHUNK : TEXT.PLACE, () => {
      if (!common.has(player, itemId) || common.hasFlag(player, ATTR.CRYSTALS, bit)) return;
      common.take(player, itemId);
      common.setFlag(player, ATTR.CRYSTALS, bit);
      if (common.attr(player, ATTR.CRYSTALS) !== ALL_PIECES) return common.mesbox(player, compartment(player));
      heat(player);
    });
  }

  function fuse(player) {
    if (!ready(player)) return;
    common.setAttr(player, ATTR.CRYSTALS, 0);
    common.advance(player, STAGE.HEART_CRYSTAL);
    common.give(player, ITEM.HEART_CRYSTAL);
    common.sound(player, SFX.FOUND_GEM);
    common.itemBox(player, ITEM.HEART_CRYSTAL, TEXT.VOICE);
  }

  // ---- the heart crystal, the mossy rock, the recess and the shimmering field ---------------------
  function crystalOnRock(player) {
    if (common.has(player, ITEM.HEART_CRYSTAL_GLOWING)) {
      for (const line of TEXT.GLOW_AGAIN) common.message(player, line);
      return;
    }
    common.anim(player, SEQ.PICKUP_TABLE);
    common.replaceInSlot(player, ITEM.HEART_CRYSTAL, ITEM.HEART_CRYSTAL_GLOWING, 1);
    common.itemBox(player, ITEM.HEART_CRYSTAL_GLOWING, TEXT.GLOW);
  }

  /** The filled recess shows for 14 ticks at a time, to the player who filled it. */
  function showFilled(player, object) {
    const at = object.getLocation();
    ownLocs.show(player, LOC.RECESS_FULL, [at.getX(), at.getY(), at.getZ()],
      { type: object.getType(), face: object.getFace(), ticks: RECESS_TICKS });
  }

  function searchRecess(player, object) {
    if (object.getId() === LOC.RECESS_FULL) return common.mesbox(player, TEXT.RECESS_FULL);
    if (stage(player) < STAGE.RECESS) return common.mesbox(player, TEXT.RECESS);
    showFilled(player, object);
    common.mesbox(player, TEXT.RECESS_PLACED);
  }

  function crystalOnRecess(player, object, itemId) {
    if (itemId === ITEM.HEART_CRYSTAL) return common.mesbox(player, TEXT.RECESS_INACTIVE);
    if (stage(player) >= STAGE.RECESS) return common.message(player, TEXT.RECESS_OPEN);
    if (stage(player) < STAGE.HEART_CRYSTAL) return common.message(player, TEXT.NOTHING);
    common.mesbox(player, TEXT.RECESS_PLACE, () => {
      if (!common.has(player, ITEM.HEART_CRYSTAL_GLOWING) || stage(player) >= STAGE.RECESS) return;
      common.take(player, ITEM.HEART_CRYSTAL_GLOWING);
      common.advance(player, STAGE.RECESS);
      common.anim(player, SEQ.PICKUP_TABLE);
      showFilled(player, object);
      const before = [object.getLocation().getX() - 1, object.getLocation().getY(), 0];
      common.tileGfx(player, GFX.SPLASH, before, 128);
      common.tileGfx(player, GFX.SPLASH, before, 128);
      common.sound(player, SFX.SNAP);
    });
  }

  const BARRIER_INSIDE = [2421, 4690];
  const BARRIER_OUTSIDE = [2421, 4691];
  function walkThroughBarrier(player) {
    if (common.isBusy(player)) return;
    const inside = player.getLocation().getY() <= BARRIER_INSIDE[1];
    if (inside) return common.run(player, [{ walk: [BARRIER_OUTSIDE] }]);
    if (stage(player) < STAGE.RECESS) return common.mesbox(player, TEXT.BARRIER_REFUSED);
    common.message(player, TEXT.BARRIER[0]);
    common.message(player, TEXT.BARRIER[1]);
    common.run(player, [{ walk: [BARRIER_INSIDE] }, { wait: 1 }, { msg: TEXT.BARRIER[2] }]);
  }

  // ---- the Boulders, Echned Zekin and the pool ----------------------------------------------------
  const size = (npc) => npc.getDefinition?.()?.getSize?.() ?? 2;
  /** Ours: the capture pushed it from the east twice and failed from the north and the south. */
  function fromTheEast(player, npc) {
    const [px, py] = xy(player.getLocation());
    const [bx, by] = xy(npc.getLocation());
    return px >= bx + size(npc) && py >= by && py < by + size(npc);
  }

  /** Echned Zekin forms three tiles from the player; Ours: on the first open tile of the eight around. */
  function echnedTile(player) {
    const [px, py] = xy(player.getLocation());
    const offsets = [[-1, 0], [1, 0], [1, -1], [0, 1], [0, -1], [-1, 1], [1, 1], [-1, -1]]
      .map((entry) => [entry, Math.random()]).sort((a, b) => a[1] - b[1]).map(([entry]) => entry);
    for (const [dx, dy] of offsets) {
      const tile = [px + dx * ECHNED_DISTANCE, py + dy * ECHNED_DISTANCE, 0];
      if (RegionManager.getClipping(tile[0], tile[1], 0) === 0) return tile;
    }
    return [px, py, 0];
  }

  function pushBoulder(player, npc) {
    if (common.isBusy(player)) return;
    // Wiki: during the demon's fight, and Ours for a player who has not opened the cavern.
    if (stage(player) < STAGE.RECESS || alive(common.findSpawn(player, NPC.NEZIKCHENED))) return common.message(player, TEXT.MOTIONLESS);
    common.message(player, TEXT.PUSH);
    common.anim(player, SEQ.PUSH);
    if (stage(player) < STAGE.DEMON_SPRING) return common.mesbox(player, TEXT.MIST, summonEchned);
    // t7154: the side comes first, also while the pool still shows.
    if (!fromTheEast(player, npc)) return common.message(player, TEXT.WRONG_ANGLE);
    if (ownLocs.tileOf(player, LOC.SOURCE_POOL)) return TEXT.ALREADY_PUSHED.forEach((line) => common.message(player, line));
    common.run(player, [
      { wait: 1 },
      { msg: TEXT.PUSHED }, { anim: SEQ.PUSH },
      { run: () => ownLocs.show(player, LOC.SOURCE_POOL, [...xy(npc.getLocation()), 0], { ticks: POOL_TICKS }) },
      { sound: SFX.GRATE },
    ], { keepAnimation: true });
  }

  function summonEchned(player) {
    if (stage(player) < STAGE.RECESS || stage(player) >= STAGE.DEMON_SPRING || !inCaves(player.getLocation())) return;
    common.despawn(player, NPC.ECHNED_ZEKIN);
    const echned = common.spawn(player, NPC.ECHNED_ZEKIN, echnedTile(player));
    echned?.setPositionToFace?.(player.getLocation());
    common.run(player, [
      { wait: 1 },
      { msg: TEXT.FLOATS },
      { run: () => {
        common.advance(player, STAGE.ECHNED);
        common.units.talk?.echned?.(player, echned);
      } },
    ]);
  }

  /** Echned Zekin goes as his conversation ends; `fades` is the message live sent with one ending (t6861). */
  function echnedLeaves(player, { fades = false } = {}) {
    if (fades) common.message(player, TEXT.FADES);
    common.despawn(player, NPC.ECHNED_ZEKIN);
    common.busy(player, false);
  }

  /**
   * Holy force on Echned Zekin (t6872), whether used on him or cast with him near. Ours for a cast from the
   * inventory: the Wiki's guide says the card may be clicked. The scroll is kept.
   */
  function holyForce(player) {
    const echned = common.findSpawn(player, NPC.ECHNED_ZEKIN);
    if (stage(player) < STAGE.DAGGER || stage(player) >= STAGE.DEMON_SPRING || !alive(echned)) return false;
    common.closeChat(player);
    player.getDialogueManager().reset?.();
    for (const line of TEXT.HOLY_FORCE) common.message(player, line);
    echnedLeaves(player);
    common.units.demon?.summon?.(player, "spring", boulderTile(player), { holyForce: true });
    return true;
  }

  /** The Boulder nearest the player; the Demon unit puts him west of it, (2383,4690) for (2386,4689) (t6872). */
  function boulderTile(player) {
    const at = xy(player.getLocation());
    let nearest = null;
    for (const npc of api.core.World.getNpcs()) {
      if (!npc || npc.getId() !== NPC.BOULDER || !inCaves(npc.getLocation())) continue;
      if (!nearest || distance(at, xy(npc.getLocation())) < distance(at, xy(nearest.getLocation()))) nearest = npc;
    }
    return nearest ? [...xy(nearest.getLocation()), 0] : undefined;
  }

  function bowlOnPool(player) {
    if (stage(player) < STAGE.DEMON_SPRING || !common.has(player, ITEM.BLESSED_BOWL)) return;
    common.advance(player, STAGE.SOURCE_WATER);
    common.replaceInSlot(player, ITEM.BLESSED_BOWL, ITEM.BLESSED_BOWL_PURE, 1);
    common.setAttr(player, ATTR.BOWL_USES, 0);
    dropPool(player);
    common.itemBox(player, ITEM.BLESSED_BOWL_PURE, TEXT.SCOOP);
  }

  // ---- hooks --------------------------------------------------------------------------------------
  function objectClicked(event) {
    const { player, object, objectId, clickType } = event;
    if (!player || !object || clickType !== 1 || !inCaves(object.getLocation())) return;
    const claim = () => { event.handled = true; };
    if (objectId === LOC.CLIMBING_ROPE) { claim(); climbRope(player); return; }
    if (obstacleAt(object)) { claim(); climbOver(player, object); return; }
    if (objectId === LOC.FURNACE) { claim(); searchFurnace(player); return; }
    if (objectId === LOC.DRAGONS_EYE_ROCK) { claim(); common.message(player, TEXT.MOSSY_ROCK); return; }
    if (objectId === LOC.RECESS || objectId === LOC.RECESS_FULL) { claim(); searchRecess(player, object); return; }
    if (objectId === LOC.FORCE_BARRIER) { claim(); walkThroughBarrier(player); return; }
    if (objectId === LOC.SOURCE_POOL) { claim(); common.mesbox(player, TEXT.POOL_LOOK); }
  }

  function itemOnObject(event) {
    const { player, object, objectId, itemId } = event;
    if (!player || !object || !inCaves(object.getLocation())) return;
    const claim = () => { event.handled = true; };
    if (objectId === LOC.FURNACE && PIECES.includes(itemId)) { claim(); pieceOnFurnace(player, itemId); return; }
    if (objectId === LOC.DRAGONS_EYE_ROCK && itemId === ITEM.HEART_CRYSTAL) { claim(); crystalOnRock(player); return; }
    if ((objectId === LOC.RECESS || objectId === LOC.RECESS_FULL)
      && (itemId === ITEM.HEART_CRYSTAL || itemId === ITEM.HEART_CRYSTAL_GLOWING)) {
      claim();
      crystalOnRecess(player, object, itemId);
      return;
    }
    if (objectId === LOC.SOURCE_POOL && itemId === ITEM.BLESSED_BOWL) { claim(); bowlOnPool(player); }
  }

  function npcClicked(event) {
    const { player, npc, npcId, clickType } = event;
    if (!player || !npc || clickType !== 1 || !inCaves(npc.getLocation())) return;
    if (npcId === NPC.BOULDER) { event.handled = true; pushBoulder(player, npc); return; }
    const hero = heroOf(npc);
    if (hero) { event.handled = true; talkToHero(player, npc, hero); }
  }

  function itemAction(event) {
    const { player, itemId } = event;
    const option = String(event.option ?? "").toLowerCase();
    if (itemId === ITEM.HEART_CRYSTAL && option === "look-at") { event.handled = true; common.itemBox(player, itemId, TEXT.LOOK); return true; }
    if (itemId === ITEM.HEART_CRYSTAL_GLOWING && option === "look-at") { event.handled = true; common.itemBox(player, itemId, TEXT.LOOK_GLOWING); return true; }
    if ((itemId === ITEM.DARK_DAGGER || itemId === ITEM.GLOWING_DAGGER) && option === "investigate") {
      // Wiki (Dark dagger): once the quest is done Investigate switches the dagger's look.
      if (common.complete(player)) {
        event.handled = true;
        common.replaceInSlot(player, itemId, itemId === ITEM.DARK_DAGGER ? ITEM.GLOWING_DAGGER : ITEM.DARK_DAGGER, 1);
        return true;
      }
      if (itemId !== ITEM.DARK_DAGGER) return undefined;
      event.handled = true;
      common.itemBox(player, itemId, TEXT.DAGGER);
      return true;
    }
    if (itemId === ITEM.HOLY_FORCE && option === "cast spell") {
      event.handled = true;
      // Ours: with no spirit to cast it at, the engine's own line.
      if (!holyForce(player)) common.message(player, TEXT.NOTHING);
      return true;
    }
    return undefined;
  }

  function loggedOut({ player }) {
    ownLocs.clearAll(player);
  }

  common.units.lower = { arrive, viyeldiLeaves, echnedLeaves, holyForce, boulderTile };

  api.onBeforeObjectInteraction(objectClicked);
  api.onItemOnObject(itemOnObject);
  api.onBeforeNpcInteraction(npcClicked);
  api.onItemAction(itemAction);
  api.onGroundItemPickup(hatTaken);
  api.onCustomEvent("magic:can-telekinetic-grab", refuseHatTelegrab);
  api.onCombatHitPrepare(firstSwing);
  api.onNpcBeforeDeath(heroDying);
  api.onNpcDeath(heroDied);
  api.onCustomEvent("npc-drops:roll", noPieceDrop);
  api.onPlayerLogout(loggedOut);
}

module.exports = {
  register, TEXT, HEROES, OBSTACLES, PIECES, HAT_TILE, HAT_ASIDE, WINCH_TOP, SEQ, SFX, GFX,
  POOL_TICKS, RECESS_TICKS, SLIP_DAMAGE, SLIP_DRAIN, CRAFTING_REQUIRED,
};
