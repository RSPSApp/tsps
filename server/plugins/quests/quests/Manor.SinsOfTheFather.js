/**
 * Sins of the Father, Crombwick Manor: the confrontation with Damien Leucurte, his fight and his
 * death, all in one private copy of the manor (RSProx captures local 101499 and 1140 ticks
 * 20618-20789; the other three agree). Tiles are source tiles; ticks count from the Continue before
 * them. The fires he casts are Fires.SinsOfTheFather.js.
 *
 * Ours (not captured): the confrontation shut early or a logout comes back outside Slepe church, where
 * Veliaf starts it again; teleports are allowed once the fight starts, and walking off the manor's
 * upper floor, dying or logging out ends the copy; he poisons as often as other poisonous NPCs and
 * casts at Veliaf on one magic attack in six.
 */
const STAGE = require("./Stages.SinsOfTheFather");

const SCENE_NAME = "damien";
const COPY = { instance: { sourceChunk: [459, 413], size: 13 }, bounds: [[3700, 3740, 3344, 3376, 1]] };
const PLAYER_START = [3726, 3357, 1];
const PLAYER_END = [3720, 3357, 1];
const SLEPE_VELIAF = [3729, 3317, 0];

const DAMIEN_TILE = [3718, 3357, 1];
const VELIAF_TILE = [3727, 3357, 1];
const VELIAF_FIGHT_TILE = [3718, 3358, 1];
const CROMBWICK_TILE = [3718, 3360, 1];
const BIG_FIRE_TILE = [3722, 3357, 1];
const STAIRS_DOWN_ID = 32646;
const STAIRS_BOTTOM = [3725, 3352, 0]; // the real map (100913)
/** Live swaps the stool and the other loc here for an invisible one: Damien is reached across them. */
const CLEARED_TILES = [[3719, 3357, 1], [3718, 3358, 1]];
const VELIAF_ENTRY = [[3726, 3357, 1], [3725, 3357, 1], [3724, 3357, 1], [3723, 3357, 1], [3722, 3357, 1],
  [3721, 3357, 1], [3721, 3358, 1], [3720, 3358, 1]];

const VELIAF_SCENE_ID = 9527;
const VELIAF_BATTLE_ID = 9528;
const VELIAF_DONE_ID = 9529;
const CROMBWICK_ID = 9565;
const DAMIEN_WEAK_ID = 9562;
const DAMIEN_STRONG_ID = 9563;
const DAMIEN_FIGHT_ID = 9564;

const INVISIBLE_LOC_ID = 29733;
const FIRE_WALL_NOOP_ID = 37994; // myq5_damien_fire_noop
const FIRE_WALL_ID = 37995; // myq5_damien_fire

const CONFRONT_VARIANT = "a-vyre-ry-noble-disguise-going-back-to-slepe-confronting-damien";
const DEATH_VARIANT = "a-vyre-ry-noble-disguise-going-back-to-slepe-death-of-damien";
const AFTER_VARIANT = "a-vyre-ry-noble-disguise-going-back-to-slepe-talking-to-veliaf-2";
const SUMMONS_FIRE_AS = "That is true for all of us!";
const TURNS_HOSTILE_AS = /^Come on then!/;

const SONG_CONFRONT = 561;
const SONG_ASSAULT = 678; // Vampyre Assault
const SONG_AFTER = 557;
const SOUND_SUMMON = 148;
const SOUND_SUMMON_RING = 160;
const SOUND_FIRE = 2596;
const SOUND_CAST = 183;
const SOUND_SPELL_HIT = 185;
const SOUND_CROMBWICK_HIT = 513;
const SOUND_CROMBWICK_DEATH = 512;
const SOUND_RANGED = 2696;
const SOUND_DAMIEN_DEATH = 882;
const SOUND_SCENTED = 2663;

const SEQ_SUMMON_FIRE = 728;
const SEQ_MAGIC = 1978;
const SEQ_RANGED = 7554;
const SEQ_BLOCK = 425;
const SEQ_DEATH = 836;
const SEQ_VELIAF_ATTACK = 8010;
const SEQ_VELIAF_BLOCK = 8017;
const GFX_SPELL_HIT = 1789;
const GFX_RANGED = 237;
const PROJECTILE_SPELL = 1787;
const PROJECTILE_CROMBWICK = 1788;
const PROJECTILE_RANGED = 231;
const SPLAT_BIG = { mine: 17, others: 17 };
const SCRIPT_CAMERA_ANGLE = 143;

