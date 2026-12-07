/**
 * The five undead goblin high priests' fights, in Land of the Goblins and Hopespear's Will.
 *
 * rsprox captures 1702 (rev 226, ticks 4846-5628) and 1694 (rev 226, ticks 1922-2206):
 *  - a priest rises with seq 9311, spotanim 2056 and sound 5333, first attacks 10 ticks later
 *    and then every 4;
 *  - claw 9300 (all five);
 *  - bone shard 9299 (Snailfeet, Strongbones): projectile 2050, splat on the next tick;
 *  - bolt 9306 (Mosschin, Redeyes, Strongbones): projectile 2055, splat two ticks later, or a splash;
 *  - curse 9301 (Redeyes, Strongbones): "You feel weakened." a tick later, with Attack, Strength
 *    and Defence each lowered by 1 + 5% of the current level (as the OSRS Wiki's Strongbones page);
 *  - Strongbones raises up to four skoblins (9304), which attack 8 ticks later and die with him;
 *  - the crypt is multi-combat (varbit 4605 stays set there), so they fight beside him.
 * Ours: how often each attack is picked (near the captured counts), that the curse rolls magic
 * accuracy, and that the four-skoblin limit counts the living ones.
 */
const SEQ = { rise: 9311, claw: 9300, shard: 9299, bolt: 9306, curse: 9301, summon: 9304 };
const GFX = { splash: 85, curseCast: 2051, cursed: 2052, summon: 2053, boltCast: 2054, rise: 2056 };
const SOUND = {
  splash: 227, rise: 5333, shardHit: 5335, cursed: 5336, shard: 5337, claw: 5341, summon: 5342,
  bolt: 5330, curse: 5331,
};
// Capture heights, cycles, angle and progress; both add 10 cycles a tile (as sent from 1 tile away).
const SHARD_PROJECTILE = { id: 2050, start: 26, startHeight: 27, endHeight: 30, angle: 20, progress: 0 };
const BOLT_PROJECTILE = { id: 2055, start: 59, startHeight: 21, endHeight: 21, angle: 5, progress: 11 };
const SPLASH_HEIGHT = 124;
const CURSE_SPLASH_DELAY = 45;
const CURSED_DELAY = 15;
const CYCLES_PER_TICK = 30;

const PRIEST_RISE_TICKS = 10;
const SKOBLIN_RISE_TICKS = 8;
const CURSE_CHANCE = 1 / 10;
const SUMMON_CHANCE = 1 / 6;
const MAX_SKOBLINS = 4;
// Where the captures' skoblins rose, from Strongbones' tile.
const SKOBLIN_OFFSETS = [[-1, 0], [1, 0], [-1, -1], [1, -1], [0, -2], [1, -2]];
// The crypt room behind the gate (its walkable tiles): minX, maxX, minY, maxY.
const CRYPT = [3739, 3745, 4382, 4392];

