/**
 * The room of anger. Four angry monsters, one of each kind, and a rack with the only weapon that hurts each: a hit
 * with it deals up to ten times the player's own and fills the rage bar (soulbane_anger_damagedealt, 1,500), another kind
 * takes a dead one's place at once, and no combat experience is paid. A full bar sends the anger back at them, and the
 * player sees Tolna leave home.
 */
const { HEAD, NPC, ROOM, STAGE, VARBIT } = require("./Common.SoulsBane");
const Talk = require("./Talk.SoulsBane");

const HUD_UID = (161 << 16) | 8;
const RAGE_BAR = 315;
const BAR_SEGMENTS = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21];
const RAGE_FULL = 1500;
const RAGE_PER_SEGMENT = RAGE_FULL / BAR_SEGMENTS.length;
const WEAPON_MULTIPLIER = 10;
const ATTACK_XP = 40;

const SPAWNS = [[NPC.BEAR, [3025, 5234]], [NPC.UNICORN, [3014, 5228]], [NPC.RAT, [3029, 5222]], [NPC.GOBLIN, [3035, 5237]]];
const SPAWN_TILE = new Map(SPAWNS);
/**
 * How far each roams from its place: the farthest of the recordings, from where a kill's successor appears (the rat's and
 * the goblin's, which nobody killed, from their places above).
 */
const WANDER = new Map([[NPC.BEAR, 11], [NPC.UNICORN, 4], [NPC.RAT, 8], [NPC.GOBLIN, 3]]);
/**
 * What takes a dead one's place, and where: a unicorn for each of the six bears killed in rsprox 00053d5d and ef167fcf, a bear
 * for each of the seven unicorns. Ours: that rats and goblins trade places too, which no public recording shows.
 */
