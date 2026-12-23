/**
 * Sins of the Father, the Vanstrom Klause fight: his attacks, the three specials, the change at the
 * end of phase one, the lightning and the weapon rule. RSProx captures local 1140, 102, 1637,
 * 100913 and 101499 (stage 130); the OSRS Wiki for what no capture shows (max hits, Protect from
 * Magic halving phase one and doing nothing in phase two, only the Blisterwood flail hurting him,
 * specials never twice running).
 *
 * Ours (not determinable from the captures): the specials' order is random with the first after 4-6
 * attacks and then every 8-11; a blood blow heals him a third of the damage it deals (the Wiki's
 * "a portion"; the five captures total 104 healed against 328 dealt); one attack in five is a
 * shadow blow that drains 1 + 5% of an Attack level not already below its base (102 and 101499 lose
 * 8 and 4 once in a fight; it never stacks); the blood orb's boost is half again and lasts until he walks
 * into an orb or the phase ends; the bloodveld bursts beside the player; its acid is only its
 * message; the acid pool hurts 3-6 a tick while stood on; each lightning wave is 19 random tiles
 * doing 20-40; the darkness hits whoever is beside him a tick after the shout.
 */
const BOSS_NAME = "Vanstrom Klause";
const VANSTROM_FIGHT_ID = 9569;
const VANSTROM_BETWEEN_ID = 9570;
const VANSTROM_ENRAGE_ID = 9571;
const BLOODVELD_ID = 9573;
const FLAIL_ID = 24699;
const BLOOD_ORB_ID = 38015;
const BURST_ORB_ID = 29733;
const ACID_POOL_ID = 37991;
const VARBIT_MULTIWAY = 4605;
const SCRIPT_DARKEN = 3128;
const SCRIPT_LIGHTEN = 3129;
const DARKEN_COLOUR = 1184274;
const HPBAR_HUD = (303 << 16) | 1;

const RED = "<col=e00a19>";
const GREEN = "<col=06600c>";

const ATTACK_TICKS = { 1: 5, 2: 4 };
const ATTACK_RANGE = { 1: 6, 2: 25 };
const HIT_DELAY = 3;
const MAX_HIT = 24;
const BOOST = 1.5;
const HEAL_PORTION = 3; // a third of the damage dealt
const PHASE_TWO_HIT = [1, 10];
const PHASE_TWO_HITPOINTS = 200;
const SHADOW_CHANCE = 1 / 5;
const HEAL_SPLAT = { mine: 6, others: 6 };
const DAMAGE_SPLAT = { mine: 16, others: 17 };
const FIRST_SPECIAL = [4, 6];
const NEXT_SPECIAL = [8, 11];
const SPECIALS = ["bloodveld", "darkness", "orb"];

const DARKNESS_DAMAGE = [35, 49];
const ORB_TILES = [[3570, 3362], [3570, 3354]];
const ORB_DAMAGE = [26, 43];
const ORB_ON_VANSTROM = 18;
const BLOODVELD_ENDS = [3351, 3365];
const BLOODVELD_DAMAGE = [36, 44];
const ACID_TICKS = 27;
const POOL_DAMAGE = [3, 6];
const LIGHTNING_TILES = 19;
const LIGHTNING_X = [3565, 3574];
const LIGHTNING_Y = [3350, 3366];
const LIGHTNING_EVERY = 4;
const LIGHTNING_DELAY = 3;
const LIGHTNING_DAMAGE = [20, 40];
const GFX_WARNING = 1446;
const GFX_STRIKE = 1794;
const APPEAR_TILE = [3568, 3358, 0];

const SEQ_ATTACK = 8704;
const SEQ_CAST = 8722;

