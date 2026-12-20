/**
 * The Blood Moon Rises: "Over the river and through the woods", the flight through the Sotfa Forest
 * between First Blood (native stage 94) and Lowerniel's ambush (96).
 *
 * Source: the public RSProx recording rsprox_transcripts/239/04288.txt (revision 239, a normal members
 * world), ticks 19508-21153, which plays the whole section; the transcriber prints the forest's own map
 * coordinates, which are the ones used here. Where it says nothing the OSRS Wiki fills in (Sotfa Forest,
 * Ancient feral vyre, Blood serpent, Darkwood tree (Sotfa Forest), Stump (The Blood Moon Rises), Odd tree).
 *
 * The sections, in the recorded order, each entered through the loc that ends the one before:
 *   0 the ruined camp          2960,7820  Darkwood trees 2951,7821  "You delve deeper into the forest..."
 *   1 the ancient feral vyres  2961,7850  Darkwood trees 2960,7864  "You delve deeper into the forest..."
 *   2 the darkwood tree maze   2960,7885  Darkwood trees 2993,7924  "You delve deeper into the forest..."
 *   3 the maxilla beasts       2904,7916  Cave 2928,7892            "You enter the cave..."
 *   4 the cave                 2997,7848  Exit 2993,7866            "You exit the cave..."
 *   5 the spines and nylocas   2913,7835  Darkwood trees 2912,7852  "You delve deeper into the forest..."
 *   6 the blood serpents       3032,7912  Darkwood trees 3041,7885  -> the ambush at 2991,7828
 * sotfa_forest_encounter_completed (varbit 15605) holds the section, as recorded; it reads 7 then 0 as the
 * last trees are entered. in_sotfa_forest_instance (15604) is 1 from the camp until the hideout.
 *
 * Progress is saved in the Blood Hunt attribute as `sotfa: { section, complete }`. A relog, or a death in the
 * forest (the Wiki's quest-wide rule: respawn at a checkpoint with every item kept), restarts the current
 * section from its arrival tile, its trees grown back and its enemies fresh.
 */
const DARKWOOD_DOORWAY = 61047; // darkwood_tree_doorway01, "Darkwood trees" (Enter)
const CAVE_ENTRANCE = 61992; // sotfa_cave_entrance_op, "Cave" (Enter)
const CAVE_EXIT = 61995; // sotfa_cave_exit_op, "Exit" (Enter)
const AXE_STUMP = 61961; // darkwood_tree_stump_axe01, "Stump" (Take-axe)
const EMPTY_AXE_STUMP = 61962; // darkwood_tree_stump_noaxe01
const ROPE_TREE_BODY = 61951; // sotfa_forest_ropeswing_tree_body: the serpent rope is used on it
const ROPE_TREE_NO_ROPE = 61950; // sotfa_forest_ropeswing_tree_norope
const ROPE_TREE = 61949; // sotfa_forest_ropeswing_tree, "Long branched tree" (Swing-across)
// sotfa_forest_dense_tree(02, 03) -> _chopped -> _stump, each 2x2: Chop, Chop, Climb-over.
const DENSE_TREES = Object.freeze(new Map([
  [61952, { chopped: 61953, stump: 61954 }],
  [61955, { chopped: 61956, stump: 61957 }],
  [61958, { chopped: 61959, stump: 61960 }],
]));
const CHOPPED_TREES = Object.freeze(new Map([...DENSE_TREES].map(([base, forms]) => [forms.chopped, base])));
const TREE_STUMPS = Object.freeze(new Map([...DENSE_TREES].map(([base, forms]) => [forms.stump, base])));
const TREE_SIZE = 2;

const ANCIENT_FERAL_VYRES = Object.freeze([16229, 16230, 16231, 16232]); // sotfa_forest_ancient_feral_vyre_1-4
const NYLOCAS_INCOMING_MELEE = 16234; // sotfa_forest_nylocas_incoming_melee
const NYLOCAS_INCOMING_RANGED = 16235; // sotfa_forest_nylocas_incoming_ranged
const NYLOCAS_FIGHTING = Object.freeze({ [NYLOCAS_INCOMING_MELEE]: 16236, [NYLOCAS_INCOMING_RANGED]: 16237 });
const BLOOD_SERPENT = 16238; // sotfa_forest_blood_serpent
const ODD_TREE = 16239; // sotfa_forest_nasty_tree, "Odd tree"

const IN_FOREST_VARBIT = 15604; // in_sotfa_forest_instance
const SECTION_VARBIT = 15605; // sotfa_forest_encounter_completed
const DIARY_VARBIT = 15606; // sotfa_forest_diary_received
const PREY_TRACK = 882; // midi_song_v2 id=882 as the camp loads; "Prey" unlocks on that tick

