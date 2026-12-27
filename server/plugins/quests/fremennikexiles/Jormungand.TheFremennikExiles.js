/**
 * The Jormungand's specials in his prison (stage 110), as recorded in
 * `D:/rsprox-database/leagues-v/rsprox-1768-rev227.txt` (lines 72250-75320; Leagues V, so
 * the fight's choreography, text, animations and sounds are used and its damage is not):
 *
 * - Glare (`jormungand_gaze` 8515 at tick 4263): the screen glow starts (clientscript
 *   `screen_glow_start` 3128, sound `surok_teleport` 3537), the red gaze line lands and Brundt
 *   shouts overhead and in the chatbox as an npc_say line. Three ticks on the glow ends
 *   (`screen_glow_end` 3129): turned away it says the green avoid line; facing him it drains
 *   and hits, as it did at ticks 4328-4331. The Wiki's walkthrough gives the numbers: "players
 *   will take up to 50 damage and have their stats drained by 20" (its infobox: max hit "50+
 *   (Gaze attack)"), so the hit is rolled up to 50 (from 1: ours) and each stat the recording
 *   lowered drops by 20. The recording's own drop (13 to 26 per stat) and 42 hit are Leagues'.
 * - Bind (`jormungand_stun` 8514, projectile `jormungand_entomb_proj` 1742 at ticks 4303 and
 *   4363): the stone closes on the player (`human_jormungand_stun` 8503, `frem_exiles_entomb`
 *   4207) and Brundt shouts. Clicks to walk or attack struggle (`human_jormungand_*` poses,
 *   `frem_exiles_entomb_struggle` 4200); the fifth frees them ("You manage to escape from the
 *   stone!", 8507 + spotanim 1743). After 12 ticks in the stone it explodes on them
 *   ("The stone around you violently explodes!"): the walkthrough's "dealing over 40 damage",
 *   and the infobox's max hit "50+ (Bind attack)", so 41 to 50 (the ceiling is ours); the
 *   recording's 29 is Leagues'.
 * - The specials take his attack slots, every 5 ticks from 4253: glare at 4263, bind at 4303,
 *   glare at 4328 and bind at 4363, so the first special is 10 ticks into the fight, then every
 *   40, 25 and 35 ticks. Brundt's two shout sets and the [Fremennik name] substitution are the
 *   page's `island-of-stone-the-jormungand-in-combat-with-the-jormungand` variant (C6zHQ6/DLVETM).
 * - The entomb counter is varbit 9486 (`jormungand_entomb_walktrigger`): 1 while he is thrown,
 *   +1 per struggle, 0 once escaped, and left at its last value by an explosion (the recording
 *   holds 4 after the first one until the next bind sets it to 1).
 *
 * The Basilisk Sentinel's stone (plugins/npcs/basilisks/Stone.Basilisks.js) is the same bind:
 * its ticks, poses, sounds and explosion are these ones, for another mob's messages. This unit
 * is the Jormungand's own, so his projectile, cast line and varbit are said here.
 */