const ATTACK_SPEED = 5;
const ATTACK_RANGE = 12;
const MAX_HIT = 20;
const POISON_SEVERITY = 20; // first poison hit 4
const AT_VELIAF_CHANCE = 1 / 6;
const DEATH_TICKS = 2;

const SCENTED_ITEMS = [24676, 24678]; // the double item box's top and legs

module.exports = function createSinsManor(api, { cutscenes, stageOf, advance, play, fires, scent }) {
  const { Animation, CombatMethod, CombatType, Graphic, Location, ObjectManager, PendingHit, Projectile } = api.core;

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const animate = (mobile, id) => mobile?.performAnimation(new Animation(id));
  const spellHit = (mobile, delay = 0) => mobile?.performGraphic(Graphic.delayed(GFX_SPELL_HIT, delay, 124));
  const cameraAngle = (player) => player.getPacketSender().sendClientScript(SCRIPT_CAMERA_ANGLE, 180, 1536);
  const distance = (a, b) => Math.max(1, Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())));

  /** Heights are the packet's (four times the projectile's own units). */
  function projectile(from, to, id, start, end, startHeight, endHeight, angle, progress) {
    new Projectile(from.getLocation().clone(), to.getLocation().clone(), to, id, start, end,
      startHeight / 4, endHeight / 4, from.getPrivateArea()).withAngle(angle).withProgress(progress).sendProjectile();
  }

  /** "The player and Veliaf go off to confront Damien." */
  function confront(event) {
    const { player } = event;
    event.handled = true;
    const cut = cutscenes.start(player, {
      name: SCENE_NAME,
      exit: SLEPE_VELIAF,
      speakers: (speaker, text) => {
        if (speaker === "Damien Leucurte") return TURNS_HOSTILE_AS.test(text) ? DAMIEN_STRONG_ID : DAMIEN_WEAK_ID;
        if (speaker === "Veliaf Hurtz") return cut.data.dead ? VELIAF_DONE_ID : VELIAF_SCENE_ID;
        return speaker === "Lord Crombwick" ? CROMBWICK_ID : null;
      },
    });
    cut.onEnd = () => fires.stop(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    cut.blackout({ box: false });
    cut.hold();
    cut.later(2, () => cut.state(true, { song: SONG_CONFRONT }));
    cut.later(3, () => openManor(cut));
    cut.later(4, () => cut.camera([3725, 3357, 520], [3718, 3357, 100]));
    cut.later(5, () => {
      cut.fadeIn({ alpha: 200 });
      cut.walkPlayer(PLAYER_END, 7);
      if (cut.data.veliaf) cut.walk(cut.data.veliaf, ...VELIAF_ENTRY);
    });
    cut.later(14, () => {
      play(player, DAMIEN_WEAK_ID, CONFRONT_VARIANT);
      cut.watch(() => cut.leave({ to: SLEPE_VELIAF }));
    });
  }

  function openManor(cut) {
    cut.open({
      instance: COPY.instance, bounds: COPY.bounds, at: PLAYER_START,
      rules: { canTeleport: () => (cut.released ? null : false) },
    });
    for (const [x, y, z] of CLEARED_TILES) {
      const loc = cut.scene.area?.getTemplateObject?.(cut.tile([x, y, z]), 10);
      if (loc) ObjectManager.deregister(loc, true);
      cut.loc({ id: INVISIBLE_LOC_ID, x, y, z });
    }
    cameraAngle(cut.player);
    cut.data.veliaf = cut.actor(VELIAF_SCENE_ID, VELIAF_TILE, [3720, 3357]);
    cut.data.crombwick = cut.actor(CROMBWICK_ID, CROMBWICK_TILE, [3718, 3350]);
    cut.data.damien = cut.actor(DAMIEN_WEAK_ID, DAMIEN_TILE, [3725, 3357]);
  }

  function sceneLine(event) {
    const cut = event.player && sceneOf(event.player);
    if (!cut || event.text !== SUMMONS_FIRE_AS) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      animate(cut.data.damien, SEQ_SUMMON_FIRE);
    };
  }

  /** "Damien summons fire at the doorway." */
  function summonFire(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 8, () => {
      sound(player, SOUND_SUMMON);
      cut.later(2, () => {
        cut.camera([3719, 3358, 600], [3722, 3357, 10]);
        sound(player, SOUND_SUMMON_RING);
      });
      cut.later(3, () => {
        const [x, y, z] = BIG_FIRE_TILE;
        cut.data.fireWall = cut.loc({ id: FIRE_WALL_NOOP_ID, x, y, z });
        sound(player, SOUND_FIRE);
      });
      cut.later(7, () => cut.camera([3722, 3354, 400], [3716, 3361, 10]));
    });
  }

  /** "Damien kills Lord Crombwick with a magic spell." */
  function killCrombwick(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 11, () => {
      const { damien, crombwick } = cut.data;
      cut.later(1, () => {
        animate(damien, SEQ_MAGIC);
        sound(player, SOUND_CAST);
        if (damien && crombwick) projectile(damien, crombwick, PROJECTILE_SPELL, 51, 90, 172, 124, 16, 64);
      });
      cut.later(4, () => {
        crombwick?.showHitsplat(30, SPLAT_BIG);
        spellHit(crombwick);
        animate(crombwick, SEQ_BLOCK);
        if (damien && crombwick) projectile(crombwick, damien, PROJECTILE_CROMBWICK, 21, 60, 124, 124, 16, 32);
        sound(player, SOUND_SPELL_HIT);
        sound(player, SOUND_CROMBWICK_HIT);
      });
      cut.later(5, () => {
        animate(crombwick, SEQ_DEATH);
        sound(player, SOUND_CROMBWICK_DEATH);
      });
      cut.later(6, () => {
        damien?.setNpcTransformationId(DAMIEN_STRONG_ID);
        spellHit(damien);
        sound(player, SOUND_SPELL_HIT);
      });
      cut.later(7, () => { if (crombwick) cut.removeActor(crombwick); });
      cut.later(9, () => cut.camera([3714, 3357, 500], [3721, 3357, 0]));
    });
  }

  /** "Damien attacks the player and Veliaf." */
  function attack(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut) return;
    event.handled = true;
    cut.beat(event, 4, () => {
      cut.later(1, () => {
        player.getPacketSender().sendSong(SONG_ASSAULT);
        cameraAngle(player);
      });
      cut.later(2, () => {
        cut.data.veliaf?.setNpcTransformationId(VELIAF_BATTLE_ID);
        // The fighter is a new actor on the same tile, as a transform keeps the old combat stats.
        if (cut.data.damien) cut.removeActor(cut.data.damien);
        cut.data.damien = cut.actor(DAMIEN_FIGHT_ID, DAMIEN_TILE, [3725, 3357]);
      });
      cut.later(3, () => {
        if (cut.data.fireWall) ObjectManager.deregister(cut.data.fireWall, true);
        const [x, y, z] = BIG_FIRE_TILE;
        cut.data.fireWall = cut.loc({ id: FIRE_WALL_ID, x, y, z });
      });
      cut.later(4, () => startFight(cut));
    });
  }

  function startFight(cut) {
    const { player } = cut;
    const { damien, veliaf } = cut.data;
    if (stageOf(player) < STAGE.DAMIEN_FIGHT) advance(player, STAGE.DAMIEN_FIGHT);
    cut.release();
    if (veliaf) cut.walk(veliaf, [3719, 3358, 1], VELIAF_FIGHT_TILE);
    if (!damien) return;
    fires.start(player, damien, {
      area: cut.scene?.area ?? null,
      tile: (x, y, z) => cut.tile([x, y, z]),
      avoid: [VELIAF_FIGHT_TILE, BIG_FIRE_TILE],
    });
    damien.getCombat().setAttackDelay(1);
    damien.getCombat().attack(player);
  }

  // ---------------------------------------------------------------------------
  // The fight (1140 ticks 20673-20760): a fire, a spell or a shot every five ticks
  // ---------------------------------------------------------------------------

  const attacks = new WeakMap(); // npc -> { style, landing, skip }

  function stateOf(npc) {
    let state = attacks.get(npc);
    if (!state) attacks.set(npc, state = { style: null, landing: 0, skip: false });
    return state;
  }

  class DamienCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
    }

    type() {
      return stateOf(this.npc).style ?? CombatType.MAGIC;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    attackDistance() {
      return ATTACK_RANGE;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      const state = stateOf(npc);
      const veliaf = sceneOf(target)?.data.veliaf ?? null;
      state.skip = false;
      if (fires.attackTurn(target)) {
        state.skip = true;
        sound(target, SOUND_SUMMON);
        sound(target, SOUND_SUMMON_RING, 30);
        animate(veliaf, SEQ_VELIAF_ATTACK);
        return;
      }
      state.style = Math.random() < 0.5 ? CombatType.MAGIC : CombatType.RANGED;
      const atVeliaf = state.style === CombatType.MAGIC && veliaf && Math.random() < AT_VELIAF_CHANCE;
      const victim = atVeliaf ? veliaf : target;
      const range = distance(npc.getLocation(), victim.getLocation());
      state.skip = atVeliaf === true;
      if (state.style === CombatType.RANGED) {
        state.landing = 32 + 5 * range;
        animate(npc, SEQ_RANGED);
        npc.performGraphic(Graphic.atHeight(GFX_RANGED, 96));
        sound(target, SOUND_RANGED);
        projectile(npc, victim, PROJECTILE_RANGED, 32, state.landing, 163, 146, 15, 11);
      } else {
        state.landing = 56 + 10 * range;
        animate(npc, SEQ_MAGIC);
        sound(target, SOUND_CAST);
        sound(target, SOUND_SPELL_HIT, state.landing);
        projectile(npc, victim, PROJECTILE_SPELL, 51, state.landing, 172, 124, 16, 64);
        spellHit(victim, state.landing);
      }
      if (atVeliaf) veliaf.performAnimation(new Animation(SEQ_VELIAF_BLOCK, state.landing));
      else animate(veliaf, SEQ_VELIAF_ATTACK);
    }

    hits(npc, target) {
      const state = stateOf(npc);
      if (state.skip) return [];
      const hit = new PendingHit(npc, target, this, Projectile.ticksToLand(state.landing));
      hit.setTotalDamage(Math.min(MAX_HIT, hit.getTotalDamage()));
      return [hit];
    }

    finished() {
      stateOf(this.npc).style = null;
    }
  }

  function poison(request) {
    if (request.attacker?.getId?.() === DAMIEN_FIGHT_ID) request.severity = POISON_SEVERITY;
  }

  // ---------------------------------------------------------------------------
  // His death (1140 ticks 20760-20771)
  // ---------------------------------------------------------------------------

  function dying(event) {
    const { npc } = event;
    if (npc?.getId?.() !== DAMIEN_FIGHT_ID) return;
    const player = npc.getOwner?.();
    const cut = player ? sceneOf(player) : null;
    if (!cut || cut.data.damien !== npc || cut.data.dead) return;
    event.animateAtOnce = true;
    cut.data.dead = true;
    sound(player, SOUND_DAMIEN_DEATH);
    // On the player, not the cut: the kill counts even if they leave in these two ticks.
    cutscenes.Scenes.later(player, DEATH_TICKS, () => afterDeath(player, cut));
  }

  function afterDeath(player, cut) {
    if (stageOf(player) < STAGE.DAMIEN_DONE) advance(player, STAGE.DAMIEN_DONE);
    scent(player);
    fires.stop(player);
    if (sceneOf(player) !== cut) return;
    const { damien, veliaf, fireWall } = cut.data;
    if (fireWall) ObjectManager.deregister(fireWall, true);
    if (damien) cut.removeActor(damien);
    if (veliaf) {
      cut.removeActor(veliaf);
      cut.data.veliaf = cut.actor(VELIAF_DONE_ID, VELIAF_FIGHT_TILE, [3720, 3358]);
    }
    sound(player, SOUND_SCENTED);
    player.getPacketSender().sendSong(SONG_AFTER);
    play(player, VELIAF_DONE_ID, DEATH_VARIANT);
  }

  /** "As Damien dies, you use his blood to scent your disguise.", then Veliaf speaks up. */
  function scentedBox(event) {
    const { player } = event;
    event.box = { items: SCENTED_ITEMS };
    event.after = () => sceneOf(player)?.later(1, () => {
      if (!cutscenes.Scenes.chatOpen(player)) play(player, VELIAF_DONE_ID, AFTER_VARIANT);
    });
  }

  /** The stairs out: the generic climb knows no link inside a copy, so this takes the real one. */
  function climbOut(request) {
    const { player } = request;
    if (request.objectId !== STAIRS_DOWN_ID || !sceneOf(player)) return;
    request.handled = true;
    cutscenes.end(player);
    player.moveTo(new Location(...STAIRS_BOTTOM));
  }

  const ACTIONS = {
    OieoC2: confront,
    dJ_TIP: summonFire,
    z4QIm_: killCrombwick,
    oKCkn5: attack,
    "3dLkuB": scentedBox,
  };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", sceneLine);
  api.onCustomEvent("combat:npc-poison", poison);
  api.onCustomEvent("ladders:climb", climbOut);
  api.onNpcBeforeDeath(dying);
  api.registerNpcCombatMethodProvider([DAMIEN_FIGHT_ID], DamienCombat, { singleton: false });
};