module.exports = function createSinsVanstrom(api, { cutscenes, advance, stageOf, STAGE }) {
  const {
    Animation, ChatType, CombatMethod, CombatType, Equipment, Graphic, HitDamage, HitMask, PendingHit, PrayerHandler, Skill,
  } = api.core;

  const fights = new WeakMap(); // player -> fight
  const byNpc = new WeakMap(); // npc -> fight

  const random = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation(new Animation(id, delay));
  const graphic = (mobile, id, delay = 0, height = 0) => mobile?.performGraphic(Graphic.delayed(id, delay, height));
  const tileGraphic = (fight, [x, y], id, delay = 0, height = 0) =>
    fight.player.getPacketSender().sendGraphic(Graphic.delayed(id, delay, height), fight.cut.tile([x, y, 0]));
  const hurt = (player, damage) => player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markAttack()]);
  const source = (fight, mobile) => fight.cut.scene.area.toSource(mobile.getLocation());
  const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

  /** Over his head and in the chatbox, as live sends what he shouts. */
  function shout(fight, line) {
    fight.npc.forceChat(line);
    fight.player.getPacketSender().sendTypedMessage(ChatType.NPC_SAY, `${BOSS_NAME}|${line}`); // "name|line"
  }

  function fightOf(player) {
    const fight = fights.get(player);
    return fight && !fight.over ? fight : null;
  }

  /** Runs in `ticks`, unless the fight is over by then. */
  function later(fight, ticks, run) {
    fight.cut.later(ticks, () => {
      if (fights.get(fight.player) === fight && !fight.over) run();
    });
  }

  function start(cut, npc, { firstAttack = 0, onKill }) {
    const { player } = cut;
    stop(player);
    const fight = {
      cut, player, npc, onKill, over: false, phase: 1, between: false, ticks: 0,
      attacks: 0, nextSpecial: random(FIRST_SPECIAL), lastSpecial: null,
      boost: false, orb: null, bloodveld: null, pools: [], shown: npc.getHitpoints(),
    };
    fights.set(player, fight);
    byNpc.set(npc, fight);
    const onEnd = cut.onEnd;
    cut.onEnd = (logout) => {
      stop(player, logout);
      onEnd?.(logout);
    };
    player.getPacketSender().sendVarbit(VARBIT_MULTIWAY, 1);
    api.emitCustomEvent("boss-hud:show", {
      player, npcId: VANSTROM_FIGHT_ID, current: npc.getHitpoints(), maximum: npc.getMaxHitpoints(),
    });
    npc.getCombat().setAttackDelay(firstAttack);
    npc.getCombat().attack(player);
    later(fight, 1, () => tick(fight));
  }

  function stop(player, logout = false) {
    const fight = fights.get(player);
    if (!fight) return;
    fights.delete(player);
    fight.over = true;
    byNpc.delete(fight.npc);
    if (logout) return;
    api.emitCustomEvent("boss-hud:hide", { player });
    player.getPacketSender().sendVarbit(VARBIT_MULTIWAY, 0);
  }

  function tick(fight) {
    fight.ticks++;
    const { player, npc } = fight;
    if (npc.getHitpoints() !== fight.shown) {
      fight.shown = npc.getHitpoints();
      api.emitCustomEvent("boss-hud:update", { player, current: fight.shown });
    }
    if (player.getHitpoints() > 0) {
      tickOrb(fight);
      tickBloodveld(fight);
      tickPools(fight);
    }
    later(fight, 1, () => tick(fight));
  }

  // ---------------------------------------------------------------- his attacks

  class VanstromCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
      this.blow = null;
    }

    type() {
      return CombatType.MAGIC;
    }

    attackSpeed() {
      return ATTACK_TICKS[byNpc.get(this.npc)?.phase ?? 1];
    }

    attackDistance() {
      return ATTACK_RANGE[byNpc.get(this.npc)?.phase ?? 1];
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      this.blow = null;
      const fight = byNpc.get(npc);
      if (!fight || fight.between || fight.player !== target) return;
      if (fight.phase === 2) {
        this.blow = "storm";
        animate(npc, SEQ_ATTACK);
        sound(target, 4402);
        sound(target, [4436, 4349, 4342, 4363, 4370, 4405][random([0, 5])], 85);
        graphic(target, 1786, 85, 124);
        return;
      }
      if (fight.attacks >= fight.nextSpecial) {
        special(fight);
        return;
      }
      fight.attacks++;
      this.blow = Math.random() < SHADOW_CHANCE ? "shadow" : "blood";
      animate(npc, SEQ_ATTACK);
      if (this.blow === "shadow") {
        sound(target, 4390);
        sound(target, 178);
        sound(target, 175, 75);
        graphic(target, 383, 85);
      } else {
        sound(target, 4415, 10);
        sound(target, 106);
        sound(target, 102, 85);
        graphic(target, 377, 85);
      }
      animate(target, 1156, 75);
    }

    hits(npc, target) {
      const fight = byNpc.get(npc);
      const blow = this.blow;
      if (!fight || !blow) return [];
      const hit = new PendingHit(npc, target, this, {
        delay: HIT_DELAY, bypassProtectionPrayer: true, rollAccuracy: blow !== "storm",
      });
      if (blow === "storm") {
        hit.setTotalDamage(random(PHASE_TWO_HIT));
        return [hit];
      }
      const max = Math.floor(MAX_HIT * (fight.boost ? BOOST : 1));
      const rolled = hit.isAccurate() ? random([0, max]) : 0;
      const prayed = PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MAGIC);
      hit.setTotalDamage(prayed ? Math.floor(rolled / 2) : rolled);
      later(fight, HIT_DELAY, () => landed(fight, blow, rolled, hit.getTotalDamage()));
      return [hit];
    }
  }

  /** A blood blow heals him a portion of what it deals; a shadow blow lowers the player's Attack. */
  function landed(fight, blow, rolled, dealt) {
    const { npc, player } = fight;
    if (fight.phase !== 1 || fight.between || rolled <= 0) return;
    if (blow === "blood") {
      const healed = Math.floor(dealt / HEAL_PORTION);
      if (healed <= 0) return;
      npc.heal(healed);
      npc.showHitsplat(healed, HEAL_SPLAT);
      return;
    }
    const skills = player.getSkillManager();
    const current = skills.getCurrentLevel(Skill.ATTACK);
    if (current < skills.getMaxLevel(Skill.ATTACK)) return; // already lowered
    skills.setCurrentLevel(Skill.ATTACK, Math.max(0, current - 1 - Math.floor(current / 20)));
  }

  // ---------------------------------------------------------------- the specials

  function special(fight) {
    const choices = SPECIALS.filter((name) => name !== fight.lastSpecial);
    const name = choices[random([0, choices.length - 1])];
    fight.attacks = 0;
    fight.nextSpecial = random(NEXT_SPECIAL);
    cast(fight, name);
  }

  function cast(fight, name) {
    fight.lastSpecial = name;
    animate(fight.npc, SEQ_CAST);
    ({ bloodveld: summonBloodveld, darkness: castDarkness, orb: summonOrb })[name](fight);
  }

  /** Whoever is still beside him a tick after the shout is consumed. */
  function castDarkness(fight) {
    const { player, npc } = fight;
    const sender = player.getPacketSender();
    shout(fight, "Stare into darkness!");
    sound(player, 4412);
    player.sendMessage(`${RED}Darkness emanates from Vanstrom!</col>`);
    sender.sendClientScript(SCRIPT_DARKEN, DARKEN_COLOUR, HPBAR_HUD, 0, 60, 255, 0);
    let beside = false;
    later(fight, 1, () => {
      beside = distance(player.getLocation(), npc.getLocation()) <= 1;
    });
    later(fight, 2, () => {
      sender.sendClientScript(SCRIPT_LIGHTEN, DARKEN_COLOUR, HPBAR_HUD, 5, 55, 255, 0);
      if (!beside) {
        player.sendMessage(`${GREEN}You manage to avoid the darkness.</col>`);
        return;
      }
      animate(player, 1156);
      sound(player, 4441);
      sound(player, 4401);
      player.sendMessage(`${RED}You are consumed by the darkness!</col>`);
      hurt(player, random(DARKNESS_DAMAGE));
    });
  }

  function summonOrb(fight) {
    const { player } = fight;
    fight.orbTaken = false;
    shout(fight, "Blood will be my strength!");
    sound(player, 4445);
    later(fight, 2, () => {
      removeOrb(fight);
      const [x, y] = ORB_TILES[random([0, 1])];
      player.sendMessage(`${RED}Vanstrom summons a magical blood orb!</col>`);
      sound(player, 4424);
      fight.orb = { tile: [x, y], loc: fight.cut.loc({ id: BLOOD_ORB_ID, x, y }), takenByVanstrom: false };
    });
    later(fight, 8, () => {
      player.sendMessage("The blood orb increases the damage of Vanstrom's magic attacks.");
      fight.boost = fight.phase === 1 && !fight.orbTaken;
    });
  }

  function removeOrb(fight) {
    if (!fight.orb) return;
    api.core.ObjectManager.deregister(fight.orb.loc, true);
    fight.orb = null;
  }

  /** The orb bursts on whoever steps next to it; Vanstrom walking into it ends its boost. */
  function tickOrb(fight) {
    const orb = fight.orb;
    if (!orb) return;
    const { player, npc } = fight;
    const at = fight.cut.tile([orb.tile[0], orb.tile[1], 0]);
    const onPlayer = distance(player.getLocation(), at) <= 1;
    const onVanstrom = distance(npc.getLocation(), at) <= 1;
    if (!onPlayer && !onVanstrom) return;
    removeOrb(fight);
    const [x, y] = orb.tile;
    fight.cut.loc({ id: BURST_ORB_ID, x, y });
    tileGraphic(fight, orb.tile, 1791, 0, 120);
    sound(player, 4376);
    if (onPlayer) {
      player.sendMessage(`${RED}You're badly hurt by the exploding blood orb!</col>`);
      hurt(player, random(ORB_DAMAGE));
      return;
    }
    npc.showHitsplat(ORB_ON_VANSTROM, DAMAGE_SPLAT);
    npc.setHitpoints(Math.max(1, npc.getHitpoints() - ORB_ON_VANSTROM));
    fight.boost = false;
    fight.orbTaken = true;
  }

  /** From whichever end of the hall the player is not at. */
  function summonBloodveld(fight) {
    const { player } = fight;
    shout(fight, "My pets will feast on your corpse!");
    sound(player, 4365);
    later(fight, 2, () => {
      removeBloodveld(fight);
      const [south, north] = BLOODVELD_ENDS;
      const y = source(fight, player).getY() >= APPEAR_TILE[1] ? south : north;
      player.sendMessage(`${RED}Vanstrom summons a bloodveld!</col>`);
      const npc = fight.cut.actor(BLOODVELD_ID, [3572, y, 0], null);
      if (!npc) return;
      graphic(npc, 1792);
      animate(npc, 8651);
      sound(player, 312);
      sound(player, 4449);
      fight.bloodveld = { npc, age: 0, dying: false };
    });
  }

  function removeBloodveld(fight) {
    if (!fight.bloodveld) return;
    fight.cut.removeActor(fight.bloodveld.npc);
    fight.bloodveld = null;
  }

  /** It walks to the player and bursts beside them (1140 t22741-22744). */
  function tickBloodveld(fight) {
    const veld = fight.bloodveld;
    if (!veld || veld.dying) return;
    const { player } = fight;
    veld.age++;
    if (veld.age < 2) return;
    if (distance(veld.npc.getLocation(), player.getLocation()) > 1) {
      veld.npc.getMovementQueue().reset();
      fight.cut.walk(veld.npc, player.getLocation().clone());
      return;
    }
    veld.dying = true;
    veld.npc.getMovementQueue().reset();
    animate(veld.npc, 8651);
    const at = source(fight, veld.npc);
    tileGraphic(fight, [at.getX(), at.getY()], 1790, 22);
    sound(player, 314);
    sound(player, 4393);
    later(fight, 1, () => {
      player.sendMessage(`${RED}The bloodveld explodes, coating your armour in corrosive acid!</col>`);
      hurt(player, random(BLOODVELD_DAMAGE));
      removeBloodveld(fight);
      later(fight, ACID_TICKS, () => player.sendMessage(`${GREEN}You feel the effects of the acid wear off.</col>`));
    });
  }

  /** Shot down first, it leaves its acid on the floor. */
  function bloodveldKilled(fight, npc) {
    const veld = fight.bloodveld;
    veld.dying = true;
    npc.setUntargetable?.(true);
    npc.getMovementQueue().reset();
    fight.player.getCombat().reset();
    animate(npc, 1553);
    later(fight, 2, () => {
      const at = source(fight, npc);
      removeBloodveld(fight);
      fight.cut.loc({ id: ACID_POOL_ID, x: at.getX(), y: at.getY() });
      fight.pools.push([at.getX(), at.getY()]);
    });
  }

  function tickPools(fight) {
    if (!fight.pools.length) return;
    const at = source(fight, fight.player);
    if (fight.pools.some(([x, y]) => x === at.getX() && y === at.getY())) hurt(fight.player, random(POOL_DAMAGE));
  }

  // ---------------------------------------------------------------- phase two

  /** He cannot die in phase one: he goes, comes back at the stairs and takes 200 hitpoints (1140 t22859-22875). */
  function secondPhase(fight) {
    const { npc, player } = fight;
    fight.phase = 2;
    fight.between = true;
    fight.boost = false;
    removeOrb(fight);
    removeBloodveld(fight);
    npc.setHitpoints(1);
    npc.getCombat().getHitQueue().clearIncoming();
    npc.getCombat().getHitQueue().clear();
    npc.getCombat().reset();
    player.getCombat().reset();
    npc.getMovementQueue().reset().setBlockMovement(true);
    npc.setUntargetable?.(true);
    shout(fight, "Ha! Did you think you could beat me that easily?");
    animate(npc, 8744);
    npc.setNpcTransformationId(VANSTROM_BETWEEN_ID);
    sound(player, 4394);
    later(fight, 4, () => sound(player, 4374));
    later(fight, 8, () => {
      npc.moveTo(fight.cut.tile(APPEAR_TILE));
      animate(npc, 8745);
      sound(player, 4358);
    });
    later(fight, 11, () => {
      shout(fight, "See if you can survive this!");
      graphic(npc, 1793);
      animate(npc, SEQ_CAST);
      sound(player, 4430);
      sound(player, 3887);
    });
    later(fight, 13, () => {
      npc.setNpcTransformationId(VANSTROM_ENRAGE_ID);
      npc.setHitpoints(PHASE_TWO_HITPOINTS);
      npc.showHitsplat(PHASE_TWO_HITPOINTS, HEAL_SPLAT);
      npc.setUntargetable?.(false);
      fight.shown = PHASE_TWO_HITPOINTS;
      api.emitCustomEvent("boss-hud:show", {
        player, npcId: VANSTROM_ENRAGE_ID, current: PHASE_TWO_HITPOINTS, maximum: PHASE_TWO_HITPOINTS,
      });
    });
    later(fight, 16, () => {
      fight.between = false;
      npc.getCombat().setAttackDelay(0);
      npc.getCombat().attack(player);
    });
    later(fight, 17, () => lightning(fight));
  }

  /** Warnings on random tiles, the strikes three ticks later; a wave every four ticks. */
  function lightning(fight) {
    const tiles = new Map();
    while (tiles.size < LIGHTNING_TILES) {
      const tile = [random(LIGHTNING_X), random(LIGHTNING_Y)];
      tiles.set(tile.join(), tile);
    }
    fight.wave = [...tiles.values()];
    for (const tile of fight.wave) tileGraphic(fight, tile, GFX_WARNING);
    const struck = fight.wave;
    later(fight, LIGHTNING_DELAY, () => {
      for (const tile of struck) tileGraphic(fight, tile, GFX_STRIKE);
      const at = source(fight, fight.player);
      if (struck.some(([x, y]) => x === at.getX() && y === at.getY())) hurt(fight.player, random(LIGHTNING_DAMAGE));
    });
    later(fight, LIGHTNING_EVERY, () => lightning(fight));
  }

  // ---------------------------------------------------------------- damage and death

  /** Only the Blisterwood flail hurts him (101499 t12073: a halberd's hits are all 0). */
  function onlyTheFlail(event) {
    const { attacker, target, damage } = event;
    if (!attacker?.isPlayer?.() || !target?.isNpc?.() || !damage) return;
    const fight = byNpc.get(target);
    if (!fight) return;
    const weapon = attacker.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.();
    if (weapon !== FLAIL_ID || fight.between) damage.setDamage(0);
  }

  function beforeDeath(event) {
    const { npc } = event;
    const owner = npc?.getOwner?.();
    const fight = owner ? fightOf(owner) : null;
    if (!fight) return;
    if (fight.bloodveld?.npc === npc) {
      event.preventDeath = true;
      if (!fight.bloodveld.dying) bloodveldKilled(fight, npc);
      return;
    }
    if (fight.npc !== npc) return;
    event.preventDeath = true;
    if (fight.between) {
      npc.setHitpoints(1);
      return;
    }
    if (fight.phase === 1) {
      secondPhase(fight);
      return;
    }
    killed(fight);
  }

  /** 132 on the killing tick, with no death animation; the kill counts even if the player is dying too. */
  function killed(fight) {
    const { player, npc } = fight;
    npc.setHitpoints(1);
    npc.setUntargetable?.(true);
    npc.getCombat().reset();
    if (stageOf(player) < STAGE.VANSTROM_DEAD) advance(player, STAGE.VANSTROM_DEAD);
    stop(player);
    if (player.getHitpoints() <= 0) return;
    // Nothing already on its way may kill the player in the scene that follows.
    player.getCombat().getHitQueue().clearIncoming();
    player.getCombat().getHitQueue().clear();
    fight.onKill();
  }

  /** The pet bloodveld only walks and bursts. */
  class BloodveldCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackDistance() {
      return 1;
    }

    playsOwnAttackSound() {
      return true;
    }

    start() {}

    hits() {
      return [];
    }
  }

  api.onCombatHitDamage(onlyTheFlail);
  api.onNpcBeforeDeath(beforeDeath);
  api.registerNpcCombatMethodProvider([VANSTROM_FIGHT_ID, VANSTROM_ENRAGE_ID], VanstromCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([BLOODVELD_ID], BloodveldCombat, { singleton: false });

  return { start };
};
