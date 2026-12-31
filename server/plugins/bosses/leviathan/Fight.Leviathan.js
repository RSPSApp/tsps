const Common = require("./Common.Leviathan");
const Model = require("./Model.Leviathan");
const { Hazards } = require("./Hazards.Leviathan");
const Achievements = require('./Achievements.Leviathan');
const CameraShake = require('../../interface/CameraShake.plugin');

class Fight {
  constructor(session) {
    this.session = session; this.player = session.player; this.awakened = session.awakened;
    this.quest = session.quest === true; // Desert Treasure II's boss (Quest.Leviathan)
    session.awakened = false; // one orb, one attempt (Wiki: Awakener's orb)
    this.stats = Common.data[this.quest ? "questFight" : this.awakened ? "awakened" : "normal"];
    this.tick = 0; this.events = []; this.pendingDamage = new Set(); this.tier = Model.startTier(this.awakened); this.shots = 0; this.stuns = 0; this.volleyEpoch = 0;
    this.bites = 0;
    this.volleyEndsAt = 0; // the last tick of the roar that ends a volley
    this.woundCrossedAt = null; // a wound hit that also brought it down to its enrage
    this.stunnedUntil = 0; this.special = null; this.nextSpecial = Common.pick(["lightning", "smoke"]);
    this.enraged = false; this.landing = []; this.perfect = true; this.over = false; this.stopped = false;
    this.rewarded = false; this.nextAttack = this.stats.firstAttackTicks ?? Common.data.inferred.firstAttackTicks;
    this.startCycle = Common.core.World.getProcessCycle();
    this.hazards = new Hazards(this);
    Achievements.begin(this);
  }
  at(ticks, action) { this.events.push({ at: this.tick + Math.max(1, ticks), action }); }
  alive() { return !this.over && !this.stopped && !this.session.ended && this.session.fight === this && this.boss?.isRegistered() && this.boss.getHitpoints() > 0 && this.player.getHitpoints() > 0; }
  /** The fight task runs before the boss's queue: a hit due now must stop a new launch or bite. */
  lethalDamageDue() {
    const queue = this.boss?.getCombat?.()?.getHitQueue?.();
    return this.boss && queue && this.boss.getHitpoints() <= queue.getDueDamage(Common.core.World.getProcessCycle());
  }
  /** The same for a hit that will enrage it: no orb leaves on that tick (0 of 302, rsprox 100, 550, 555, 1750, 1751, 1754, 3285 and rsprox 243). */
  enrageHitDue() {
    const queue = this.boss?.getCombat?.()?.getHitQueue?.();
    return !this.enraged && !!queue && this.boss.getHitpoints() - queue.getDueDamage(Common.core.World.getProcessCycle()) <= this.enrageHitpoints();
  }
  volley() { return Model.volley(this.tier, this.quest); }
  start() {
    // The quest's boss has lain there since its lair loaded: it wakes without rising.
    const boss = this.session.restingBoss ?? this.session.spawn(Common.ids.npcs.boss, Common.data.arena.boss);
    if (!boss) { this.stopped = true; return; }
    this.boss = boss; boss.__leviathanFight = this; boss.__skipDefaultRespawn = true;
    this.facingOwner = null;
    boss.removeFlag('combat:keep-facing');
    boss.setFlag('combat:no-regen');
    boss.setFlag('combat:no-retaliate');
    boss.setMaxHitpoints(this.stats.hitpoints); boss.setHitpoints(this.stats.hitpoints);
    const stats = [...boss.getDefinition().getStats()];
    [stats[0], stats[1], stats[2], stats[3], stats[4]] = [this.stats.attack, this.stats.strength, this.stats.defence, this.stats.ranged, this.stats.magic];
    boss.setCombatOverride({ stats, maxHit: this.stats.orbMax.melee });
    boss.setStatDrainImmune(this.awakened);
    boss.setScriptedMovement(true); boss.getMovementQueue().setBlockMovement(true);
    // It faces the player as an entity at any distance (live never re-aims a tile per attack), and
    // turns to that entity one tick after spawning (rsprox 100, 550, 555, 1703, 1751, 1754, 788, 3285).
    boss.setFlag("interaction:keep");
    this.faceSpawn();
    this.at(1, () => { if (this.boss?.isRegistered()) this.boss.setMobileInteraction(this.player); });
    if (this.quest) return;
    Common.animate(boss, "spawn");
    Common.sound(this.player, "spawn");
    Achievements.observe(this);
    Common.api.emitCustomEvent("boss-hud:show", { player: this.player, npcId: Common.ids.npcs.boss, current: this.stats.hitpoints, maximum: this.stats.hitpoints });
  }
  /** Spawn facing: face_coord and matching spawnangle toward the player's tile (see Model.spawnFacing). */
  faceSpawn() {
    const dir = Model.spawnFacing(this.hazards.playerTile(), Common.data.arena.spawnFaceOrigin);
    const at = this.boss.getLocation(), reach = Common.data.arena.spawnFaceReach;
    this.boss.setFace(Common.core.Direction[dir.name]);
    this.boss.faceTile(new Common.core.Location(at.getX() + dir.dx * reach, at.getY() + dir.dy * reach, at.getZ()));
  }
  playerSector() { return Model.sector(this.hazards.playerTile(), Common.data.arena.centre); }
  /** Live's leviathan_sector varbit follows the player's tile throughout the encounter (Model.sector). */
  updateSector() {
    const sender = this.player.getPacketSender();
    const sector = this.playerSector();
    if (sender.getVarbit(Common.ids.varbits.sector) !== sector) sender.sendVarbit(Common.ids.varbits.sector, sector);
  }
  process() {
    if (this.stopped) return;
    this.tick++;
    const due = this.events.filter(e => e.at <= this.tick);
    this.events = this.events.filter(e => e.at > this.tick);
    for (const event of due) if (!this.stopped) event.action();
    // The sector follows the player for the whole visit, including the wait for the next boss.
    this.updateSector();
    if (!this.alive()) return;
    this.hazards.shove();
    Achievements.observe(this);
    if (this.enrageDue()) this.enterEnrage();
    // What is due on the boss lands after this, on its own turn: land() then enrages it on the hit's tick.
    const crossing = this.enrageHitDue();
    if (crossing) landings.set(this.player, this);
    this.hazards.process();
    if (this.enraged && this.tick >= this.nextEnrageDebris) {
      this.hazards.roar();
      this.nextEnrageDebris = this.tick + (this.stats.enrageDebrisTicks ?? 8);
    }
    Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: this.boss.getHitpoints() });
    if (this.stunnedUntil) {
      if (this.tick < this.stunnedUntil || this.woundInFlight()) return;
      this.stunnedUntil = 0;
      this.endStunPose();
      // Live sends no sequence reset on the tick a stun ends: the attack plays (rsprox 243:
      // 692->706 attacks with the volley animation, 1240->1254 alike). The old reset here also
      // swallowed the bite animation when the boss bit on that tick.
      this.nextAttack = this.tick;
      this.restartOrb = true;
      // It turns back to the player as an entity on that tick (rsprox 243: facing reset on the
      // stun message tick, facing player= on 706 and 1254), unless a tile-facing special owns it.
      if (this.special !== "lightning" && this.boss?.isRegistered?.()) this.facePlayer();
    }
    // What is due is cut as it lands (a front hit on the stunned boss to 10), so it may neither enrage nor kill:
    // land() then attacks after all.
    if (crossing || this.lethalDamageDue()) {
      this.heldAttack = this.tick;
      landings.set(this.player, this);
      return;
    }
    this.attack();
  }
  attack() {
    if (this.special || this.tick < this.nextAttack) return;
    // A bite is a chance at each attack opportunity while the player stands on a bite tile, not a
    // cadence: 34 of 354 pool-adjacent attacks across eleven named captures (nine public plus two ordinary-world) (normal 26/309, quest
    // 3/16, awakened 5/29), including 20 before the third roar and two at +6/+7 from the spawn
    // (rsprox 100, 550, 555, 1703, 1750, 1751, 1754, 788, 3285, and the two ordinary-world runs).
    // None of the 34 was off a bite tile; all 26 recorded normal bites occur with the player near
    // the pool. The next attack is four ticks later at any volley speed, enraged included.
    if (this.hazards.nearPool() && Common.biteCheck()) {
      if (!this.awakened) this.bites++;
      Common.animate(this.boss, "bite");
      this.restartOrb = true;
      this.session.biteTails?.();
      const amount = Common.random(0, this.stats.orbMax.melee);
      // The bite's damage lands the tick after the animation (rsprox 100, 550, 555, 1703,
      // 1750, 1751, 1754, 788, 3285: 17 of 17 normal, 3 of 3 quest, 4 of 5 awakened bites), and
      // the next attack is four ticks after the bite at any volley speed or enrage (13 of 13
      // normal, 3 of 3 quest, 3 of 3 awakened bites, normal enrage 4 of 4: 00100 +51->+55, +55->+59).
      if (this.awakened) this.at(this.stats.biteDelay ?? 1, () => {
        if (this.alive()) this.settle(() => Common.damage(this, Common.protectedFrom(this.player, "melee") ? 0 : amount));
      });
      else Common.biteDamage(this, amount, this.stats.biteDelay);
      this.nextAttack = this.tick + (this.stats.biteTicks ?? this.volley().interval);
      return;
    }
    const pattern = this.enraged
      ? { interval: this.stats.enrageInterval, styles: ["magic", "ranged"], flight: this.stats.enrageOrbFlight ?? 5 }
      : this.volley();
    this.orb(Common.pick(pattern.styles), pattern.flight);
    this.nextAttack = this.tick + pattern.interval;
    if (!this.enraged && ++this.shots >= pattern.shots) {
      this.shots = 0;
      const epoch = this.volleyEpoch;
      const current = () => this.alive() && this.volleyEpoch === epoch && !this.enraged && !this.stunnedUntil && !this.special;
      // On the tick the awakened boss enrages, its one set of rocks is the enrage's (rsprox 1751, tick 13093).
      const falls = () => current() && !(this.awakened && this.enrageDue());
      // rsprox 227 (00100, 01751, 01703): a looped one-tick volley ends with 10280 the tick after
      // its last orb and roars the tick after that; slower volleys roar one interval after the last.
      // The rocks, shake and rumble start with that 10280 and the damage comes with the roar (the quest's boss,
      // 1703 ticks 8515 and 8555; the awakened, 00100 and 01751, seven of seven; none seen of the ordinary).
      this.at(pattern.interval, () => { if (current()) this.volleyEndsAt = this.tick + (pattern.looped ? 1 : 0); });
      if (pattern.looped) this.at(pattern.interval, () => {
        if (!falls()) return;
        Common.animate(this.boss, "orbEnd");
        this.quake();
      });
      this.at(pattern.interval + (pattern.looped ? 1 : 0), () => {
        if (!(pattern.looped ? current() : falls())) return;
        this.roar(!pattern.looped); this.tier = Model.nextTier(this.tier, this.quest);
      });
      this.nextAttack += pattern.recoveryTicks;
    }
  }
  orb(style, flight) {
    if (!this.alive() || this.lethalDamageDue()) return;
    const interval = this.enraged ? this.stats.enrageInterval : this.volley().interval;
    // One-tick volleys loop from their second orb on and restart with 10278 after a bite or a stun
    // (rsprox 243: 1537, 1547, 1553, 1558 after bites; 706 after a stun).
    const startup = interval > 1 || !this.shots || this.restartOrb || this.quest && this.tick - this.lastOrb > 1;
    this.restartOrb = false;
    this.lastOrb = this.tick;
    // A volley's first orb follows an end/roar/special animation whose cache interrupt priority outranks
    // 10278 (4 against 2). Live starts the new sequence on that same tick, so this one request bypasses
    // only the cache arbitration; its LOW priority still lets a later wound or death animation replace it.
    Common.animate(this.boss, startup ? "orbStart" : "orbLoop", undefined, 0, startup);
    Common.projectile(this, style, flight, startup);
    Common.sound(this.player, `${style}Launch`);
    const epoch = this.volleyEpoch;
    if (interval > 1) this.at(1, () => {
      if (this.alive() && this.volleyEpoch === epoch && !this.stunnedUntil && !this.special) Common.animate(this.boss, "orb");
    });
    this.at(flight, () => {
      if (!this.alive()) return;
      const pierces = this.enraged && this.hazards.pathReady() && !this.hazards.inAura();
      this.settle(() => {
        const protectedFrom = Common.protectedFrom(this.player, style);
        const blocked = protectedFrom && !pierces;
        if (!blocked) {
          // Slot 2: the player's own shot of this tick keeps the first (rsprox 1703, 8526).
          this.player.performGraphicInSlot(2, Common.core.Graphic.atHeight(Common.ids.gfx[`${style}Impact`], Common.data.orbImpactHeight));
          Common.sound(this.player, `${style}Impact`);
        }
        // In enrage, the right prayer outside the pathfinder's aura only lets a share through
        // (rsprox 243 chips 5,5,4,4,4,1,3, ~1/4 of the roll; provisional share).
        let amount = Common.random(0, this.stats.orbMax[style]);
        if (protectedFrom) amount = pierces ? Math.floor(amount * (this.stats.enragePrayerShare ?? 0.25)) : 0;
        Common.damage(this, amount);
      });
    });
  }
  /**
   * What lands on the player this tick waits for their turn, after their clicks: a prayer switched on as an
   * orb lands blocks it (rsprox 1703, 12 of 12). The fight's own tick runs before those clicks.
   */
  settle(action) { this.landing.push(action); landings.set(this.player, this); }
  land() {
    const due = this.landing;
    this.landing = [];
    for (const action of due) if (this.alive()) action();
    // The enrage comes on the tick of the hit that starts it (302 of 311: rsprox 100, 550, 555, 1750, 1751, 1754,
    // 3285 and rsprox 243; a tick later in the other nine), but on the next after a wound hit (rsprox 243: 1257, 1258).
    if (this.alive() && this.enrageDue() && this.woundCrossedAt !== this.tick) this.enterEnrage();
    if (this.heldAttack === this.tick && this.alive() && !this.enraged && !this.enrageDue()) this.attack();
    this.player.getCombat().getHitQueue().landDueNow(Common.core.World.getProcessCycle());
  }
  roar(quakes = true) {
    if (!this.alive()) return;
    this.volleyEpoch++;
    Common.animate(this.boss, "roar");
    this.roarTick = this.tick;
    // rsprox 227: every roar sends 7043 (delay 5), the 1678 rumble (five loops) and a three-axis shake.
    Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
    if (quakes) this.quake();
  }
  /** What a roar shakes loose, after every volley (docs/leviathan-normal-evidence.md, Later roars); its damage follows a tick later. */
  quake() {
    this.quakeTick = this.tick;
    Common.sound(this.player, "roarRumble", 0, Common.data.sounds.roarRumbleLoops);
    const { slots, min, max, resetTicks } = Common.data.roar.cameraShake;
    for (const slot of slots) CameraShake.send(this.player.getPacketSender(), "combat", slot, Common.random(min, max), 0, 0);
    // Live stops each roar's shake five ticks later with cam_reset (rsprox 550 shakes 185/213 and
    // 264/281 reset at +5, 555 198/199, 1703 every shake 8387..8574 at +5); the client never decays it.
    Common.later(resetTicks, () => { if (this.player.isRegistered()) this.player.getPacketSender().sendCameraReset(); });
    this.at(1, () => { if (this.alive()) Common.damage(this, Common.random(...Common.data.damage.roarHit), false); });
    this.hazards.roar();
  }
  canStun() { return this.alive() && !this.enraged && !this.special && !(this.stunnedUntil > this.tick); }
  /**
   * A shadow spell's impact. rsprox 226/01703 (quest variant, normal world), every sample, with
   * 227/00100 (Leagues V awakened, corroboration only): the boss keeps attacking, "Your spell stuns
   * the Leviathan!" comes two ticks after the impact, and the next tick its animation is reset with
   * spotanim 2379; the stun's length counts from that reset.
   */
  queueStun() {
    if (this.stunQueued || !this.canStun()) return false;
    this.stunQueued = true;
    // Its back is opposite where the player cast, not where they stand as the stun takes hold: one of 35 main-game stuns
    // tells them apart, and its wound fits only the cast.
    this.stunSector = this.playerSector();
    this.at(Common.data.normalStun.messageTicks, () => {
      this.stunQueued = false;
      if (this.stun(this.stunSector)) Common.message(this.player, Common.data.normalStun.message);
    });
    return true;
  }
  /** Where a shot fired now would hit: the stunned boss's front (capped), or the wound on its back. */
  aim() {
    const stunned = this.stunnedUntil > this.tick;
    return { stunned, rear: stunned && Model.behind(this.stunSector, this.playerSector()) };
  }
  /** It does not wake while a shot at its wound is in the air: one of the main-game wounds landed the tick after the stun's last, and no attack came first. */
  woundInFlight() {
    // A hit on an NPC lands the tick after its delay.
    return !!this.woundShot && this.tick <= this.woundShot.tick + this.woundShot.hit.getDelay() + 1;
  }
  stun(sector = this.playerSector()) {
    if (!this.canStun()) return false;
    this.stunSector = sector;
    this.woundShot = null;
    this.stuns++;
    this.volleyEpoch++;
    if (this.volleyEndsAt > this.tick) this.volleyEndsAt = 0; // its roar is off with the volley
    // An active volley is cut with 10280 on the stun's message tick (rsprox 243: 9 of 11 stuns,
    // both two-tick and one-tick volleys; the other two followed a roar). The quest's recording
    // (1703) shows it only for its looped volleys.
    if (this.shots && (this.volley().looped || !this.quest)) Common.animate(this.boss, "orbEnd");
    this.restartOrb = true;
    // The stun message tick clears the boss's entity facing (rsprox 243: facing type=reset on
    // 692, 1254's stun 1240, 790, 1132); the stun-end tick restores facing player=.
    if (this.boss?.isRegistered?.()) {
      this.boss.setMobileInteraction(null);
      // A player's hit during the stun (live: rsprox 243 1240-1254, crossbow hits) does not
      // make the stunned boss turn to them: the reset holds until the stun ends. combat:keep-facing
      // stops the engine's auto-retaliation from re-aiming it at the attacker; removed at stun end.
      this.holdFacing('stun');
    }
    this.stunHealth = this.boss.getHitpoints();
    const { messageTicks, resetTicks } = Common.data.normalStun, reset = resetTicks - messageTicks;
    // The stun ends 13 ticks after the reset for the ordinary boss (rsprox 243: 692->706, 1240->1254)
    // and the quest's (226/01703 8475->8488, 8536->8549); the Wiki's 15 is not what live does.
    this.stunnedUntil = this.tick + reset + this.stats.stunTicks;
    const epoch = this.volleyEpoch;
    this.at(reset, () => {
      if (!this.alive() || this.volleyEpoch !== epoch || !(this.stunnedUntil > this.tick) || this.special) return;
      // rsprox 226/01703 ticks 8475/8536 (227/00100 8243/8269/8295/8321, Leagues V, corroboration
      // only): sequence reset, 2379 at delay 30, and the ready animation set to the stun idle (10294)
      // until the boss attacks again.
      this.boss.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
      this.boss.performGraphic(Common.graphic("stunImpact", Common.data.normalStun.graphicDelay));
      this.boss.setBaseAnimations({ idle: Common.ids.seqs.stunIdle });
      this.stunPose = true;
    });
    this.player.getCombat().setAttackDelay(0);
    return true;
  }
  /** The stun idle is cleared when the stun ends, however it ends (rsprox 226/01703 ticks 8488/8549; 227/00100 tick 8251, Leagues V, corroboration only). */
  endStunPose() {
    this.releaseFacing('stun');
    if (!this.stunPose) return;
    this.stunPose = false;
    if (this.boss?.isRegistered()) this.boss.setBaseAnimations(null);
  }
  beginSpecial() {
    if (!this.alive() || this.enraged) return;
    const special = this.nextSpecial, crossingEnrage = this.enrageDue();
    // A wound that crosses the enrage threshold keeps its roar, messages and warning sound, but
    // enrage replaces the special: none of its delayed attacks may be scheduled.
    if (!crossingEnrage) {
      this.special = special;
      this.nextSpecial = special === "lightning" ? "smoke" : "lightning";
    }
    // Wound-hit tick (rsprox 243, 9 specials): the boss roars (10282 + 7043 delay 5), the tails rear
    // (10304-6), and the wound line then the special's warning go out in @mes_hl_gre@/@mes_hl_pur@.
    Common.animate(this.boss, "stun");
    Common.sound(this.player, "stunCry", Common.data.sounds.roarDelay);
    this.session.stunTails?.();
    if (Common.data.woundMessage) Common.message(this.player, Common.data.woundMessage);
    const warning = Common.data.specialMessages?.[special];
    if (warning) Common.message(this.player, warning);
    // Lightning's warning synth is immediate; smoke's first synth belongs to its +3 animation.
    if (special === "lightning") Common.sound(this.player, "lightningStart", Common.data.normalLightning.startSoundDelay);
    // Smoke Blast keeps the boss facing the player from the wound tick (rsprox 243: 399 facing
    // player=); the lightning's spin facing comes at +3 instead.
    if (!crossingEnrage && special === "smoke" && this.boss?.isRegistered?.()) this.boss.setMobileInteraction(this.player);
    if (!crossingEnrage) this.hazards[special]();
    // A wound hit that also leaves the boss at a fifth or less sends the wound's roar and the
    // enrage's extra roar on the hit tick (rsprox 243: 1257 two 7043, 1258 the enrage's one).
    if (crossingEnrage) {
      Common.sound(this.player, "stunCry", Common.data.sounds.roarDelay);
      this.woundCrossedAt = this.tick;
    }
  }
  /** A terminal fight keeps delayed combat callbacks from restoring either target or facing. */
  clearCombatFacing() {
    const boss = this.boss;
    if (!boss) return;
    this.facingOwner = 'terminal';
    boss.setFlag('combat:keep-facing', true);
    boss.getCombat().reset(false);
    boss.setMobileInteraction(null);
    boss.setPositionToFace(null);
    boss.holdFaceTile?.(null);
  }
  /** One owner at a time holds the shared engine-facing flag; only that owner may release it. */
  holdFacing(owner) {
    this.facingOwner = owner;
    this.boss?.setFlag?.("combat:keep-facing", true);
  }
  releaseFacing(owner, force = false) {
    if (!force && this.facingOwner !== owner) return;
    this.facingOwner = null;
    this.boss?.removeFlag?.("combat:keep-facing");
  }
  /** The boss turns back to the player as an entity, resending facing even after a tile face. */
  facePlayer() {
    this.releaseFacing(this.facingOwner, true);
    if (this.boss?.isRegistered?.()) this.boss.forceMobileInteraction(this.player);
  }
  endSpecial() {
    this.releaseFacing('lightning');
    this.special = null;
    this.nextAttack = this.tick + (this.enraged ? this.stats.enrageInterval : this.volley().interval);
  }
  enrageHitpoints() { return this.stats.hitpoints * 0.2; }
  enrageDue() { return !this.enraged && this.boss.getHitpoints() <= this.enrageHitpoints(); }
  enterEnrage() {
    this.enraged = true; this.stunnedUntil = 0; this.shots = 0;
    this.endStunPose();
    this.volleyEpoch++;
    // Smoke already in progress must resolve. Other outstanding impacts remain in flight.
    if (this.special !== "smoke") this.special = null;
    // Enrage faces the player as an entity (rsprox 243: 1257/1258 after the wound hit, 1018 after
    // a quiet start); forced because a cut lightning leaves the client facing its last beam ring.
    this.facePlayer();
    // rsprox 227 (287/287 kills): the spawn corner's telegraph goes out with the enrage roar, and the
    // pathfinder and "focuses on you" message follow three ticks later (227/00100.txt:77699).
    this.hazards.telegraphPathfinder();
    this.at(Common.data.pathfinder.spawnDelayTicks, () => {
      if (!this.alive()) return;
      this.hazards.spawnPathfinder();
      Common.message(this.player, Common.data.enrageMessage);
    });
    if (this.awakened) {
      // The awakened boss roars in the same order as at a volley's end: the hit's roar sound with the loop's end and
      // the rocks, the roar itself a tick later, the first orb six ticks after the rocks (5 of 5: rsprox 227/01751
      // ticks 12819 and 13093, 234/00788 23399 and 23663, 234/03285 17983).
      Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
      Common.animate(this.boss, "orbEnd");
      if (this.quakeTick !== this.tick) this.quake();
      this.at(1, () => this.roar(false));
    } else {
      // The hit that brings it down to a fifth makes it roar as well: 7043 twice and one rumble on that tick (302 of
      // 302), also when a volley's roar came the tick before (8 of 8). A volley's roar on the tick itself is one of the
      // two, and its rocks are the enrage's. After a wound hit that roar has sounded already (rsprox 243: 1257, 1258).
      const roarHere = this.roarTick === this.tick;
      this.volleyEpoch++;
      if (!roarHere) Common.animate(this.boss, "roar");
      Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
      if (!roarHere && this.woundCrossedAt !== this.tick - 1) Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
      this.roarTick = this.tick;
      if (this.quakeTick !== this.tick) this.quake();
    }
    this.nextEnrageDebris = this.tick + 8;
    this.nextAttack = this.tick + (this.awakened ? 6 : 5);
  }
  afterDamage(taken, rear) {
    if (!this.alive()) return;
    // A hit that crosses 50% spawns the tornado on that hit's tick (7 of 7 public awakened fights).
    if (this.awakened) this.hazards.maybeSpawnTornado();
    if (!taken || !this.stunnedUntil) return;
    if (rear || this.stunHealth - this.boss.getHitpoints() >= this.stats.hitpoints * 0.25) {
      this.stunnedUntil = 0; this.tier = Model.resetTier(this.stuns, this.quest); this.shots = 0;
      this.endStunPose();
      this.beginSpecial();
    }
  }
  fell() {
    if (this.over || this.stopped) return;
    // Snapshot before Slayer's death hook can consume the last assignment.
    Achievements.observe(this);
    this.over = true;
    Achievements.end(this);
    // Rubble stays through the six-tick death animation; Rewards crumbles it after the kill.
    this.events = []; this.cancelDamage(); this.hazards.clearActors(); this.endStunPose();
    this.clearCombatFacing();
    Common.later(1, () => {
      if (this.over && this.session.fight === this) this.clearCombatFacing();
    });
    // Live's death sound goes out on the death animation's tick, delayed 9 client cycles (rsprox
    // 1703 tick 8600, 550 290, 100 3180, 1750 473, 3285 17416; 310 of 310 kills delay=9).
    Common.areaSound(this.player, this.session.area, Common.data.arena.centre, "death", Common.data.sounds.areaRadius, Common.data.sounds.deathDelay);
    // The quest's empties with the death animation (rsprox 1703, 8600) and stays until after the kill (Quest.Leviathan).
    if (this.quest) Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: 0 });
    else Common.api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true; this.events = []; this.cancelDamage(); this.hazards.clear(); this.endStunPose();
    this.clearCombatFacing();
    Achievements.end(this);
    if (this.boss?.isRegistered() && !this.quest) { // the quest's own lair takes its boss with it
      if (this.boss.getPrivateArea() === this.session.area) this.session.area.remove(this.boss);
      Common.api.removeNpc(this.boss);
    }
    Common.api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
  }
  cancelDamage() {
    for (const hit of this.pendingDamage) hit.cancel();
    this.pendingDamage.clear();
  }
}
const own = npc => npc?.__leviathanFight ?? null;
function shadowSpell(spell) {
  return Common.shadowSpell(spell);
}
function magicHit({ attacker, target, spell }) {
  const fight = own(target);
  if (fight && attacker === fight.player && shadowSpell(spell)) fight.queueStun();
}
function hitRoll(event) {
  const fight = own(event.target);
  if (!fight?.alive() || event.attacker !== fight.player) return;
  const { CombatType } = Common.core;
  const spell = event.attacker.getCombat().getCastSpell() ?? event.attacker.getCombat().getSelectedSpell();
  if (!fight.enraged && !fight.special && event.combatType === CombatType.MAGIC && shadowSpell(spell)) event.forceAccurate = true;
  const { rear } = fight.aim();
  if (event.combatType === CombatType.RANGED && (rear || fight.enraged && fight.hazards.inAura())) event.forceAccurate = true;
}
/** hit -> where it was fired at (Fight.aim). */
const shots = new WeakMap();
/**
 * A shot is judged where and when it is fired: four main-game shots fired short of the back landed with the player
 * already behind it, and all four were capped.
 */