const DELVE = "You delve deeper into the forest...";
const SECTIONS = Object.freeze([
  { arrival: [2960, 7820], exit: { id: DARKWOOD_DOORWAY, x: 2951, y: 7821 }, leave: DELVE },
  { arrival: [2961, 7850], exit: { id: DARKWOOD_DOORWAY, x: 2960, y: 7864 }, leave: DELVE },
  { arrival: [2960, 7885], exit: { id: DARKWOOD_DOORWAY, x: 2993, y: 7924 }, leave: DELVE },
  { arrival: [2904, 7916], exit: { id: CAVE_ENTRANCE, x: 2928, y: 7892 }, leave: "You enter the cave..." },
  { arrival: [2997, 7848], exit: { id: CAVE_EXIT, x: 2993, y: 7866 }, leave: "You exit the cave..." },
  { arrival: [2913, 7835], exit: { id: DARKWOOD_DOORWAY, x: 2912, y: 7852 }, leave: DELVE },
  { arrival: [3032, 7912], exit: { id: DARKWOOD_DOORWAY, x: 3041, y: 7885 }, leave: null },
]);
const CAMP = 0, VYRES = 1, MAZE = 2, NYLOCAS = 5, SERPENTS = 6;
// The forest's own map squares (as the recording rebuilds them), which hold every section.
const FOREST_BOUNDS = Object.freeze([2880, 3071, 7808, 7935, 0]);
const AMBUSH = Object.freeze([2991, 7828, 0]); // tick 21153: the player lands here as the ambush scene starts

// Tick 19510: the Tattered journal lies beside the camp's arrival tile.
const JOURNAL_TILE = Object.freeze([2961, 7820]);
// Vyres: two at the section's start (tick 19594), the other two 25 ticks later (19619), on these tiles.
const VYRE_WAVES = Object.freeze([
  { delay: 0, spawns: [[16229, 2958, 7856], [16230, 2962, 7856]] },
  { delay: 25, spawns: [[16231, 2958, 7856], [16232, 2962, 7856]] },
]);
// The maze's odd trees (tick 19713). Each hits a player beside it (diagonals included) for 6 on the first tick
// the player is there, then again every 5 ticks while they stay: ticks 19843/19848/19853, and 20212 then
// 20219 after the player stepped away and back. The Wiki (Odd tree) says "every 3 seconds"; the recording
// wins. The tree plays its attack (14277), the player blocks, and synth 651 plays, on the hit's tick. It
// judges the tile the player stood on as the tick began (20212: from 2979,7904, before the run to 2981,7903).
const ODD_TREES = Object.freeze([[2977, 7902], [2992, 7898], [2984, 7913], [2964, 7892], [2988, 7923], [2960, 7922]]);
const ODD_TREE_DAMAGE = 6;
const ODD_TREE_INTERVAL = 5;
const ODD_TREE_ANIMATION = 14277; // tree_darkwood01_attacking01
const ODD_TREE_SOUND = 651;
const AXE_STUMP_TILE = Object.freeze([2960, 7890]);
// Taken at tick 19729, back at 19878.
const AXE_STUMP_RESPAWN_TICKS = 149;
// From Chop to the tree's answer when already beside it (ticks 19757-19760, 19798-19801, 19883-19886).
const CHOP_TICKS = 3;
const CHOP_WEDGE = "You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle.";
const CHOP_SAME_SIDE = "The tree has already been chopped from this direction. It now needs cutting from a different angle.";
const CHOP_FELLED = "You manage to cut down the tree.";
const CLIMB_BLOCKED = "You can't climb over this part of the tree as there's something in the way on the other side of it.";
const CLIMB_ANIMATION = 840; // human_walk_crumbledwall, with the exactmove over the stump
const CLIMB_SOUND = 2453;
// Tick 19979-19982: this tree gives the rotten diary on its first cut, at the player's feet, while 15606 is 0.
const DIARY_TREE = Object.freeze([2982, 7915]);
// Objectbox 193 with the diary (tick 19982), broken after "within the" as recorded.
const DIARY_MESSAGE = "You find a disgusting, mouldy diary buried within the<br>tree as you cut it.";
// Spines (tick 20845): a stack of 50 on the ground as the section loads.
const SPINE_TILE = Object.freeze([2908, 7837]);
const SPINE_COUNT = 50;
// Nylocas (ticks 20857-20941), by ticks after the section's arrival; each "incoming" form becomes its fighting
// form two ticks later.
const NYLOCAS_SCHEDULE = Object.freeze([
  [12, NYLOCAS_INCOMING_MELEE, 2902, 7846], [16, NYLOCAS_INCOMING_MELEE, 2923, 7847],
  [20, NYLOCAS_INCOMING_RANGED, 2923, 7846], [20, NYLOCAS_INCOMING_RANGED, 2902, 7847],
  [32, NYLOCAS_INCOMING_MELEE, 2923, 7847], [32, NYLOCAS_INCOMING_RANGED, 2902, 7846],
  [36, NYLOCAS_INCOMING_RANGED, 2923, 7846], [36, NYLOCAS_INCOMING_MELEE, 2902, 7847],
  [56, NYLOCAS_INCOMING_MELEE, 2923, 7846], [56, NYLOCAS_INCOMING_MELEE, 2923, 7847],
  [56, NYLOCAS_INCOMING_MELEE, 2902, 7846], [56, NYLOCAS_INCOMING_MELEE, 2902, 7847],
  [68, NYLOCAS_INCOMING_MELEE, 2923, 7846], [68, NYLOCAS_INCOMING_RANGED, 2923, 7847],
  [68, NYLOCAS_INCOMING_MELEE, 2902, 7846], [68, NYLOCAS_INCOMING_RANGED, 2902, 7847],
  [76, NYLOCAS_INCOMING_RANGED, 2923, 7847], [80, NYLOCAS_INCOMING_MELEE, 2902, 7846],
  [84, NYLOCAS_INCOMING_RANGED, 2923, 7846], [96, NYLOCAS_INCOMING_MELEE, 2902, 7847],
]);
const NYLOCAS_TRANSFORM_TICKS = 2;
// Blood serpents (tick 21003) and the rope swing. Wiki (Blood serpent): Wrangle fails, for 5 damage, when the
// serpent faces the player; otherwise it gives a dead blood serpent. Three make the rope.
const SERPENTS_AT = Object.freeze([[3040, 7914], [3037, 7904], [3027, 7902]]);
const SERPENT_WANDER = 3;
const SERPENT_LASH = "<col=ff3045>The serpent sees you coming and lashes out!</col>";
const SERPENT_GRAB = "You grab the serpent!";
const SERPENT_LASH_DAMAGE = 5;
// The lash (ticks 21034/21061): the serpent bites (14159) and turns to the player with the message; the 5
// lands on the next tick (21035/21062).
const SERPENT_BITE_ANIMATION = 14159; // vampyrium_blood_serpent_bite
// Not recorded (the recording never wrangles with a full pack): our choice of the engine's usual line.
const NO_INVENTORY_SPACE = "You don't have enough inventory space.";
const WRANGLE_ANIMATION = 827; // human_pickupfloor
const WRANGLE_TICKS = 2; // opnpc at 21031/21042, the answer at 21034/21045 once beside it
const SERPENTS_FOR_ROPE = 3;
const ROPE_MADE = "You fashion a length of rope from the dead serpents."; // objectbox 193 with the rope (21111)
const ROPE_TIED = "You tie the rope to the tree...";
const ROPE_THROW_ANIMATION = 14408; // human_throwrope_up_snake
const ROPE_TREE_BODY_TILE = Object.freeze([3041, 7895]);
const ROPE_TREE_TILE = Object.freeze([3040, 7894, 10, 2]);
const SWING_FROM = Object.freeze([3040, 7898]);
const SWING_TO = Object.freeze([3040, 7890]);
const SWING_ANIMATION = 751; // human_ropeswing_long
const SWING_SOUND = 2494;
const SWING_MESSAGE = "You swing across the gap...";
// shortcut: no recording or Wiki text for trying to leave with enemies standing; these say what is needed.
const VYRES_REMAIN = "The vyres block your way. You'll have to fight them off first.";
const NYLOCAS_REMAIN = "The nylocas swarm around you. You'll have to fight them off first.";