const SUCCESSOR = new Map([
  [NPC.BEAR, [NPC.UNICORN, SPAWN_TILE.get(NPC.UNICORN)]],
  [NPC.UNICORN, [NPC.BEAR, [3023, 5244]]],
  [NPC.RAT, [NPC.GOBLIN, SPAWN_TILE.get(NPC.GOBLIN)]],
  [NPC.GOBLIN, [NPC.RAT, SPAWN_TILE.get(NPC.RAT)]],
]);
/** Rack choice -> item, the monster it hurts, its soulbane_anger_weaponmulti value and the sound it is taken with. */
const WEAPONS = [
  { label: "The Sword", item: 7806, monster: NPC.UNICORN, rack: 1, sound: 2248 },
  { label: "The Spear", item: 7809, monster: NPC.BEAR, rack: 2, sound: 2247 },
  { label: "The Mace", item: 7808, monster: NPC.RAT, rack: 3, sound: 2246 },
  { label: "The Battleaxe", item: 7807, monster: NPC.GOBLIN, rack: 4, sound: 2229 },
];
const WEAPON_IDS = new Set(WEAPONS.map(({ item }) => item));
const HIT_SOUND = new Map([[NPC.BEAR, 299], [NPC.UNICORN, 878], [NPC.RAT, 705], [NPC.GOBLIN, 464]]);
const COMBAT_SKILLS = new Set(["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "RANGED", "MAGIC"]);

const JINGLE = { INTRO: 180, FLASHBACK: 178 };
const SOUND = { FIRE: 1776, RELEASE: 1781 };
const SPECIAL = { anim: 3804, graphic: 630, projectile: 631 };
/** Where the burst flies as well as at the monsters: the last three shots go the same way. */
const BURST = [[3015, 5230], [3024, 5230], [3024, 5221], [3015, 5221], [3015, 5221], [3015, 5221]];
/** Where Launa looks after her son. */
const SON_GONE = [3244, 3407];

function createRageRoom(api, ctx) {
  const { Animation, Equipment, Graphic, HitDamage, HitMask, Item, ItemOnGroundManager, Misc, Projectile, Skill } = api.core;
  const { S } = ctx;

  // ==========================================================================
  // Entering
  // ==========================================================================

  /** Sets the room up for a player who has just arrived: an unfinished one starts again. */
  function prepare(run) {
    const { player } = run;
    S.setVarbit(player, VARBIT.RAGE_DAMAGE, 0);
    const done = ctx.stage(player) >= STAGE.RAGE_DONE;
    S.setVarbit(player, VARBIT.RAGE_FLAMES_OUT, done ? 1 : 0);
    S.setVarbit(player, VARBIT.RAGE_SPECIAL, done ? 1 : 0);
    if (done) return;
    for (const [id, tile] of SPAWNS) spawn(run, id, tile);
  }

  function spawn(run, id, tile) {
    return S.monster(run, id, tile, { kind: "anger", id }, { wanderRadius: WANDER.get(id) });
  }

  function resume(player) {
    const run = S.enter(player, ROOM.rage);
    prepare(run);
    if (ctx.stage(player) === STAGE.RAGE) showBar(run);
  }

  /** The first way down: the screen is already dark from the climb. */
  function intro(player) {
    const run = S.enter(player, ROOM.rage);
    S.play(run, introScript(run));
  }

  function* introScript(run) {
    const { player } = run;
    S.cinematic(run, true);
    S.held(run);
    for (const id of [NPC.BEAR, NPC.UNICORN]) S.actor(run, id, SPAWN_TILE.get(id), { wanderRadius: WANDER.get(id) });
    yield S.REGION_READY;
    S.jingle(run, JINGLE.INTRO);
    S.camera(run, [3039, 5237, 425], [3034, 5239, 300]);
    S.fade(player, false);
    yield 1;
    S.held(run, "Why should I, Tolna, be trapped in such a wretched place?");
    S.camera(run, [3032, 5245, 475], [3008, 5219, 300], S.DRIFT);
    yield 5;
    yield S.again(run);
    S.held(run, "Arrghh, It's not fair! Feel my ANGER!");
    S.sound(player, SOUND.FIRE, 0, 2);
    S.camera(run, [3017, 5237, 475], [3025, 5216, 300], S.DRIFT);
    yield 6;
    S.camera(run, [3029, 5227, 625], [3035, 5228, 300], S.DRIFT);
    yield 5;
    yield S.again(run);
    yield* S.filmOut(run, ROOM.rage, { boxed: true });
    ctx.setStage(player, STAGE.RAGE);
    prepare(run);
    yield 2;
    showBar(run);
  }

  // ==========================================================================
  // The rage bar
  // ==========================================================================

  function showBar(run) {
    run.rage = 0;
    run.player.getPacketSender().sendSubInterface(HUD_UID, RAGE_BAR, 1);
    run.barShown = true;
    drawBar(run);
  }

  function drawBar(run) {
    if (!run.barShown) return;
    const sender = run.player.getPacketSender();
    const filled = Math.floor((run.rage ?? 0) / RAGE_PER_SEGMENT);
    BAR_SEGMENTS.forEach((child, index) => sender.sendInterfaceDisplayState((RAGE_BAR << 16) | child, index >= filled));
  }

  function hideBar(player) {
    const sender = player.getPacketSender();
    const mount = sender.getSubInterfaceAt?.(HUD_UID);
    if (mount?.groupId === RAGE_BAR) sender.closeSubInterfaceMount(mount);
  }

  // ==========================================================================
  // The weapon rack
  // ==========================================================================

  /** Takes whatever rack weapon the player has, worn, carried or on the floor. */
  function returnWeapon(player) {
    const inventory = player.getInventory();
    const equipment = player.getEquipment();
    for (const dropped of ItemOnGroundManager.ownedBy(player.getUsername())) {
      if (WEAPON_IDS.has(dropped.getItem().getId())) ItemOnGroundManager.deregister(dropped);
    }
    for (const itemId of WEAPON_IDS) {
      const amount = inventory.getAmount(itemId);
      if (amount > 0) inventory.deleteNumber(itemId, amount);
    }
    const slot = equipment.getItems().findIndex((item) => WEAPON_IDS.has(item?.getId?.()));
    if (slot >= 0) {
      equipment.setItem(slot, new Item(-1, 0));
      equipment.refreshItems();
      ctx.weaponChanged(player);
    }
    S.setVarbit(player, VARBIT.RAGE_RACK, 0);
  }

  function useRack(player) {
    const run = S.runOf(player);
    if (run?.room === ROOM.rage && !S.busy(run)) S.play(run, searchRack(run));
  }

  /** The rack takes back what it gave, then asks, the tick after the player reaches it. */
  function* searchRack(run) {
    const { player } = run;
    S.hold(run);
    yield 1;
    S.hold(run, false);
    returnWeapon(player);
    Talk.ask(api, player, "Which weapon would you like to take?",
      ...WEAPONS.flatMap((weapon) => [weapon.label, () => takeWeapon(player, weapon)]), "None", () => {});
  }

  function takeWeapon(player, weapon) {
    const run = S.runOf(player);
    if (!run || run.room !== ROOM.rage) return;
    const inventory = player.getInventory();
    if (inventory.isFull()) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    returnWeapon(player);
    inventory.adds(weapon.item, 1);
    S.setVarbit(player, VARBIT.RAGE_RACK, weapon.rack);
    S.sound(player, weapon.sound);
  }

  // ==========================================================================
  // The fight
  // ==========================================================================

  /** A hit on its way: only the monster's own weapon hurts, up to ten times over, and the bar counts it at once. */
  function hitQueued(run, meta, hit) {
    const { player } = run;
    const weapon = player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.();
    const right = WEAPONS.some(({ item, monster }) => item === weapon && monster === meta.id);
    for (const splat of hit.getHits()) {
      const rolled = splat.getDamage();
      splat.setDamage(right && rolled > 0 ? rolled * WEAPON_MULTIPLIER - Misc.getRandom(WEAPON_MULTIPLIER - 1) : 0);
    }
    hit.updateTotalDamage();
    if (!right) {
      player.sendMessage("I can't deal any damage...");
      return;
    }
    if (run.unleashed || ctx.stage(player) !== STAGE.RAGE) return;
    // A killing hit counts in full: the recording's rat, 199 of its 200 hitpoints gone, adds 36 more (tick 554).
    run.rage = (run.rage ?? 0) + hit.getTotalDamage();
    S.setVarbit(player, VARBIT.RAGE_DAMAGE, run.rage);
    drawBar(run);
    if (run.rage < RAGE_FULL) return;
    run.unleashed = true;
    S.play(run, unleash(run));
  }

  /** The room pays no combat experience for its monsters. */
  function blocksExperience(run, skill) {
    if (run.room !== ROOM.rage || run.rewarding) return false;
    const name = typeof skill?.getName === "function" ? skill.getName().toUpperCase() : "";
    const target = run.player.getCombat().getTarget?.();
    return COMBAT_SKILLS.has(name) && S.metaOf(target)?.kind === "anger";
  }

  function killed(run, meta) {
    if (run.unleashed || ctx.stage(run.player) !== STAGE.RAGE) return;
    spawn(run, ...SUCCESSOR.get(meta.id));
  }

  /** The bar is full: "Arrrgghhh!", a burst at everything in the room, and what it showed the player. */
  function* unleash(run) {
    run.script.transitioning = true; // the full bar can no longer trigger another burst
    const { player } = run;
    yield 1;
    S.hold(run);
    player.getCombat().reset();
    S.setVarbit(player, VARBIT.RAGE_SPECIAL, 1);
    player.performGraphic(new Graphic(SPECIAL.graphic));
    player.forceChat("Arrrgghhh!");
    player.performAnimation(new Animation(SPECIAL.anim));
    S.sound(player, SOUND.RELEASE);
    hideBar(player);
    run.barShown = false;
    yield 9;
    for (const tile of BURST) burst(run, S.Scenes.tileFor(player, [...tile, 0]));
    for (const [npc, meta] of [...run.monsters]) {
      if (meta.kind !== "anger" || npc.getHitpoints() <= 0) continue;
      const land = burst(run, Projectile.centreOf(npc));
      S.Scenes.later(run.scene, Projectile.ticksToLand(land), () => strike(run, npc, meta));
    }
    yield 5;
    ctx.setStage(player, STAGE.RAGE_DONE);
    run.script.transitioning = false;
    ctx.oweCutscene(player, true);
    S.setVarbit(player, VARBIT.RAGE_FLAMES_OUT, 1);
    run.rewarding = true;
    player.getSkillManager().addExperiences(Skill.ATTACK, ATTACK_XP);
    run.rewarding = false;
    yield 5;
    yield S.me(run, "Wow! How did I do that? There's something truly mental about this place!", HEAD.SHOCKED_LONG);
    yield* flashback(run);
  }

  /** One of the burst's shots; returns the client cycle it lands on. */
  function burst(run, to) {
    const from = run.player.getLocation();
    const end = 115 + Projectile.flightDistance(from, to) * 5;
    new Projectile(from, to, null, SPECIAL.projectile, 51, end, 43, 31, run.player.getPrivateArea?.() ?? null).sendProjectile();
    return end;
  }

  function strike(run, npc, meta) {
    if (!run.monsters.has(npc) || npc.getHitpoints() <= 0) return;
    S.areaSound(HIT_SOUND.get(meta.id), npc.getLocation(), run.player);
    npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(npc.getHitpoints(), HitMask.RED)]);
  }

  // ==========================================================================
  // Tolna leaves home
  // ==========================================================================

  function* flashback(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.varrock);
    yield S.REGION_READY;
    const launa = S.actor(run, NPC.LAUNA_YOUNG, [3248, 3396], { face: [3258, 3396] });
    const tolna = S.actor(run, NPC.TOLNA_YOUNG, [3249, 3396], { face: [3239, 3396] });
    S.camera(run, [3257, 3392, 650], [3248, 3397, 25]);
    yield 1;
    S.fade(player, false);
    S.jingle(run, JINGLE.FLASHBACK);
    yield 1;
    S.Scenes.walk(tolna, [3250, 3397, 0]);
    S.Scenes.walk(tolna, [3250, 3398, 0]);
    S.Scenes.later(run.scene, 2, () => tolna && S.Scenes.face(tolna, [3248, 3396]));
    yield 1;
    yield S.say(run, launa, "Launa", "Where are you going?", HEAD.NEUTRAL);
    yield S.say(run, tolna, "Tolna", "I can't live with your rules any more, Mother.", HEAD.NEUTRAL, "I can't live with your rules any longer, Mother.");
    yield S.say(run, tolna, "Tolna", "I'm tired of working hard for very little money. There's great wealth that's mine for the taking!", HEAD.NEUTRAL_LONG);
    yield S.say(run, launa, "Launa", "But why? We're surviving perfectly fine on what we're earning.", HEAD.ASKING_LONG);
    yield S.say(run, tolna, "Tolna", "I'm tired of your pathetic outlook. Good bye.", HEAD.NEUTRAL);
    for (const [x, y] of [[3246, 3402], [3243, 3404], [3243, 3414]]) S.Scenes.walk(tolna, [x, y, 0]);
    yield 3;
    yield (resume) => {
      S.say(run, launa, "Launa", "Tolna?", HEAD.SAD)(resume);
      if (launa) S.Scenes.face(launa, SON_GONE);
    };
    yield S.say(run, launa, "Launa", "TOLNA !!!", HEAD.SHOCKED);
    ctx.oweCutscene(player, false);
    yield* S.filmOut(run, ROOM.rage, { at: [3028, 5230, 0] });
    prepare(run);
  }

  /** The tunnel behind the flames. */
  function takeTunnel(player) {
    const run = S.runOf(player);
    if (!run || S.busy(run) || ctx.stage(player) < STAGE.RAGE_DONE) return;
    if (ctx.owesCutscene(player)) S.play(run, flashback(run));
    else ctx.fear.intro(run);
  }

  /** The run is over: nothing of the room's goes up the rope. */
  function left(player) {
    returnWeapon(player);
    hideBar(player);
  }

  return { intro, resume, useRack, takeTunnel, hitQueued, killed, blocksExperience, returnWeapon, left };
}

module.exports = createRageRoom;
module.exports.WEAPON_IDS = WEAPON_IDS;