/** His attack cycle, and the ticks from the fight's first swing to the first special. */
const FIRST_SPECIAL_TICKS = 10;
const SPECIAL_GAPS = [40, 25, 35];
const SPECIAL_TICKS = 5;
/** The glow lasts from the gaze to its answer, three ticks by the recording (4263 -> 4266, 4328 -> 4331). */
const GAZE_RESOLVE_TICKS = 3;
const PROJECTILE_TICKS = 3;
const HELD_TICKS = 12;
const STRUGGLES = 5;
const ENTOMB_VARBIT = 9486;
const SCRIPT_GLOW_START = 3128;
const SCRIPT_GLOW_END = 3129;
const GLOW_COLOUR = 15730696;
const GLOW_TARGET = (303 << 16) | 1;
const GLOW_START = [GLOW_COLOUR, GLOW_TARGET, 0, 90, 255, 0];
const GLOW_END = [GLOW_COLOUR, GLOW_TARGET, 5, 65, 255, 0];
/** `jormungand_entomb_proj`: cycles 38 to 94, angle 2, progress 0, heights 62 and 31 as recorded. */
const ENTOMB_PROJECTILE = { id: 1742, start: 38, end: 94, angle: 2, progress: 0, startHeight: 62 / 4, endHeight: 31 / 4 };
/** The gaze's hit: "up to 50 damage" (walkthrough); the floor of 1 is ours. */
const GAZE_DAMAGE = [1, 50];
/** The stone's hit: "over 40 damage" (walkthrough), to the infobox's "50+" max (the ceiling of 50 is ours). */
const EXPLOSION_DAMAGE = [41, 50];
/** "have their stats drained by 20" (walkthrough); a stat stops at 0. */
const GAZE_DRAIN = 20;
/** Stats the gaze took in the recording (attack, strength, defence, ranged, prayer, magic, agility). */
const GAZED_STATS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "PRAYER", "MAGIC", "AGILITY"];
const ANIM = {
  gaze: 8515,
  bind: 8514,
  stun: 8503,
  poses: [8504, 8504, 8504, 8505, 8505],
  freed: 8507,
};
const GRAPHIC_FREED = 1743;
const SOUND = { gaze: 3537, dodge: 1629, bindCast: [4206, 36], bind: 4207, struggle: 4200, freed: [977, 3], explode: [4205, 3] };
const MESSAGE = {
  gazes: "<col=ef1020>The Jormungand gazes upon you!</col>",
  avoids: "<col=06600c>You avoid the gaze of the Jormungand!</col>",
  drains: "<col=ef1020>The gaze of the Jormungand drains you!</col>",
  entombed: "<col=ef1020>The Jormungand entombs you in stone!</col>",
  struggle: "You feel the stone break slightly as you try to move.",
  escaped: "<col=06600c>You manage to escape from the stone!</col>",
  explodes: "<col=ef1020>The stone around you violently explodes!</col>",
};
/** Clicks that would walk or attack: a struggle, as the Sentinel's stone counts them. */
const MOVES = new Set([
  "move", "pathfind", "npc_option", "object_option", "world_entity_option", "player_option", "ground_item_action",
  "item_on_npc", "item_on_player", "item_on_object", "item_on_ground",
  "spell_on_npc", "spell_on_player", "spell_on_object", "spell_on_ground",
]);
const COMBAT_VARIANT = "island-of-stone-the-jormungand-in-combat-with-the-jormungand";

/**
 * @param {object} api
 * @param {object} quest callbacks into the quest plugin
 * @param {(player) => boolean} quest.inFight whether the player is in the Jormungand fight now
 * @param {(player) => any} quest.brundt the prison Brundt
 * @param {(npc, player, text) => void} quest.say an overhead + npc_say line from an NPC
 * @param {(player) => string} quest.fremennikName the player's Fremennik name
 * @param {object} quest.Scenes the quest's scene factory
 * @param {() => object} quest.loadVariants the quest page's variants
 */