module.exports = function registerSotfaForest({ api, stage, bloodHuntStage, huntAttribute, setNativeStage, finish }) {
  const { Animation, Area, Boundary, DialogueChainBuilder, EndDialogue, GameObject, HitDamage, HitMask, Item,
    ItemIdentifiers: I, ItemStatementDialogue, Location, ObjectManager, RegionManager, Skill, StatementDialogue, Task, TaskManager, CountdownTask,
    World } = api.core;
  const sessions = new Map();

  const hunt = player => player.getAttribute(huntAttribute) ?? {};
  /** A mesbox (messagebox 229), as the recording shows these lines. */
  const statement = (player, text) => player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new StatementDialogue(0, text)).add(new EndDialogue(1)));
  /** An objectbox (193): the line beside an item, as the recording shows the axe, diary and rope lines. */
  const itemStatement = (player, itemId, text) => player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)).add(new EndDialogue(1)));
  const progress = player => hunt(player).sotfa ?? null;
  const tileKey = (x, y) => `${x},${y}`;
  const holds = (player, id) => player.getInventory().contains(id) || player.getEquipment?.()?.contains?.(id);
  const send = (player, id, value) => player.getPacketSender?.()?.sendVarbit?.(id, value);
  const at = (location, x, y) => location?.x === x && location?.y === y && location?.z === 0;

  /** In the forest: Blood Hunt, the section begun and not left through the last trees. */
  function active(player) {
    const state = player && progress(player);
    return Boolean(state && !state.complete && stage(player) === bloodHuntStage);
  }

  function save(player, changes) {
    const current = hunt(player);
    player.setAttribute(huntAttribute, { ...current, sotfa: { ...(current.sotfa ?? {}), ...changes } });
  }

  function inBounds(location) {
    const [minX, maxX, minY, maxY, z] = FOREST_BOUNDS;
    const x = location?.getX?.(), y = location?.getY?.();
    return location?.getZ?.() === z && x >= minX && x <= maxX && y >= minY && y <= maxY;
  }

  class SotfaForestArea extends Area {
    constructor() { super([new Boundary(FOREST_BOUNDS[0], FOREST_BOUNDS[1], FOREST_BOUNDS[2], FOREST_BOUNDS[3], FOREST_BOUNDS[4])]); }
    getName() { return "Sotfa Forest"; }
    // Four vyres attack together (ticks 19594-19664), and the nylocas come several at once.
    isMulti() { return true; }
    process(member) {
      if (member?.isPlayer?.()) processPlayer(member.getAsPlayer?.() ?? member);
    }
    postLeave(member, logout) {
      if (member?.isPlayer?.()) clearSession(member.getAsPlayer?.() ?? member);
    }
  }

  // --- the section's people and things, for this player alone ---------------------------------------

  function spawn(player, session, id, x, y, wanderRadius = 0) {
    const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius, owner: player, ownerOnly: true });
    if (npc) session.npcs.add(npc);
    return npc;
  }

  function placeObject(player, session, id, x, y, type, face) {
    const object = new GameObject(id, new Location(x, y, 0), type, face, null).setOwner(player);
    ObjectManager.register(object, true);
    session.objects.set(tileKey(x, y), object);
    return object;
  }

  function removeObject(session, x, y) {
    const object = session.objects.get(tileKey(x, y));
    if (!object) return;
    session.objects.delete(tileKey(x, y));
    if (object.isRegistered?.() !== false) ObjectManager.deregister(object, true);
  }

  /** Swap a map loc for this player's own form of it (a felled tree, an empty stump, a roped branch). */
  function replaceMapObject(player, session, mapObject, id) {
    const location = mapObject.getLocation();
    const x = location.getX(), y = location.getY();
    if (!session.hidden.has(tileKey(x, y))) {
      if (!ObjectManager.hideMapObjectFor(player, mapObject.getId(), location.clone())) return null;
      session.hidden.set(tileKey(x, y), { id: mapObject.getId(), location: location.clone() });
    }
    removeObject(session, x, y);
    return placeObject(player, session, id, x, y, mapObject.getType(), mapObject.getFace());
  }

  function clearSession(player) {
    const session = sessions.get(player);
    if (!session) return;
    sessions.delete(player);
    TaskManager.cancelTasks(session);
    for (const npc of session.npcs) api.removeNpc(npc);
    for (const object of session.objects.values()) {
      if (object.isRegistered?.() !== false) ObjectManager.deregister(object, true);
    }
    for (const { id, location } of session.hidden.values()) ObjectManager.showMapObjectFor(player, id, location);
  }

  function dropFor(player, itemId, amount, x, y) {
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return;
    const tile = new Location(x, y, 0);
    if (manager.getGroundItem?.(player.getUsername?.(), itemId, tile, player.getPrivateArea?.() ?? null)) return;
    manager.registerLocation(player, new Item(itemId, amount), tile);
  }

  /** Builds the section the player stands in: its enemies, its loose items, its clocks. */
  function startSection(player, section) {
    clearSession(player);
    const session = { player, section, npcs: new Set(), objects: new Map(), hidden: new Map(),
      startedAt: World.getProcessCycle(), trees: new Map(), vyreWave: 0, vyres: new Set(), nylocas: new Set(),
      nylocasSpawned: 0, serpents: new Map(), oddTrees: [], oddTreeHits: new Map(), tickStart: null, axeTakenAt: null, roped: false, facings: new WeakMap() };
    sessions.set(player, session);
    if (section === CAMP && !holds(player, I.TATTERED_JOURNAL)) dropFor(player, I.TATTERED_JOURNAL, 1, ...JOURNAL_TILE);
    if (section === MAZE) {
      for (const [x, y] of ODD_TREES) {
        const tree = spawn(player, session, ODD_TREE, x, y);
        if (tree) session.oddTrees.push(tree);
      }
    }
    if (section === NYLOCAS) dropFor(player, I.SPINE, SPINE_COUNT, ...SPINE_TILE);
    if (section === SERPENTS) for (const [x, y] of SERPENTS_AT) spawnSerpent(player, session, x, y);
    return session;
  }

  function sessionFor(player) {
    const state = progress(player);
    if (!active(player)) return null;
    const current = sessions.get(player);
    if (current && current.section === state.section) return current;
    return startSection(player, state.section);
  }

  /** Into a section: the varbits, the arrival tile and its contents. */
  function enterSection(player, section) {
    save(player, { section, complete: false });
    send(player, IN_FOREST_VARBIT, 1);
    send(player, SECTION_VARBIT, section);
    const [x, y] = SECTIONS[section].arrival;
    player.getMovementQueue?.()?.reset?.();
    player.moveTo(new Location(x, y, 0));
    startSection(player, section);
  }

  // --- the forest begins, resumes and ends -----------------------------------------------------------

  /** After "Veliaf?" (tick 19508-19510): native stage 94, the camp, the Prey unlock. */
  function begin(player) {
    if (!player || stage(player) !== bloodHuntStage || progress(player)?.complete) return false;
    setNativeStage(player, 94);
    api.emitCustomEvent("music:unlock-track", { player, trackId: PREY_TRACK });
    enterSection(player, progress(player)?.section ?? CAMP);
    return true;
  }

  /**
   * Marks the forest as next, before the dialogue's last two lines play. The camp loads once "Veliaf?" is
   * continued (tick 19504 shown, 19505-19506 continued, camp at 19508-19510), which the quest's line hook
   * does; if the chatbox closes before that line (walked away, interrupted), the forest begins on the first
   * tick no dialogue is open instead, so the player is never left on the First Blood tile until a relog.
   */
  function prepare(player) {
    if (!player || progress(player)) return;
    save(player, { section: CAMP, complete: false });
    TaskManager.submit(new PendingBegin(player));
  }

  class PendingBegin extends Task {
    constructor(player) { super(1, player, false); this.player = player; }
    execute() {
      const player = this.player;
      // Begun already (the line hook), left Blood Hunt, or logged out (resume() handles the login).
      if (!active(player) || sessions.has(player) || player.isRegistered?.() === false) {
        this.stop();
        return;
      }
      if (player.getDialogueManager?.()?.isActive?.()) return;
      this.stop();
      begin(player);
    }
  }

  /** On login: back to the start of the section the player was in. */
  function resume(player) {
    if (!active(player)) return false;
    setNativeStage(player, 94);
    send(player, DIARY_VARBIT, hunt(player).sotfa?.diary ? 1 : 0);
    enterSection(player, progress(player).section);
    return true;
  }

  /** Through the last trees (ticks 21151-21153): 15605 to 7 then 0, native 96, the ambush. */
  function complete(player) {
    send(player, SECTION_VARBIT, 7);
    send(player, SECTION_VARBIT, 0);
    save(player, { section: SERPENTS, complete: true });
    clearSession(player);
    removeTicks(player);
    setNativeStage(player, 96);
    player.getMovementQueue?.()?.reset?.();
    player.moveTo(new Location(...AMBUSH));
    finish(player);
  }

  /** Wiki (Tick): every tick is gone once the player leaves the blood serpent area. */
  function removeTicks(player) {
    const inventory = player.getInventory();
    while (inventory.contains(I.TICK)) inventory.deleteNumber(I.TICK, inventory.getAmount?.(I.TICK) || 1);
  }

  // --- the section exits -----------------------------------------------------------------------------

  function useExit(event) {
    const player = event?.player;
    if (!active(player)) return false;
    const state = progress(player);
    const exit = SECTIONS[state.section].exit;
    if (event.objectId !== exit.id || !at(event.location, exit.x, exit.y)) return false;
    event.handled = true;
    const session = sessionFor(player);
    if (state.section === VYRES && !vyresDefeated(session)) {
      player.sendMessage(VYRES_REMAIN);
      return true;
    }
    if (state.section === NYLOCAS && !nylocasDefeated(session)) {
      player.sendMessage(NYLOCAS_REMAIN);
      return true;
    }
    if (state.section === SERPENTS) {
      complete(player);
      return true;
    }
    player.sendMessage(SECTIONS[state.section].leave);
    enterSection(player, state.section + 1);
    return true;
  }

  // --- the vyres -------------------------------------------------------------------------------------

  function vyresDefeated(session) {
    return session.vyreWave >= VYRE_WAVES.length && [...session.vyres].every(npc => !npc.isRegistered?.() || npc.getHitpoints() <= 0);
  }

  function processVyres(player, session, now) {
    while (session.vyreWave < VYRE_WAVES.length && now - session.startedAt >= VYRE_WAVES[session.vyreWave].delay) {
      for (const [id, x, y] of VYRE_WAVES[session.vyreWave].spawns) {
        const vyre = spawn(player, session, id, x, y, 4);
        if (!vyre) continue;
        session.vyres.add(vyre);
        vyre.getCombat?.()?.attack?.(player);
      }
      session.vyreWave++;
    }
  }

  // --- the nylocas -----------------------------------------------------------------------------------

  function nylocasDefeated(session) {
    return session.nylocasSpawned >= NYLOCAS_SCHEDULE.length &&
      [...session.nylocas].every(npc => !npc.isRegistered?.() || npc.getHitpoints() <= 0);
  }

  function processNylocas(player, session, now) {
    const elapsed = now - session.startedAt;
    while (session.nylocasSpawned < NYLOCAS_SCHEDULE.length && elapsed >= NYLOCAS_SCHEDULE[session.nylocasSpawned][0]) {
      const [, id, x, y] = NYLOCAS_SCHEDULE[session.nylocasSpawned++];
      const nylocas = spawn(player, session, id, x, y, 0);
      if (!nylocas) continue;
      session.nylocas.add(nylocas);
      TaskManager.submit(new CountdownTask(session, NYLOCAS_TRANSFORM_TICKS, () => {
        if (!nylocas.isRegistered?.() || sessions.get(player) !== session) return;
        nylocas.setNpcTransformationId?.(NYLOCAS_FIGHTING[id]);
        nylocas.getCombat?.()?.attack?.(player);
      }));
    }
  }

  // --- the maze --------------------------------------------------------------------------------------

  function hurtByOddTrees(player, session, now) {
    // Where the player stood as this tick began: the area runs after this tick's steps.
    const location = player.getLocation();
    const [px, py] = session.tickStart ?? [location.getX(), location.getY()];
    session.tickStart = [location.getX(), location.getY()];
    for (const tree of session.oddTrees) {
      if (!tree.isRegistered?.()) continue;
      const tile = tree.getLocation();
      const tx = tile.getX(), ty = tile.getY(), size = tree.getSize?.() ?? TREE_SIZE;
      // Beside it, diagonals included; each tree keeps its own clock.
      const beside = px >= tx - 1 && px <= tx + size && py >= ty - 1 && py <= ty + size &&
        !(px >= tx && px < tx + size && py >= ty && py < ty + size);
      const last = session.oddTreeHits.get(tree);
      if (!beside || (last != null && now - last < ODD_TREE_INTERVAL)) continue;
      session.oddTreeHits.set(tree, now);
      tree.performAnimation(new Animation(ODD_TREE_ANIMATION));
      const block = player.getBlockAnim?.() ?? -1;
      if (block >= 0) player.performAnimation(new Animation(block));
      player.getPacketSender().sendSound?.(ODD_TREE_SOUND, 1, 0);
      const queue = player.getCombat().getHitQueue();
      queue.addPendingDamage([new HitDamage(ODD_TREE_DAMAGE, HitMask.RED).setSource(tree)]);
      queue.landDueNow?.(now);
    }
  }

  function restoreAxeStump(player, session, now) {
    if (session.axeTakenAt == null || now - session.axeTakenAt < AXE_STUMP_RESPAWN_TICKS) return;
    session.axeTakenAt = null;
    removeObject(session, ...AXE_STUMP_TILE);
    const hidden = session.hidden.get(tileKey(...AXE_STUMP_TILE));
    if (hidden) {
      session.hidden.delete(tileKey(...AXE_STUMP_TILE));
      ObjectManager.showMapObjectFor(player, hidden.id, hidden.location);
    }
  }

  function takeAxe(event) {
    const player = event?.player;
    if (!active(player) || progress(player).section !== MAZE || event.objectId !== AXE_STUMP ||
      !at(event.location, ...AXE_STUMP_TILE)) return false;
    const session = sessionFor(player);
    event.handled = true;
    if (session.axeTakenAt != null) return true;
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() < 1) {
      statement(player, "You don't have enough room for the axe."); // messagebox 229, as recorded
      return true;
    }
    inventory.adds(I.BRONZE_AXE, 1);
    itemStatement(player, I.BRONZE_AXE, "You take an axe from the stump."); // objectbox 193, tick 19729
    replaceMapObject(player, session, event.object, EMPTY_AXE_STUMP);
    session.axeTakenAt = World.getProcessCycle();
    return true;
  }

  /** The side of a 2x2 tree the player stands on. */
  function sideOf(player, tx, ty) {
    const location = player.getLocation();
    const px = location.getX(), py = location.getY();
    if (py < ty) return "south";
    if (py >= ty + TREE_SIZE) return "north";
    if (px < tx) return "west";
    return "east";
  }

  function bestAxe(player) {
    const request = { player, itemId: null, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    return request.axe;
  }

  function chopTree(event) {
    const player = event?.player;
    if (!active(player) || progress(player).section !== MAZE) return false;
    const base = DENSE_TREES.has(event.objectId) ? event.objectId : CHOPPED_TREES.get(event.objectId);
    if (base == null || !event.object) return false;
    event.handled = true;
    const session = sessionFor(player);
    const tile = event.object.getLocation();
    const tx = tile.getX(), ty = tile.getY(), key = tileKey(tx, ty);
    const axe = bestAxe(player);
    if (!axe) {
      player.sendMessage("You need an axe to chop down this tree.");
      return true;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.WOODCUTTING) < 74) {
      player.sendMessage("You need a Woodcutting level of 74 to chop down this tree.");
      return true;
    }
    const side = sideOf(player, tx, ty);
    const tree = session.trees.get(key);
    if (tree?.felled || session.chopping) return true;
    if (tree && tree.side === side) {
      player.sendMessage(CHOP_SAME_SIDE);
      return true;
    }
    const mapObject = session.hidden.has(key) ? { getLocation: () => tile, getId: () => session.hidden.get(key).id,
      getType: () => event.object.getType(), getFace: () => event.object.getFace() } : event.object;
    if (axe.animationId > 0) player.performAnimation(new Animation(axe.animationId));
    session.chopping = true;
    TaskManager.submit(new CountdownTask(session, CHOP_TICKS, () => {
      session.chopping = false;
      if (sessions.get(player) !== session || !player.isRegistered?.()) return;
      player.performAnimation(new Animation(-1));
      const forms = DENSE_TREES.get(base);
      if (!tree) {
        session.trees.set(key, { side, felled: false });
        player.sendMessage(CHOP_WEDGE);
        if (tx === DIARY_TREE[0] && ty === DIARY_TREE[1] && !hunt(player).sotfa?.diary) {
          save(player, { diary: true });
          send(player, DIARY_VARBIT, 1);
          const at = player.getLocation();
          dropFor(player, I.ROTTEN_DIARY, 1, at.getX(), at.getY());
          itemStatement(player, I.ROTTEN_DIARY, DIARY_MESSAGE);
        }
        replaceMapObject(player, session, mapObject, forms.chopped);
        return;
      }
      tree.felled = true;
      player.sendMessage(CHOP_FELLED);
      replaceMapObject(player, session, mapObject, forms.stump);
    }));
    return true;
  }

  function climbStump(event) {
    const player = event?.player;
    if (!active(player) || progress(player).section !== MAZE || !TREE_STUMPS.has(event.objectId) || !event.object) return false;
    event.handled = true;
    const tile = event.object.getLocation();
    const tx = tile.getX(), ty = tile.getY();
    const location = player.getLocation();
    const side = sideOf(player, tx, ty);
    // Over to the far side, along the axis the player faces it on (ticks 19763, 19782, 19807).
    const to = side === "south" ? [location.getX(), ty + TREE_SIZE]
      : side === "north" ? [location.getX(), ty - 1]
        : side === "west" ? [tx + TREE_SIZE, location.getY()] : [tx - 1, location.getY()];
    const destination = new Location(to[0], to[1], 0);
    if (RegionManager.blocked(destination, null) || blockedFor(player, to[0], to[1])) {
      player.sendMessage(CLIMB_BLOCKED);
      return true;
    }
    player.getMovementQueue?.()?.reset?.();
    player.performAnimation(new Animation(CLIMB_ANIMATION));
    player.getPacketSender?.()?.sendSound?.(CLIMB_SOUND, 1, 0);
    player.moveTo(destination);
    return true;
  }

  /** Another tree, felled or standing, on the far side. */
  function blockedFor(player, x, y) {
    const session = sessions.get(player);
    for (const [key, object] of session?.objects ?? []) {
      const [ox, oy] = key.split(",").map(Number);
      if (DENSE_TREES.has(object.getId()) || CHOPPED_TREES.has(object.getId()) || TREE_STUMPS.has(object.getId())) {
        if (x >= ox && x < ox + TREE_SIZE && y >= oy && y < oy + TREE_SIZE) return true;
      }
    }
    return false;
  }

  // --- the serpents and the swing --------------------------------------------------------------------

  function spawnSerpent(player, session, x, y) {
    const serpent = spawn(player, session, BLOOD_SERPENT, x, y, SERPENT_WANDER);
    if (serpent) session.serpents.set(serpent, [x, y]);
    return serpent;
  }

  function serpentsHeld(player) {
    const inventory = player.getInventory();
    return (inventory.getAmount?.(I.DEAD_BLOOD_SERPENT) ?? 0) +
      (holds(player, I.SERPENT_ROPE) ? SERPENTS_FOR_ROPE : 0);
  }

  function processSerpents(player, session) {
    for (const serpent of session.serpents.keys()) {
      if (!serpent.isRegistered?.()) continue;
      // Its heading before anyone turns it: the direction it last walked or faced.
      if (serpent.getInteractingMobile?.() !== player) session.facings.set(serpent, serpent.getFacingDirection?.());
    }
    // Never stranded: with every serpent caught and too few to make the rope, they come back.
    const left = [...session.serpents.keys()].filter(serpent => serpent.isRegistered?.()).length;
    if (left === 0 && !session.roped && serpentsHeld(player) < SERPENTS_FOR_ROPE) {
      const spawns = [...session.serpents.values()];
      session.serpents.clear();
      for (const [x, y] of spawns) spawnSerpent(player, session, x, y);
    }
  }

  function facesPlayer(session, serpent, player) {
    const direction = session.facings.get(serpent) ?? serpent.getFacingDirection?.();
    const dx = direction?.getX?.() ?? 0, dy = direction?.getY?.() ?? 0;
    if (!dx && !dy) return false;
    const from = serpent.getLocation(), to = player.getLocation();
    return dx * (to.getX() - from.getX()) + dy * (to.getY() - from.getY()) > 0;
  }

  function wrangle(event) {
    const player = event?.player, serpent = event?.npc;
    if (!active(player) || progress(player).section !== SERPENTS || event.npcId !== BLOOD_SERPENT) return false;
    const session = sessionFor(player);
    if (!session.serpents.has(serpent)) return false;
    event.handled = true;
    const lashes = facesPlayer(session, serpent, player);
    player.performAnimation(new Animation(WRANGLE_ANIMATION));
    TaskManager.submit(new CountdownTask(session, WRANGLE_TICKS, () => {
      if (sessions.get(player) !== session || !serpent.isRegistered?.()) return;
      if (lashes) {
        player.sendMessage(SERPENT_LASH);
        serpent.performAnimation(new Animation(SERPENT_BITE_ANIMATION));
        serpent.setPositionToFace?.(player.getLocation());
        TaskManager.submit(new CountdownTask(session, 1, () => {
          if (sessions.get(player) !== session) return;
          player.getCombat().getHitQueue().addPendingDamage([new HitDamage(SERPENT_LASH_DAMAGE, HitMask.RED).setSource(serpent)]);
          player.getCombat().getHitQueue().landDueNow?.(World.getProcessCycle());
        }));
        return;
      }
      if (player.getInventory().getFreeSlots() < 1) {
        player.sendMessage(NO_INVENTORY_SPACE);
        return;
      }
      player.getInventory().adds(I.DEAD_BLOOD_SERPENT, 1);
      player.sendMessage(SERPENT_GRAB);
      session.npcs.delete(serpent);
      api.removeNpc(serpent);
    }));
    return true;
  }

  function makeRope(event) {
    const player = event?.player;
    if (event?.usedItemId !== I.DEAD_BLOOD_SERPENT || event?.usedWithItemId !== I.DEAD_BLOOD_SERPENT) return;
    event.handled = true;
    const inventory = player.getInventory();
    if ((inventory.getAmount?.(I.DEAD_BLOOD_SERPENT) ?? 0) < SERPENTS_FOR_ROPE) {
      player.sendMessage(`You need ${SERPENTS_FOR_ROPE} dead serpents to make a rope.`);
      return;
    }
    inventory.deleteNumber(I.DEAD_BLOOD_SERPENT, SERPENTS_FOR_ROPE);
    inventory.adds(I.SERPENT_ROPE, 1);
    itemStatement(player, I.SERPENT_ROPE, ROPE_MADE);
  }

  function tieRope(event) {
    const player = event?.player;
    if (!active(player) || progress(player).section !== SERPENTS || event.objectId !== ROPE_TREE_BODY ||
      event.itemId !== I.SERPENT_ROPE || !at(event.location, ...ROPE_TREE_BODY_TILE)) return;
    event.handled = true;
    const session = sessionFor(player);
    if (session.roped) return;
    player.getInventory().deleteNumber(I.SERPENT_ROPE, 1);
    player.performAnimation(new Animation(ROPE_THROW_ANIMATION));
    player.sendMessage(ROPE_TIED);
    session.roped = true;
    // The branch takes the rope a tick later (21134 -> 21135).
    TaskManager.submit(new CountdownTask(session, 1, () => {
      if (sessions.get(player) !== session) return;
      const [x, y, type, face] = ROPE_TREE_TILE;
      const branch = { getLocation: () => new Location(x, y, 0), getId: () => ROPE_TREE_NO_ROPE,
        getType: () => type, getFace: () => face };
      replaceMapObject(player, session, branch, ROPE_TREE);
    }));
  }

  function swing(event) {
    const player = event?.player;
    if (!active(player) || progress(player).section !== SERPENTS || event.objectId !== ROPE_TREE) return false;
    const session = sessionFor(player);
    if (!session.roped) return false;
    event.handled = true;
    player.getMovementQueue?.()?.reset?.();
    player.moveTo(new Location(...SWING_FROM, 0));
    player.performAnimation(new Animation(SWING_ANIMATION));
    player.getPacketSender?.()?.sendSound?.(SWING_SOUND, 1, 20);
    player.moveTo(new Location(...SWING_TO, 0));
    // The message follows the landing by a tick (21144 -> 21145).
    TaskManager.submit(new CountdownTask(session, 1, () => player.sendMessage(SWING_MESSAGE)));
    return true;
  }

  // --- each tick, death, drops, Vampyrium supplies ---------------------------------------------------

  function processPlayer(player) {
    if (!active(player)) return;
    const session = sessionFor(player);
    if (!session) return;
    const now = World.getProcessCycle();
    if (session.lastCycle === now) return;
    session.lastCycle = now;
    if (session.section === VYRES) processVyres(player, session, now);
    if (session.section === MAZE) {
      hurtByOddTrees(player, session, now);
      restoreAxeStump(player, session, now);
    }
    if (session.section === NYLOCAS) processNylocas(player, session, now);
    if (session.section === SERPENTS) processSerpents(player, session);
  }

  function beforeDeath(event) {
    const player = event?.player;
    if (!active(player) || !inBounds(player.getLocation())) return;
    // Wiki (Quick guide): the player respawns at a checkpoint with every item kept.
    event.preventDeath = true;
    player.getCombat()?.getHitQueue?.().clear?.();
    player.getCombat()?.reset?.();
    player.setHitpoints(player.getSkillManager().getMaxLevel(Skill.HITPOINTS));
    enterSection(player, progress(player).section);
  }

  /** Wiki (Ancient feral vyre): no drops in the quest. Nothing here drops anything. */
  function claimDrops(claim) {
    const owner = claim?.npc?.getOwner?.();
    if (owner && sessions.get(owner)?.npcs.has(claim.npc)) claim.handled = true;
  }

  /** The forest is Vampyrium: its potions and food work here (the recording drinks one, tick 20959). */
  function markVampyrium(request) {
    if (request?.area !== "vampyrium" || !request.player) return;
    if (active(request.player) && inBounds(request.player.getLocation())) request.inside = true;
  }

  function logout({ player } = {}) {
    if (player) clearSession(player);
  }

  api.registerArea(new SotfaForestArea());
  api.onObjectInteraction("Darkwood trees", { Enter: useExit });
  api.onObjectInteraction("Cave", { Enter: useExit });
  api.onObjectInteraction("Exit", { Enter: useExit });
  api.onObjectInteraction("Stump", { "Take-axe": takeAxe });
  api.onObjectInteraction("Darkwood tree", { Chop: chopTree });
  api.onObjectInteraction("Darkwood tree stump", { "Climb-over": climbStump });
  api.onObjectInteraction("Long branched tree", { "Swing-across": swing });
  api.onNpcInteraction("Blood serpent", { Wrangle: wrangle });
  api.onItemOnItem(makeRope, { noted: false });
  api.onItemOnObject(tieRope, { noted: false });
  api.onPlayerBeforeDeath(beforeDeath);
  api.onCustomEvent("npc-drops:claim", claimDrops);
  api.onCustomEvent("potions:area", markVampyrium);
  api.onCustomEvent("food:area", markVampyrium);
  api.onPlayerLogout(logout);
  return { begin, prepare, resume, active, sessions, SECTIONS, IN_FOREST_VARBIT, SECTION_VARBIT, DIARY_VARBIT };
};