function attach(api) {
  const {
    AccuracyFormulasDpsCalc, Animation, Area, Boundary, CombatMethod, CombatRange, CombatType, Graphic, Location,
    MagicCombatMethod, MeleeCombatMethod, NpcIdentifiers: N, PendingHit, Projectile, RegionManager,
    Skill,
  } = api.core;

  const PRIESTS = new Map([
    [N.SNOTHEAD, { styles: ["claw"] }],
    [N.SNAILFEET, { styles: ["claw", "shard"] }],
    [N.MOSSCHIN, { styles: ["claw", "bolt"] }],
    [N.REDEYES, { styles: ["claw", "bolt"], curses: true }],
    [N.STRONGBONES, { styles: ["claw", "shard", "bolt"], curses: true, summons: true }],
  ]);
  const melee = new MeleeCombatMethod();
  const casterReach = new MagicCombatMethod();

  /** owner -> the skoblins raised against them: { priest, npc }. */
  const raised = new WeakMap();

  function alive(npc) {
    return npc.isRegistered() && !npc.isDyingFunction() && npc.getHitpoints() > 0;
  }

  function engage(npc, player, ticks) {
    // A new NPC gets its area only after its first combat check, which would then treat the crypt
    // as single-combat and drop a skoblin's target while Strongbones holds the player.
    api.getAreaManager().process(npc);
    npc.getCombat().setAttackDelay(ticks);
    npc.getCombat().attack(player);
  }

  function showRising(npc, player) {
    npc.performAnimation(new Animation(SEQ.rise));
    npc.performGraphic(new Graphic(GFX.rise));
    player.getPacketSender().sendSound(SOUND.rise, 1, 0);
  }

  function skoblinsOf(priest) {
    const entries = raised.get(priest.getOwner()) ?? [];
    return entries.filter((entry) => entry.priest === priest && alive(entry.npc)).map((entry) => entry.npc);
  }

  function skoblinTile(priest, player) {
    const at = priest.getLocation();
    const taken = new Set([player.getLocation(), ...skoblinsOf(priest).map((npc) => npc.getLocation())]
      .map((tile) => `${tile.getX()},${tile.getY()}`));
    const free = SKOBLIN_OFFSETS
      .map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()))
      .filter((tile) => !taken.has(`${tile.getX()},${tile.getY()}`)
        && !RegionManager.blocked(tile, priest.getPrivateArea()));
    return free[Math.floor(Math.random() * free.length)] ?? null;
  }

  function raiseSkoblin(priest, player) {
    const tile = skoblinTile(priest, player);
    if (!tile) return;
    const npc = api.spawnNpc({
      id: N.SKOBLIN, x: tile.getX(), y: tile.getY(), z: tile.getZ(),
      wanderRadius: 0, owner: player, ownerOnly: true,
    });
    if (!npc) return;
    const entries = (raised.get(player) ?? []).filter((entry) => alive(entry.npc));
    raised.set(player, [...entries, { priest, npc }]);
    showRising(npc, player);
    engage(npc, player, SKOBLIN_RISE_TICKS);
  }

  function choose(npc, target) {
    const priest = PRIESTS.get(npc.getId());
    if (priest.summons && skoblinsOf(npc).length < MAX_SKOBLINS && Math.random() < SUMMON_CHANCE) return "summon";
    if (priest.curses && Math.random() < CURSE_CHANCE) return "curse";
    const inReach = CombatRange.canReach(npc, melee, target);
    const styles = priest.styles.filter((style) => style !== "claw" || inReach);
    return styles[Math.floor(Math.random() * styles.length)] ?? "claw";
  }

  function fire(npc, target, shot) {
    const distance = Projectile.flightDistance(npc.getLocation(), target.getLocation(), target);
    const end = shot.start + distance * 10;
    Projectile.createProjectile(npc, target, shot.id, shot.start, end, shot.startHeight, shot.endHeight)
      .withSource(null)
      .withAngle(shot.angle)
      .withProgress(shot.progress)
      .sendProjectile();
    return end;
  }

  function splash(target, delay) {
    target.performGraphic(Graphic.atHeight(GFX.splash, SPLASH_HEIGHT, delay));
    target.getPacketSender().sendSound(SOUND.splash, 1, delay);
  }

  function weaken(player) {
    player.sendMessage("You feel weakened.");
    player.performGraphic(Graphic.delayed(GFX.cursed, CURSED_DELAY));
    player.getPacketSender().sendSound(SOUND.cursed, 1, CURSED_DELAY);
    const skills = player.getSkillManager();
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) {
      skills.decreaseCurrentLevel(skill, 1 + Math.floor(skills.getCurrentLevel(skill) * 0.05), 0);
    }
  }

  function castCurse(npc, player) {
    npc.performGraphic(new Graphic(GFX.curseCast));
    if (!AccuracyFormulasDpsCalc.rollAccuracy(npc, player, CombatType.MAGIC)) {
      splash(player, CURSE_SPLASH_DELAY);
      return;
    }
    api.getTaskManager().submit(new api.core.CountdownTask(player, 1, () => {
      if (player.getHitpoints() > 0 && alive(npc)) weaken(player);
    }));
  }

  /** One attack: `provide` makes a new instance for each, and start() picks what it is. */
  class HighPriestCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.caster = PRIESTS.get(npc?.getId?.())?.styles.length > 1;
      this.attack = null;
    }

    type() {
      if (this.attack === "claw" || !this.caster) return CombatType.MELEE;
      return this.attack === "shard" ? CombatType.RANGED : CombatType.MAGIC;
    }

    attackDistance(npc) {
      return this.caster && this.attack !== "claw" ? casterReach.attackDistance(npc) : 1;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      this.attack = choose(npc, target);
      npc.performAnimation(new Animation(SEQ[this.attack]));
      target.getPacketSender().sendSound(SOUND[this.attack], 1, 0);
    }

    hits(npc, target) {
      switch (this.attack) {
        case "shard": {
          const end = fire(npc, target, SHARD_PROJECTILE);
          target.getPacketSender().sendSound(SOUND.shardHit, 1, end);
          return [new PendingHit(npc, target, this, Math.max(1, Math.floor(end / CYCLES_PER_TICK)))];
        }
        case "bolt": {
          npc.performGraphic(new Graphic(GFX.boltCast));
          const end = fire(npc, target, BOLT_PROJECTILE);
          const hit = new PendingHit(npc, target, this, Math.max(1, Math.floor(end / CYCLES_PER_TICK)));
          if (!hit.isAccurate()) {
            hit.withoutHitsplat();
            splash(target, end);
          }
          return [hit];
        }
        case "curse":
          castCurse(npc, target);
          return [];
        case "summon":
          npc.performGraphic(new Graphic(GFX.summon));
          raiseSkoblin(npc, target);
          return [];
        default:
          return [new PendingHit(npc, target, this)];
      }
    }
  }

  /** A priest just spawned beside its grave: the rising effects, then it fights its caller. */
  function rise({ player, npc }) {
    if (!PRIESTS.has(npc.getId())) return;
    showRising(npc, player);
    engage(npc, player, PRIEST_RISE_TICKS);
  }

  /** Strongbones' skoblins fall with him (1702 tick 5624), through their own death. */
  function skoblinsFall({ npc }) {
    if (npc.getId() !== N.STRONGBONES || !npc.getOwner()) return;
    for (const skoblin of skoblinsOf(npc)) skoblin.appendDeath();
  }

  /** The skoblins go with the player they were raised against. */
  function dismiss({ player }) {
    for (const { npc } of raised.get(player) ?? []) {
      if (npc.isRegistered()) api.removeNpc(npc);
    }
    raised.delete(player);
  }

  class GoblinTempleCrypt extends Area {
    getName() {
      return "Goblin Temple crypt";
    }

    isMulti() {
      return true;
    }
  }

  api.registerArea(new GoblinTempleCrypt([new Boundary(...CRYPT, 0)]));
  api.registerNpcCombatMethodProvider([...PRIESTS.keys()], HighPriestCombat, { singleton: false });
  api.onCustomEvent("high-priest:rise", rise);
  api.onNpcBeforeDeath(skoblinsFall);
  api.onPlayerLogout(dismiss);
  api.onCustomEvent("player:died", dismiss);
}

module.exports = { attach };