module.exports = function createJormungand(api, quest) {
  const { Animation, CountdownTask, Graphic, HitDamage, HitMask, Location, Misc, Projectile, Skill, TaskManager } = api.core;
  const { inFight, brundt, say, fremennikName, Scenes, loadVariants } = quest;
  /** Player -> { step, stones: WeakMap }. */
  const fights = new WeakMap();

  const now = () => api.core.World.getProcessCycle?.() ?? 0;
  const animate = (mobile, id) => mobile?.performAnimation?.(new Animation(id));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  const setEntomb = (player, value) => player.getPacketSender().sendVarbit(ENTOMB_VARBIT, value);

  /** Brundt's lines for one special, with the player's Fremennik name said (the page's C6zHQ6/DLVETM sets). */
  function shout(player, binding) {
    const variant = loadVariants()?.[COMBAT_VARIANT] ?? [];
    const condition = variant.find((step) => step?.id === (binding ? "DLVETM" : "C6zHQ6"));
    const options = condition?.steps?.[0]?.options ?? [];
    const line = options[Math.floor(Math.random() * options.length)]?.steps?.[0]?.text;
    if (typeof line !== "string") return;
    say(brundt(player), player, line.split("[Fremennik name]").join(fremennikName(player)));
  }

  /** Whether the player's facing points away from the Jormungand: the tile he is turned to
   * (or, failing that, his compass heading) against the way to him. The faced tile first,
   * because the compass heading follows the combat target while he is fighting. */
  function facingAway(player, jorm) {
    const from = player.getLocation?.();
    const to = Projectile.centreOf(jorm);
    if (!from || !to) return false;
    const faced = player.getPositionToFace?.();
    const heading = faced ? { x: faced.getX() - from.getX(), y: faced.getY() - from.getY() } : player.getFacingDirection?.();
    if (!heading) return false;
    const hx = heading.getX ? heading.getX() : heading.x;
    const hy = heading.getY ? heading.getY() : heading.y;
    return hx * (to.getX() - from.getX()) + hy * (to.getY() - from.getY()) < 0;
  }

  /** The gaze's drain: 20 from each stat the recording lowered. */
  function drain(player) {
    const skills = player.getSkillManager();
    for (const name of GAZED_STATS) {
      const skill = Skill[name];
      if (!skill) continue;
      skills.setCurrentLevelCombat?.(skill, Math.max(0, skills.getCurrentLevel(skill) - GAZE_DRAIN));
    }
  }

  function hurt(player, amount) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED).markAttack()]);
  }

  /** Both still fighting: the player is in this fight, and neither he nor the Jormungand is dead or dying. */
  const alive = (mobile) => (mobile?.getHitpoints?.() ?? 0) > 0;
  function live(player, jorm, fight) {
    return fights.get(player) === fight && inFight(player) && !!jorm?.isRegistered?.() && alive(jorm) && alive(player);
  }

  /**
   * The glare: warn, then answer three ticks on by the way the player is facing (ticks 4263/4266, 4328/4331). The
   * glow always ends; the answer only comes if the fight is still on, so a Jormungand killed meanwhile glares no more.
   */
  function glare(player, jorm, fight) {
    const sender = player.getPacketSender();
    animate(jorm, ANIM.gaze);
    sound(player, SOUND.gaze);
    sender.sendClientScript(SCRIPT_GLOW_START, ...GLOW_START);
    player.sendMessage(MESSAGE.gazes);
    shout(player, false);
    Scenes.later(player, GAZE_RESOLVE_TICKS, () => {
      sender.sendClientScript(SCRIPT_GLOW_END, ...GLOW_END);
      if (!live(player, jorm, fight)) return;
      if (facingAway(player, jorm)) {
        player.sendMessage(MESSAGE.avoids);
        sound(player, SOUND.dodge, 5);
        return;
      }
      player.sendMessage(MESSAGE.drains);
      drain(player);
      hurt(player, Misc.randomInclusive(GAZE_DAMAGE[0], GAZE_DAMAGE[1]));
    });
  }

  /** The row along the middle of the north edge of his footprint: the recorded projectile source. */
  function entombSource(jorm) {
    const at = jorm.getLocation();
    const middle = (Math.max(1, jorm.getSize()) - 1) >> 1;
    return new Location(at.getX() + middle, at.getY() + Math.max(1, jorm.getSize()) - 1, at.getZ());
  }

  /** One player's stone: the struggle count and clock, until he is out or the fight is over. */
  function holdStone(player, jorm, fight) {
    const stone = { struggles: 0, ticks: 0, last: -1, held: false, hold: null, gone: false };
    fight.stones.set(player, stone);
    const pose = () => animate(player, ANIM.poses[Math.min(stone.struggles, ANIM.poses.length - 1)]);
    const release = (escaped) => {
      stone.gone = true;
      if (fight.stones.get(player) === stone) fight.stones.delete(player);
      const movement = player.getMovementQueue();
      if (stone.held && movement.getBlockMovementGeneration() === stone.hold) movement.setBlockMovement(false);
      if (escaped) setEntomb(player, 0);
    };
    const breakOpen = (message, escaped, [id, delay]) => {
      release(escaped);
      player.sendMessage(message);
      animate(player, ANIM.freed);
      player.performGraphic(new Graphic(GRAPHIC_FREED));
      sound(player, id, delay);
    };
    const explode = () => {
      breakOpen(MESSAGE.explodes, false, SOUND.explode);
      hurt(player, Misc.randomInclusive(EXPLOSION_DAMAGE[0], EXPLOSION_DAMAGE[1]));
    };
    const step = () => {
      if (stone.gone) return;
      if (!live(player, jorm, fight)) {
        release(false);
        if (fights.get(player) === fight) fights.delete(player);
        return;
      }
      TaskManager.submit(new CountdownTask(player, 1, step));
      // The stone's twelfth tick from its closing: it explodes.
      if (++stone.ticks >= HELD_TICKS) return explode();
      pose();
    };

    /** A click to get away: at most one counts each tick (ticks 4367-4371). The fifth frees them. */
    stone.struggle = () => {
      if (!stone.held || stone.gone || stone.last === now()) return false;
      stone.last = now();
      if (++stone.struggles >= STRUGGLES) {
        breakOpen(MESSAGE.escaped, true, SOUND.freed);
        return true;
      }
      setEntomb(player, stone.struggles + 1);
      player.sendMessage(MESSAGE.struggle);
      sound(player, SOUND.struggle);
      pose();
      return false;
    };
    stone.release = () => release(false);
    stone.isHeld = () => stone.held && !stone.gone;

    Scenes.later(player, PROJECTILE_TICKS, () => {
      if (stone.gone || !live(player, jorm, fight)) return;
      stone.held = true;
      stone.last = now(); // The stone closes this tick: the first struggle is the next one's.
      const movement = player.getMovementQueue();
      movement.setBlockMovement(true).reset();
      stone.hold = movement.getBlockMovementGeneration();
      player.getCombat().reset();
      setEntomb(player, 1);
      player.sendMessage(MESSAGE.entombed);
      animate(player, ANIM.stun);
      sound(player, SOUND.bind);
      shout(player, true);
      TaskManager.submit(new CountdownTask(player, 1, step));
    });
    return stone;
  }

  /** The bind: his cast and the slow stone projectile (ticks 4303-4306, 4363-4366). */
  function bind(player, jorm, fight) {
    animate(jorm, ANIM.bind);
    sound(player, SOUND.bindCast[0], SOUND.bindCast[1]);
    new Projectile(entombSource(jorm), player.getLocation().clone(), player, ENTOMB_PROJECTILE.id,
      ENTOMB_PROJECTILE.start, ENTOMB_PROJECTILE.end, ENTOMB_PROJECTILE.startHeight, ENTOMB_PROJECTILE.endHeight,
      player.getPrivateArea?.() ?? null)
      .withSource(jorm).withAngle(ENTOMB_PROJECTILE.angle).withProgress(ENTOMB_PROJECTILE.progress).sendProjectile();
    return holdStone(player, jorm, fight);
  }

  /** His next special, on the recorded gaps; the special takes his attack slot (a full cycle away). */
  function schedule(player, jorm, fight, ticks) {
    Scenes.later(player, ticks, () => {
      if (fights.get(player) !== fight) return; // an older chain, superseded: let it die
      if (!live(player, jorm, fight)) {
        if (fights.get(player) === fight) fights.delete(player);
        return;
      }
      if (fight.step % 2 === 0) glare(player, jorm, fight);
      else bind(player, jorm, fight);
      jorm.getCombat().setAttackDelay(SPECIAL_TICKS);
      fight.step++;
      schedule(player, jorm, fight, SPECIAL_GAPS[(fight.step - 1) % SPECIAL_GAPS.length]);
    });
  }

  /** Starts his specials for this fight, once: the first hit of the fight, or re-entering it. */
  function begin(player, jorm) {
    if (!player || !jorm?.isRegistered?.() || !inFight(player)) return;
    if (fights.has(player)) return;
    const fight = { step: 0, stones: new WeakMap() };
    fights.set(player, fight);
    schedule(player, jorm, fight, FIRST_SPECIAL_TICKS);
  }

  /** Ends the specials and lets go of any stone (death, logout, leaving the fight). */
  function end(player) {
    const fight = fights.get(player);
    if (!fight) return;
    fights.delete(player);
    fight.stones.get(player)?.release?.();
  }

  /** "player:world-input": a click to walk or attack in the stone is a struggle. */
  function struggleInStone(input) {
    const stone = fights.get(input.player)?.stones.get(input.player);
    if (!stone?.isHeld() || !MOVES.has(input.packet?.type)) return;
    if (!stone.struggle()) input.handled = true;
  }

  /** Nor does auto-retaliate attack from inside the stone. */
  function refuseAttackInStone(event) {
    if (fights.get(event.attacker)?.stones.get(event.attacker)?.isHeld()) event.allow = false;
  }

  return { begin, end, glare, bind, struggleInStone, refuseAttackInStone, _test: { facingAway } };
};