function hitFired({ attacker, target, hit, damage }) {
  const fight = own(target);
  if (!fight?.alive() || attacker !== fight.player) return;
  const aim = fight.aim();
  shots.set(hit, aim);
  if (aim.rear && damage.getDamage() > 0) fight.woundShot = { hit, tick: fight.tick };
}
/**
 * A ranged hit on the wound rolls from 65% of the maximum (Wiki) up to it. Of 27 main-game wound hits whose maximum is
 * known, one was at that minimum: raising lower rolls to it would put about 17 there. The better of two rolls is an
 * estimate: it fits the 27 somewhat better than one (log-likelihood -69.4 against -71.3).
 */
function woundRoll(maximum) {
  const least = Math.floor(maximum * 0.65);
  return Math.max(Common.random(least, maximum), Common.random(least, maximum));
}
function modifyHit({ npc, hit }) {
  const fight = own(npc);
  if (!fight?.alive() || hit.getAttacker() !== fight.player) return;
  const type = hit.getCombatType(), { CombatType, DamageFormulas } = Common.core;
  const { stunned, rear } = shots.get(hit) ?? fight.aim();
  const aura = fight.enraged && fight.hazards.inAura();
  const maximum = DamageFormulas.sourceMaxHit(fight.player, type);
  hit.changeRolls((rolled) => {
    let damage = rolled;
    // A bolt's effect can deal more than the maximum: that stays.
    if (type === CombatType.RANGED && rear) damage = rolled > maximum ? rolled : woundRoll(maximum);
    else if (type === CombatType.RANGED && aura) damage = Math.max(damage, Math.floor(maximum * 0.2));
    if (type === CombatType.MAGIC && (rear || aura)) damage *= 2;
    if (stunned && !rear) damage = Math.min(10, damage);
    if (fight.special) damage = Math.floor(damage * 2 / 3);
    return damage;
  });
  for (const part of hit.getHits()) part.onApplied(taken => fight.afterDamage(taken, rear));
  // rsprox 227: the boss's own hit sound, an area sound at its centre, on every hit it takes.
  hit.getHits()[0]?.onApplied(() => {
    if (fight.alive() || fight.over) Common.areaSound(fight.player, fight.session.area, Common.data.arena.centre,
      "bossHit", Common.data.sounds.bossHitRadius);
  });
  hit.updateTotalDamage();
}
function beforeDeath(event) {
  const fight = own(event.npc);
  if (!fight) return;
  // Most captures play death on the lethal tick, but 16/310 reach HP zero one tick earlier;
  // their hit/HUD ordering does not establish a different animateNow rule, so retain this timing.
  event.animateNow = true;
  fight.fell();
}
function canAttack(event) {
  const targetFight = own(event.target), attackerFight = own(event.attacker);
  const fight = targetFight ?? attackerFight;
  if (!fight) return;
  if (targetFight && attackerFight && targetFight !== attackerFight) { event.allow = false; return; }
  if (!fight.alive() || (targetFight && event.attacker !== fight.player) ||
      (attackerFight && event.target !== fight.player)) { event.allow = false; return; }
  if (targetFight && event.method?.type?.() === Common.core.CombatType.MELEE) {
    event.allow = false;
    event.message = "Your melee attacks can't reach the lure!";
  }
}
function eligibility(request) { if (own(request.npc)?.awakened) request.eligible = false; }
function combatClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class LeviathanCombat extends CombatMethod {
    type() { return CombatType.MAGIC; }
    hits() { return []; }
    start() {}
  };
}
/** player -> the fight with something landing on them this tick. */
const landings = new WeakMap();
function land({ player }) {
  const fight = landings.get(player);
  if (!fight) return;
  landings.delete(player);
  fight.land();
}
function attach(api) {
  Achievements.attach(api);
  api.onPlayerProcess(land);
  const LeviathanCombat = combatClass();
  for (const id of [Common.ids.npcs.boss, Common.ids.npcs.questBoss]) api.registerNpcCombatMethodProvider(id, LeviathanCombat);
  api.onCombatHitRoll(hitRoll);
  api.onCustomEvent("combat:hit-finalize", hitFired);
  api.onNpcHitModify(modifyHit);
  api.onNpcBeforeDeath(beforeDeath);
  api.onCanAttack(canAttack);
  api.onCustomEvent("magic:hit-effects", magicHit);
  api.onCustomEvent("slayer:target-eligible", eligibility);
}
module.exports = { Fight, attach, own };
