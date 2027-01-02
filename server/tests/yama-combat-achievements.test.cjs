// Run after `yarn build`: node --test tests/yama-combat-achievements.test.cjs
// Yama's Combat Achievements (docs/yama.md, Combat Achievements): what earns each task and what loses it, by the
// cache's wording and the Wiki's pages, and the messages' order and the last four kills' average as rsprox 3285 has them.
// Real engine: every plugin loaded, real logins through ClientConnection, World.process, the real Travel, fight, combat,
// food and saves. A pilot plays the challenger: it prays against the hit in the air, takes a glyph for a special, steps
// out of the waves, streaks and crashes, and slips once where a test asks it to.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const Common = require("../plugins/bosses/yama/Common.Yama");
require("../plugins/bosses/yama/Records.Yama").resetWorld();
const Domain = require("../plugins/bosses/yama/Domain.Yama");
const Fight = require("../plugins/bosses/yama/Fight.Yama");
const Glyphs = require("../plugins/bosses/yama/Glyphs.Yama");
const Hazards = require("../plugins/bosses/yama/Hazards.Yama");
const Hits = require("../plugins/bosses/yama/Hits.Yama");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Tutorial = require("../plugins/areas/tutorialisland/Common.TutorialIsland");
const { MASTERIES_ATTRIBUTE } = require("../plugins/modes/leaguemasteries/Common.LeagueCombatMasteries");

const CHASM = [1440, 10080, 0];
const INVENTORY = 149;
const RUN = Math.random().toString(36).slice(2, 6);
const BACK = "Back so soon?", SHADOW = "Shadow dancer", FIRE = "Fire fighter", PERFECT = "Contract Choreographer";
const PIZZA = "No toppings, no drinks, thanks", CONTRACT = "Contractually Unbound";
const SPEED = ["Yama Speed-Trialist", "Yama Speed-Chaser", "Yama Speed-Runner"];
const TASKS = [BACK, SHADOW, FIRE, PERFECT, PIZZA, CONTRACT, ...SPEED];
/** What a kill without a mistake earns. */
const FLAWLESS = [BACK, SHADOW, FIRE, PERFECT, PIZZA];

let core;
const names = [];
/** The characters of a Grid Master world. */
const gridMasters = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  // The monsters' attributes (demon) come with the NPC definitions.
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.createApi("YamaCombatAchievementsTest").onCustomEvent("gridmaster:is-playing", (event) => { event.playing ||= gridMasters.has(event.player); });
  PM.emitServerStartup({});
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (names.includes(player.getUsername())) World.getPlayers().remove(player);
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  await persistence.flush();
  for (const name of names) await persistence.delete(name).catch(() => {});
  PM.emitServerShutdown({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

const tick = (n = 1) => { for (let i = 0; i < n; i++) World.process(); };

/** Enters the world on the saved character (a new one the first time), ready for Yama. */
function login(t, name = `yca${RUN}${names.length}`) {
  if (!names.includes(name)) names.push(name);
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    skills.setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false).setExperience(skill, core.SkillManager.getExperienceForLevel(99));
  }
  Tutorial.setProgress(player, Tutorial.STEP.COMPLETED);
  player.setAttribute("quest.a_kingdom_divided.stage", 150);
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  player.setAutoRetaliate(false);
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line, ...rest) => { lines.push(String(line)); return send(line, ...rest); };
  player.setLocation(new core.Location(...CHASM));
  t.after(() => { if (World.getPlayerByName(name) === player) World.getPlayers().remove(player); });
  return { name, player, lines };
}

/** The Voice's Travel, as a click on it. */
function travel(player) {
  const npc = core.NPC.create(Common.data.npcs.voiceVariants[2], player.getLocation().clone());
  const definition = npc.getDefinition();
  const event = { player, npc, npcId: npc.getId(), definition, clickType: definition.getActions().indexOf("Travel") + 1, handled: false };
  assert.ok(event.clickType > 0);
  PM.emitNpcInteraction(event);
}

/** Travels to Yama's domain, and continues "You enter Yama's Domain.". */
function enter(player) {
  travel(player);
  tick(Common.data.domain.fade.inTicks + 1);
  player.getDialogueManager().advance();
  assert.equal(player.hasBlockingInterface(), false);
}

/** The tasks of Yama's this player has done. */
const done = (player) => TASKS.filter((name) => Progress.isComplete(player, Data.taskNamed(name).id));
const without = (...lost) => FLAWLESS.filter((task) => !lost.includes(task));

const distance = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const PRAYERS = { magic: "PROTECT_FROM_MAGIC", ranged: "PROTECT_FROM_MISSILES", melee: "PROTECT_FROM_MELEE" };
/** Yama's specials by phase and element, and the ticks from the throw to the hit. */
const SPECIALS = { 1: { fire: ["rockfall", 6], shadow: ["spike", 6] }, 2: { fire: ["meteor", 6], shadow: ["stomp", 5] } };
/** More than the poison or a prayed hit takes in a tick: one of the big hits. */
const BIG = 7;
/** More than any fight here takes: the pilot starts with this many (boosted) hitpoints, so that a slip never kills it. */
const PLENTY = 1500;
/** The most a prayed hit of his takes in phase 3 (tests/yama-contracts.test.cjs): `through` has the styles that did. */
const THROUGH = { magic: 3, ranged: 3, melee: 22 };
/** A level at which a shot or a spell at a void flare hits. */
const SURE = 100000;
const NORTH = [1503, 10085];

class Pilot {
  /**
   * Travels to Yama and challenges him. `slip`: the one mistake to make, once: "magic" / "ranged" / "melee" (his hit, not
   * prayed against), "rockfall" / "spike" / "meteor" / "stomp" (no glyph), "wave" / "streak" / "crash" (in its way) or
   * "strayed" (out of a crash, but two tiles from its centre).
   */
  constructor(client, { slip = null, contract = null, hitpoints = PLENTY, immune = true } = {}) {
    const { player } = client;
    Object.assign(this, { client, player, slip, slipped: false, rocks: [], glyphFor: null, special: null, plan: "kill", target: null, through: new Set() });
    if (!Domain.sessionOf(player)) enter(player);
    this.session = Domain.sessionOf(player);
    assert.equal(player.getPrivateArea(), this.session.area, "in the domain");
    this.watchCrashes();
    player.setNeedsPlacement(false);
    // Yama's hits poison; drunk before the challenge, it is no potion of the fight's.
    if (immune) this.use("ANTIDOTE_4_");
    this.set("HITPOINTS", hitpoints);
    this.give({ FIRE_RUNE: 1000, CHAOS_RUNE: 1000, SOUL_RUNE: 1000 });
    if (contract) this.session.contract = { key: contract, choice: null };
    Fight.challenge(this.session);
    this.fight = this.session.fight;
    this.go([1503, 10088]);
  }

  set(skill, level) { this.player.getSkillManager().setCurrentLevel(core.Skill[skill], level, false); }

  give(items) {
    for (const [name, amount] of Object.entries(items)) this.player.getInventory().adds(core.ItemIdentifiers[name], amount);
  }

  wield(name) {
    const { Equipment, Item, ItemIdentifiers } = core;
    this.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers[name], 1));
    this.player.getEquipment().setItem(Equipment.AMMUNITION_SLOT, new Item(ItemIdentifiers.RUNE_ARROW, 1000));
    WeaponInterfaceManager.assign(this.player);
  }

  /** The special attack bar, clicked with its energy full. */
  armSpecial() {
    this.player.setSpecialPercentage(100);
    if (!this.player.isSpecialActivated()) CombatSpecial.activate(this.player);
    assert.ok(this.player.isSpecialActivated());
  }

  /** The inventory item's first option (Eat, Drink), as a click on it. */
  use(name) {
    const id = core.ItemIdentifiers[name];
    const inventory = this.player.getInventory();
    if (!inventory.contains(id)) this.give({ [name]: 1 });
    const slot = inventory.getSlotForItemId(id);
    const option = ItemActionPacketListener.resolveInventoryWidgetAction(id, 2);
    ItemActionPacketListener.handleAction(this.player, INVENTORY, id, slot, 1, option.option);
    assert.notEqual(inventory.getItems()[slot]?.getId(), id, `${name} is gone: ${this.client.lines.slice(-3).join(" / ")}`);
  }

  /** What the challenger sees of a Shadow Crash: its rocks, the middle one first. */
  watchCrashes() {
    const sender = this.player.getPacketSender();
    const { sendGraphic } = Object.getPrototypeOf(sender);
    sender.sendGraphic = (graphic, location) => {
      if (graphic.id === Common.data.phase3.crash.rock) this.rocks.push({ tick: this.fight.tick, at: this.session.worldTile(location) });
      return sendGraphic.call(sender, graphic, location);
    };
  }

  get here() { return this.session.worldTile(this.player.getLocation()); }

  go(tile) { this.player.setLocation(this.session.tile([tile[0], tile[1], 0])); }

  // ---------------------------------------------------------------- a tick

  step() {
    const { fight, player } = this;
    /** Whether the slip's hit is due this tick, and at least how much it takes. */
    this.exposed = 0;
    /** The style of his hit landing this tick, prayed against. */
    this.prayed = null;
    if (fight.state === "fighting") this.fightStep();
    else if (fight.state === "judge") this.judgeStep();
    const before = player.getHitpoints();
    tick();
    player.setNeedsPlacement(false);
    this.lost = before - player.getHitpoints();
    if (this.exposed && this.lost >= this.exposed) this.slipped = true;
    if (this.prayed && this.lost > 0 && this.lost <= THROUGH[this.prayed]) this.through.add(this.prayed);
  }

  /** Steps until `when` holds. */
  until(when, limit = 500) {
    for (let i = 0; i < limit; i++) {
      if (when()) return this;
      assert.equal(this.fight.stopped, false, "still fighting");
      assert.ok(this.player.getHitpoints() > 0, "alive");
      this.step();
    }
    assert.fail(`never: ${when}`);
  }

  play(ticks) {
    const end = this.fight.tick + ticks;
    return this.until(() => this.fight.tick >= end);
  }

  // ---------------------------------------------------------------- the arena

  /** Prays against the hit in the air as it is about to land, or, to slip, against nothing. */
  pray() {
    const { player } = this;
    const { PrayerHandler } = core;
    this.set("PRAYER", 99);
    const [incoming] = player.getCombat().getHitQueue().pendingHits.filter(({ hit }) => hit.__yamaStrike);
    if (!incoming) return;
    const { style } = incoming.hit.__yamaStrike;
    const prayer = PrayerHandler[PRAYERS[style]];
    if (this.slip !== style || this.slipped) {
      PrayerHandler.activatePrayerPrayerId(player, prayer);
      if (incoming.revealCycle === World.getProcessCycle() + 1) this.prayed = style;
      return;
    }
    for (const each of Object.values(PRAYERS)) PrayerHandler.deactivatePrayer(player, PrayerHandler[each]);
    if (incoming.revealCycle === World.getProcessCycle() + 1) this.exposed = incoming.hit.getTotalDamage();
  }

  /** Whether a wave passes over `tile` this coming tick. */
  swept(tile) {
    const { fight } = this;
    return fight.waves.some((wave) =>
      Math.floor(Hazards.waveStep(wave.corner, ...tile, wave.shift) / 2) === fight.tick + 1 - wave.start);
  }

  /** The tile of a fire streak that burns in `ticks` ticks. */
  streakTile(ticks) {
    for (const { y, start, dir, wait, stepsRun } of this.fight.streaks) {
      const steps = stepsRun + ticks - wait - 1;
      const tile = [start + dir * 2 * steps, y];
      if (steps > 0 && Hazards.onFloor(...tile)) return tile;
    }
    return null;
  }

  /** The glyph for the special just thrown; to slip, none (and three tiles from a meteor, which would kill nearer). */
  answerSpecial(at) {
    const { fight } = this;
    const { rotation, phase } = fight;
    const element = phase < 3 ? rotation?.lastSpecial : null;
    const thrown = element && `${phase}:${element}`;
    if (thrown === this.special) return null;
    this.special = thrown;
    if (!element) return null;
    const [name, ticks] = SPECIALS[phase][element];
    if (name === this.slip && !this.slipped) this.falling = { at: at - 1 + ticks, from: this.stood };
    else this.glyphFor = element;
    return null;
  }

  fightStep() {
    const { fight, session } = this;
    const at = fight.tick + 1;
    const from = this.here;
    this.pray();
    this.answerSpecial(at);
    this.stood = this.moveFrom(from, at) ?? from;
    this.go(this.stood);
    assert.deepEqual(session.worldTile(this.player.getLocation()).slice(0, 2), this.stood.slice(0, 2));
  }

  /** Where to be at the end of this tick. */
  moveFrom(from, at) {
    const { fight, session, slip } = this;
    const slipping = slip && !this.slipped ? slip : null;
    if (this.glyphFor) {
      const lit = fight.glyphs.filter((glyph) => glyph.lit && glyph.element === this.glyphFor).map(({ tile }) => [tile[0] + 1, tile[1] + 1]);
      const glyph = lit.find((tile) => !this.swept(tile));
      if (glyph) {
        this.glyphFor = null;
        return glyph;
      }
    }
    const [yx, yy] = session.worldTile(fight.yama.getLocation());
    const size = fight.yama.getSize();
    const beside = ([x, y]) => Math.max(yx - x, 0, x - yx - size + 1) + Math.max(yy - y, 0, y - yy - size + 1);
    let tiles = Hazards.tiles().filter((tile) => distance(tile, from) > 0 && !this.swept(tile) && beside(tile) > 2);
    if (this.target) {
      const aim = session.worldTile(this.target.getLocation());
      tiles = tiles.filter((tile) => distance(tile, aim) >= 2 && distance(tile, aim) <= 6);
    }
    if (this.close) tiles = Hazards.tiles().filter((tile) => distance(tile, from) > 0 && !this.swept(tile) && beside(tile) === 1
      && (tile[0] < yx || tile[0] >= yx + size) !== (tile[1] < yy || tile[1] >= yy + size));
    if (this.falling?.at === at) {
      this.exposed = BIG;
      if (slip === "meteor") tiles = tiles.filter((tile) => distance(tile, this.falling.from) === 3);
      this.falling = null;
    }
    // Not with a hit of his in the air: the wave turns the prayers off.
    if (slipping === "wave" && !this.player.getCombat().getHitQueue().pendingHits.length) {
      const swept = Hazards.tiles().filter((tile) => this.swept(tile) && beside(tile) > 2);
      if (swept.length) {
        this.exposed = BIG;
        return swept[0];
      }
    }
    if (slipping === "streak") {
      if (this.burning) {
        this.exposed = BIG;
        this.burning = false;
        return from;
      }
      const next = this.streakTile(2);
      if (next && !this.swept(next)) {
        this.burning = true;
        return next;
      }
    }
    if (this.crashed) {
      this.exposed = BIG;
      this.crashed = false;
    }
    const rocks = this.rocks.filter((rock) => rock.tick + Common.data.phase3.crash.shadowTicks === at).map((rock) => rock.at);
    if (rocks.length === 3) {
      const [centre, one] = rocks;
      const reach = distance(centre, one);
      const cells = Hazards.bowtie([Math.sign(one[0] - centre[0]), Math.sign(one[1] - centre[1])], reach);
      const shadowed = (tile) => cells.some(({ dx, dy }) => centre[0] + dx === tile[0] && centre[1] + dy === tile[1]);
      if (slipping === "crash") {
        this.crashed = true;
        return centre;
      }
      const out = Hazards.tiles().filter((tile) => !shadowed(tile) && !this.swept(tile));
      const far = slipping === "strayed" ? 2 : 1;
      if (slipping === "strayed") this.slipped = true;
      tiles = out.filter((tile) => distance(tile, centre) === far);
      assert.ok(tiles.length > 0, "a way out of the crash");
    }
    // Phase 3 is played north of him, clear of the floor's edge: there is always a way out of a crash.
    const near = fight.phase === 3 ? NORTH : from;
    return tiles.sort((a, b) => distance(a, near) - distance(b, near))[0];
  }

  // ---------------------------------------------------------------- the Judge

  /**
   * At the Judge's: `plan` "kill" (a spell), "ranged" (a shot, which it prays against, then the spell), "wait" (only keeps
   * out of its fire), "melee" (beside it, with the weapon in hand), "surge" / "fireball" (into one, then the spell).
   */
  judgeStep() {
    const { fight } = this;
    if (fight.tick < fight.freeAt) return;
    const { npc, surges } = fight.judge;
    if (this.plan === "surge") {
      const surge = surges.find((each) => !each.hit);
      if (surge) this.go([surge.x, surge.y]);
      if (this.lost > 0) this.plan = "kill";
      else return;
    }
    // In front of the Judge: a tile a tick, out of the surges' way, but for one who waits for its fireball.
    const [jx, jy] = Common.data.judge.tile;
    const row = (this.plan === "melee" ? [[jx, jy - 1], [jx + 1, jy - 1], [jx + 2, jy - 1]] : [-1, 0, 1, 2, 3].map((dx) => [jx + dx, jy - 2]))
      .filter(([x, y]) => !surges.some((surge) => surge.x === x && (surge.y === y || surge.y === y + 1)));
    if (this.plan === "fireball" && this.lost >= BIG) this.plan = "kill";
    if (this.plan !== "fireball" || this.here[1] !== row[0][1]) this.go(row.find((tile) => distance(tile, this.here) > 0));
    if (this.plan === "ranged" || this.plan === "melee") this.shoot(npc);
    else if (this.plan === "kill") this.cast(npc);
  }

  // ---------------------------------------------------------------- the challenger's attacks

  /** A spell cast by hand; what it hits has a hitpoint left. */
  cast(npc) {
    npc.setHitpoints(1);
    const combat = this.player.getCombat();
    if (combat.getTarget() !== npc || combat.getCastSpell() == null) combat.castSpellOn(npc, core.CombatSpells.INFERIOR_DEMONBANE);
  }

  /** An attack with the weapon in hand. */
  shoot(npc) {
    const combat = this.player.getCombat();
    if (combat.getTarget() === npc) return;
    combat.setCastSpell(null); // a spell the last target didn't live to see
    combat.attack(npc);
  }

  /** A hit of theirs that takes all `npc` has left, landing this coming tick. */
  finish(npc) {
    const hit = new core.PendingHit(this.player, npc, core.CombatFactory.MELEE_COMBAT, { delay: 0, rollAccuracy: false });
    for (const part of hit.getHits()) part.setDamage(npc.getHitpoints());
    hit.updateTotalDamage();
    core.CombatFactory.addPendingHit(hit);
  }

  // ---------------------------------------------------------------- on to the kill

  /** On to `phase`: Yama's hitpoints go to each threshold on the way, and the Judge falls. */
  reach(phase) {
    while (this.fight.phase < phase) this.exile().back();
    return this.until(() => this.fight.state === "fighting");
  }

  /** To the Judge, and until the player can act there. */
  exile() {
    const { fight } = this;
    this.until(() => {
      if (fight.state === "fighting") fight.yama.setHitpoints(fight.rules.thresholds[fight.phase - 1]);
      return fight.state === "judge" && fight.tick >= fight.freeAt - 1;
    });
    return this;
  }

  /** One spell on the Judge, from in front of it, so that it prays against magic and no longer against melee; it has landed. */
  turnPrayers() {
    const { npc } = this.fight.judge;
    this.plan = "wait";
    this.step();
    this.player.getCombat().castSpellOn(npc, core.CombatSpells.INFERIOR_DEMONBANE);
    this.until(() => this.fight.judge.prayers === "rangedMagic", 10);
    this.until(() => npc.getCombat().getHitQueue().pendingHits.length === 0, 10);
    this.player.getCombat().reset();
    return this;
  }

  /** The Judge falls by `plan`, and the next phase begins. */
  back(plan = "kill") {
    const { fight } = this;
    const { phase } = fight;
    this.plan = plan;
    return this.until(() => fight.phase > phase && fight.state === "fighting");
  }

  /** A void flare killed by a special attack: one that is up, or else the one his swing calls. Those that go off don't count. */
  fellFlare() {
    const { fight, player } = this;
    let aim = null;
    this.wield("MAGIC_SHORTBOW");
    // So good a shot that it doesn't miss: a run of misses would let the flare go off, which loses Contract Choreographer.
    this.set("RANGED", SURE);
    this.until(() => {
      if (aim && aim.getHitpoints() <= 0) return true;
      aim = fight.flares.find(({ npc, exploded }) => !exploded && npc.getHitpoints() > 0)?.npc ?? null;
      this.target = aim;
      this.close = !aim;
      if (!aim || aim.isUntargetable()) return false;
      aim.setHitpoints(1);
      if (!player.isSpecialActivated()) this.armSpecial();
      this.shoot(aim);
      return false;
    });
    this.target = null;
    this.set("RANGED", 99);
    return this;
  }

  /**
   * The challenger's own hit finishes Yama, `ticks` after the challenge (however long the fight took here), and the throne
   * speaks. Before that, unless `flare` is false, a void flare for Fire fighter.
   */
  kill({ ticks = null, falling = () => {}, flare = true } = {}) {
    this.reach(3);
    if (flare) this.fellFlare();
    const { fight } = this;
    this.finish(fight.yama);
    if (ticks) fight.startTick = World.getProcessCycle() + 1 - ticks;
    this.step();
    assert.ok(fight.over, "Yama falls");
    falling(this);
    tick(Common.data.kill.throneTicks);
    return this;
  }

  /** The kill's loot, and the throne free for the next challenge. */
  leave() {
    tick(Common.data.kill.lootTicks);
    assert.equal(this.session.fight, null);
    return this;
  }
}

// ------------------------------------------------------------------ a kill without a mistake

test("a flawless kill earns the five tasks of one kill, after its messages, and none of the others", (t) => {
  const client = login(t);
  const pilot = new Pilot(client, { hitpoints: 99 });
  // A stretch of each phase with its hazards, both trips to the Judge, and damage no play avoids: a glyph's burn.
  pilot.until(() => pilot.fight.state === "fighting").play(60).reach(2).play(60).reach(3).fellFlare().play(45);
  assert.ok(client.player.getHitpoints() < 99, "hurt all the same");
  pilot.kill({ flare: false });
  assert.deepEqual(done(client.player), FLAWLESS);
  const said = client.lines.slice(client.lines.findIndex((line) => line.startsWith("Your Yama success count is")));
  assert.match(said[1], /^Fight duration: /);
  const ids = said.map((line) => /^CA_ID:(\d+)/.exec(line)?.[1]);
  assert.deepEqual(ids.filter(Boolean).map(Number), FLAWLESS.map((name) => Data.taskNamed(name).id).sort((a, b) => a - b));
  assert.ok(ids.slice(2, 2 + FLAWLESS.length).every(Boolean), "right after them, by id (rsprox 3285)");
});

// ------------------------------------------------------------------ one mistake

const MISTAKES = [
  // [what gets through, the phase it comes in, the tasks it loses]
  ["magic", 1, [FIRE, PERFECT]],
  ["ranged", 1, [SHADOW, PERFECT]],
  ["rockfall", 1, [FIRE, PERFECT]],
  ["spike", 1, [SHADOW, PERFECT]],
  ["meteor", 2, [FIRE, PERFECT]],
  ["stomp", 2, [SHADOW, PERFECT]],
  ["wave", 2, [SHADOW, PERFECT]],
  ["streak", 2, [FIRE, PERFECT]],
  ["magic", 3, [FIRE, PERFECT]],
  ["ranged", 3, [SHADOW, PERFECT]],
  ["crash", 3, [SHADOW, PERFECT]],
  ["strayed", 3, [SHADOW, PERFECT]],
];
for (const [slip, phase, lost] of MISTAKES) {
  test(`phase ${phase}, ${slip}: a kill that let it through loses ${lost.join(" and ")}, and nothing else`, (t) => {
    const client = login(t);
    const pilot = new Pilot(client);
    pilot.reach(phase);
    pilot.slip = slip;
    pilot.until(() => pilot.slipped, 1000).kill();
    assert.deepEqual(done(client.player), without(...lost));
  });
}

test("his swing: unprayed it only loses Contract Choreographer, prayed (22 of it gets through) nothing", (t) => {
  for (const [slip, lost] of [["melee", [PERFECT]], [null, []]]) {
    const client = login(t);
    const pilot = new Pilot(client);
    pilot.reach(3);
    if (slip) {
      Object.assign(pilot, { slip, close: true });
      pilot.until(() => pilot.slipped);
      pilot.kill();
    } else {
      // Many a prayed swing takes nothing. Each calls a flare, which goes before it explodes.
      do pilot.fellFlare(); while (!pilot.through.has("melee"));
      pilot.kill({ flare: false });
    }
    assert.deepEqual(done(client.player), without(...lost), String(slip));
  }
});

test("what a protection prayer lets through of his casts in phase 3 is no hit of fire or of shadow", (t) => {
  const client = login(t);
  const pilot = new Pilot(client);
  pilot.reach(3);
  pilot.until(() => pilot.through.has("magic") && pilot.through.has("ranged"));
  pilot.kill();
  // Long enough for a flare to go off, which Contract Choreographer doesn't allow.
  assert.deepEqual(done(client.player).filter((task) => task !== PERFECT), without(PERFECT));
});

// ------------------------------------------------------------------ void flares

test("a kill without a void flare is no Fire fighter (rsprox 3285, the 8th), nor Contract Choreographer", (t) => {
  const client = login(t);
  new Pilot(client).kill({ flare: false });
  assert.deepEqual(done(client.player), without(FIRE, PERFECT));
});

/** In phase 3 with the void flare his swing calls, once it can be attacked. */
function withFlare(t) {
  const client = login(t);
  const pilot = new Pilot(client);
  pilot.reach(3);
  pilot.close = true;
  pilot.until(() => pilot.fight.flares.length > 0);
  pilot.close = false;
  const [flare] = pilot.fight.flares;
  pilot.target = flare.npc;
  pilot.until(() => !flare.npc.isUntargetable());
  // No miss, so that it falls before it explodes.
  pilot.set("RANGED", SURE);
  pilot.set("MAGIC", SURE);
  return { client, pilot, flare: flare.npc };
}
const dead = (npc) => () => npc.getHitpoints() <= 0;

test("a void flare killed by anything but a special attack loses Fire fighter and Contract Choreographer", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.wield("MAGIC_SHORTBOW");
  flare.setHitpoints(1);
  pilot.until(() => { pilot.shoot(flare); return flare.getHitpoints() <= 0; });
  pilot.kill();
  assert.deepEqual(done(client.player), without(FIRE, PERFECT));
});

test("a void flare hurt by a plain shot and killed by a special attack loses nothing", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.wield("MAGIC_SHORTBOW");
  flare.setHitpoints(SURE);
  pilot.until(() => { pilot.shoot(flare); return flare.getHitpoints() < SURE; });
  assert.ok(flare.getHitpoints() > 0);
  flare.setHitpoints(1);
  pilot.armSpecial();
  pilot.until(dead(flare));
  assert.ok(client.player.getSpecialPercentage() < 100, "the special attack was spent");
  pilot.kill({ flare: false });
  assert.deepEqual(done(client.player), FLAWLESS);
});

test("the Purging staff's special attack, a spell, counts as one", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.wield("PURGING_STAFF");
  flare.setHitpoints(1);
  pilot.armSpecial();
  let spent = false;
  pilot.until(() => {
    pilot.shoot(flare);
    // Seen while the spell is in the air: the kill gives the energy back.
    spent ||= client.player.getSpecialPercentage() < 100;
    return flare.getHitpoints() <= 0;
  });
  assert.ok(spent, "the special attack was spent");
  pilot.kill({ flare: false });
  assert.deepEqual(done(client.player), FLAWLESS);
});

test("a spell cast by hand with a special attack armed is no special attack", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.wield("MAGIC_SHORTBOW");
  pilot.armSpecial();
  pilot.cast(flare);
  pilot.until(dead(flare));
  assert.equal(client.player.getSpecialPercentage(), 100, "unspent");
  pilot.kill();
  assert.deepEqual(done(client.player), without(FIRE, PERFECT));
});

test("a void flare left to explode on the challenger only loses Contract Choreographer", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.target = null;
  pilot.until(() => pilot.lost >= BIG);
  assert.equal(flare.isRegistered(), true, "it has just gone off");
  pilot.kill();
  assert.deepEqual(done(client.player), without(PERFECT));
});

test("a void flare that has gone off already is no kill, whatever still hits it", (t) => {
  const { client, pilot, flare } = withFlare(t);
  pilot.target = null;
  const [{ npc }] = pilot.fight.flares;
  const hitpoints = npc.getHitpoints();
  pilot.until(() => pilot.fight.flares.some((each) => each.exploded));
  assert.equal(flare.getHitpoints(), hitpoints);
  pilot.finish(flare);
  pilot.step();
  assert.equal(flare.getHitpoints(), 0);
  pilot.kill();
  assert.deepEqual(done(client.player), without(PERFECT));
});

// ------------------------------------------------------------------ the Judge

/** The least the cavern's shake takes. */
const SHAKE = 5;

/** The cache's varbit for "hurt in this exile" (yama_transition_damage_taken), as the client has it. */
const hurtInExile = (player) => player.getPacketSender().getVarbit(Common.data.transition.damageVarbit);

test("the Judge attacked with a style it prays against loses Back so soon? and Contract Choreographer", (t) => {
  const client = login(t);
  const pilot = new Pilot(client).exile();
  pilot.wield("MAGIC_SHORTBOW");
  const { npc } = pilot.fight.judge;
  const full = npc.getHitpoints();
  pilot.plan = "ranged";
  pilot.until(() => npc.getCombat().getHitQueue().pendingHits.length > 0).play(3);
  assert.equal(npc.getHitpoints(), full, "prayed against");
  pilot.back().kill();
  assert.deepEqual(done(client.player), without(BACK, PERFECT));
});

test("the Judge attacked with a bow alone, its prayers let through by a mastery, is no wrong style (rsprox 3285, the 3rd kill)", (t) => {
  const client = login(t);
  // Grid Master's (and a league's) sixth passive: 60% of a prayed hit.
  client.player.setAttribute(MASTERIES_ATTRIBUTE, { melee: 0, ranged: 6, magic: 0 });
  gridMasters.add(client.player);
  const pilot = new Pilot(client);
  for (const phase of [2, 3]) {
    pilot.exile();
    pilot.wield("MAGIC_SHORTBOW");
    const { judge } = pilot.fight;
    const full = judge.npc.getHitpoints();
    pilot.plan = "ranged";
    pilot.until(() => judge.npc.getHitpoints() < full);
    assert.equal(judge.prayers, "meleeRanged");
    judge.npc.setHitpoints(1);
    pilot.until(() => pilot.fight.phase === phase && pilot.fight.state === "fighting");
  }
  pilot.kill();
  assert.deepEqual(done(client.player), FLAWLESS);
});

test("a scythe's swing on the Judge is one attack, and only what it prays against as the swing starts counts", (t) => {
  for (const [spell, lost] of [[true, []], [false, [BACK, PERFECT]]]) {
    const client = login(t);
    const pilot = new Pilot(client).exile();
    const { npc } = pilot.fight.judge;
    // It prays against melee until a spell is cast on it.
    if (spell) pilot.turnPrayers();
    pilot.wield("SCYTHE_OF_VITUR_UNCHARGED_");
    const full = npc.getHitpoints();
    pilot.plan = "melee";
    let queued = 0;
    pilot.until(() => (queued = npc.getCombat().getHitQueue().pendingHits.length) > 0);
    assert.equal(queued, 3);
    pilot.plan = "wait";
    pilot.until(() => npc.getCombat().getHitQueue().pendingHits.length === 0);
    assert.equal(npc.getHitpoints() < full, spell);
    pilot.back().kill();
    assert.deepEqual(done(client.player), without(...lost), `after a spell: ${spell}`);
  }
});

test("a second spell in a row on the Judge is the wrong style", (t) => {
  const client = login(t);
  const pilot = new Pilot(client).exile().turnPrayers();
  const { npc } = pilot.fight.judge;
  const left = npc.getHitpoints();
  assert.ok(left < npc.getDefinition().getHitpoints(), "the first lands");
  client.player.getCombat().castSpellOn(npc, core.CombatSpells.INFERIOR_DEMONBANE);
  pilot.until(() => npc.getCombat().getHitQueue().pendingHits.length > 0);
  pilot.plan = "wait";
  client.player.getCombat().reset();
  pilot.until(() => npc.getCombat().getHitQueue().pendingHits.length === 0);
  assert.equal(npc.getHitpoints(), left, "prayed against");
  // On with melee: a spell more would be wrong again.
  pilot.finish(npc);
  pilot.until(() => pilot.fight.state === "fighting").kill();
  assert.deepEqual(done(client.player), without(BACK, PERFECT));
});

for (const plan of ["surge", "fireball"]) {
  test(`the Judge's ${plan}, once an exile: one instance of damage keeps Back so soon?, but it is fire`, (t) => {
    const client = login(t);
    // A surge can take 0, no damage at all; the next would leave time for the cavern's shake.
    const { randomInt } = Hits;
    const { maxHit } = Common.data.judge.surge;
    t.mock.method(Hits, "randomInt", (least, most) => randomInt(most === maxHit ? 1 : least, most));
    const pilot = new Pilot(client).exile();
    pilot.plan = plan;
    pilot.until(() => pilot.lost > 0);
    assert.equal(hurtInExile(client.player), 1);
    pilot.back().kill();
    assert.equal(hurtInExile(client.player), 0);
    assert.deepEqual(done(client.player), without(FIRE, PERFECT));
  });
}

test("the cavern's shake, which no play avoids: once in each exile loses nothing, twice in one loses Back so soon?", (t) => {
  for (const [shakes, lost] of [[[1, 1], []], [[1, 2], [BACK, PERFECT]]]) {
    const client = login(t);
    const pilot = new Pilot(client);
    for (const wanted of shakes) {
      pilot.exile();
      pilot.plan = "wait";
      let felt = 0;
      pilot.until(() => {
        felt += pilot.lost >= SHAKE ? 1 : 0;
        return felt === wanted;
      });
      assert.equal(hurtInExile(client.player), 1);
      pilot.back();
    }
    pilot.kill();
    assert.deepEqual(done(client.player), without(...lost), String(shakes));
  }
});

test("a poison splat is an instance of damage of the exile: alone it loses nothing, with a shake Back so soon?", (t) => {
  for (const [shaken, lost] of [[false, []], [true, [BACK, PERFECT]]]) {
    const client = login(t);
    const pilot = new Pilot(client, { immune: false });
    // Poisoned a splat's wait (30 ticks) before the Judge's first casts, ahead of the shake on its fifth.
    pilot.until(() => pilot.fight.state === "fighting");
    core.CombatFactory.poisonEntity(client.player, 100);
    pilot.play(10).exile();
    pilot.plan = "wait";
    const queue = client.player.getCombat().getHitQueue();
    assert.equal(queue.getPoisonSplatCount(), 0);
    pilot.until(() => queue.getPoisonSplatCount() > 0);
    assert.equal(hurtInExile(client.player), 0, "the splat comes after the fight's own turn");
    pilot.step();
    assert.equal(hurtInExile(client.player), 1);
    client.player.setPoisonDamage(0);
    if (shaken) pilot.until(() => pilot.lost >= SHAKE);
    pilot.back().kill();
    assert.deepEqual(done(client.player), without(...lost), `shaken: ${shaken}`);
  }
});

// ------------------------------------------------------------------ food and potions

test("plain pizza, whole and half, and Hitpoints that come back by themselves keep No toppings, no drinks, thanks", (t) => {
  const client = login(t);
  const { player } = client;
  // One comes back every 100 ticks: most of the wait is before the challenge, so it is well ahead of the first flares'
  // explosion (over 70 ticks into a phase, for more than is left here).
  enter(player);
  tick(50);
  const pilot = new Pilot(client, { hitpoints: 40 });
  pilot.until(() => pilot.fight.state === "fighting");
  let hitpoints = player.getHitpoints();
  pilot.use("PLAIN_PIZZA");
  assert.equal(player.getHitpoints(), hitpoints + 7);
  pilot.play(4).use("_1_2_PLAIN_PIZZA");
  assert.equal(player.getHitpoints(), hitpoints + 14);
  hitpoints = player.getHitpoints();
  pilot.until(() => {
    const gained = player.getHitpoints() - hitpoints;
    hitpoints += gained;
    return gained === 1;
  }, 60);
  pilot.kill({ flare: false });
  assert.ok(done(player).includes(PIZZA));
});

test("a Hitpoints level gained in the fight heals nobody", (t) => {
  const client = login(t);
  const { player } = client;
  const { HITPOINTS } = core.Skill;
  const skills = player.getSkillManager();
  const pilot = new Pilot(client, { hitpoints: 50 }).exile();
  skills.setMaxLevel(HITPOINTS, 90);
  skills.setExperience(HITPOINTS, core.SkillManager.getExperienceForLevel(91) - 1);
  // The experience of a spell on the Judge, which never misses.
  const hitpoints = player.getHitpoints();
  pilot.turnPrayers();
  assert.equal(skills.getMaxLevel(HITPOINTS), 91);
  assert.ok(player.getHitpoints() > hitpoints, "a hitpoint with the level");
  // The level-up boxes, continued: they block the next spell.
  while (player.hasBlockingInterface()) player.getDialogueManager().advance();
  pilot.finish(pilot.fight.judge.npc);
  pilot.back("wait").kill({ flare: false });
  assert.ok(done(player).includes(PIZZA));
});

for (const [what, item] of [["a shark", "SHARK"], ["pizza with a topping", "ANCHOVY_PIZZA"], ["a potion", "PRAYER_POTION_4_"], ["a hunter's mix", "RUBY_HARVEST_MIX_2_"]]) {
  test(`${what} in the fight only loses No toppings, no drinks, thanks; before it or after Yama has fallen, nothing`, (t) => {
    const client = login(t);
    const { player } = client;
    const pilot = new Pilot(client, { hitpoints: 60 });
    pilot.play(4).use(item);
    pilot.kill();
    assert.deepEqual(done(player), without(PIZZA));

    pilot.leave();
    pilot.set("HITPOINTS", 40);
    pilot.use(item);
    const again = new Pilot(client, { hitpoints: 60, immune: false });
    again.kill({ falling: () => again.use(item) });
    assert.deepEqual(done(player), FLAWLESS);
  });
}

test("a special attack that heals loses No toppings, no drinks, thanks", (t) => {
  const client = login(t);
  const { player } = client;
  // On the Judge, which it never misses.
  const pilot = new Pilot(client, { hitpoints: 60 }).exile().turnPrayers();
  pilot.wield("SARADOMIN_GODSWORD");
  pilot.armSpecial();
  pilot.plan = "melee";
  pilot.until(() => pilot.lost <= -10, 20);
  player.getCombat().reset();
  pilot.kill();
  assert.deepEqual(done(player), without(PIZZA));
});

// ------------------------------------------------------------------ contracts

test("Contractually Unbound: his six contracts that aren't for an acquisition", (t) => {
  const earned = [];
  for (const [key, contract] of Object.entries(Common.data.contracts.list)) {
    const client = login(t);
    new Pilot(client, { contract: key }).kill({ flare: false });
    assert.ok(client.lines.some((line) => line.includes("fulfilled")), key);
    if (done(client.player).includes(CONTRACT)) earned.push(contract.name);
  }
  assert.deepEqual(earned.sort(), [
    "Contract of Bloodied Blows", "Contract of Divine Severance", "Contract of Familiar Acquisition",
    "Contract of Forfeit Breath", "Contract of Glyphic Attenuation", "Contract of Sensory Clouding",
  ]);
});

// ------------------------------------------------------------------ speed

// ---------------------------------------------------------------- his poison

/** The poison varp's value for a first hit of 20: five a point of damage. */
const POISON = 100;

/** His next standard attack's hit, just landed; `each` runs on every tick it is in the air. */
function landed(pilot, each = () => {}) {
  const inTheAir = () => pilot.player.getCombat().getHitQueue().pendingHits.find(({ hit }) => hit.__yamaStrike)?.hit;
  pilot.until(() => inTheAir());
  const hit = inTheAir();
  each(hit);
  pilot.until(() => {
    const flying = inTheAir() === hit;
    if (flying) each(hit);
    return !flying;
  });
  return hit;
}

test("a cast that beats the player's defence poisons from 20 the tick after it lands, blocked to a 0 or not (rsprox 788, 3284)", (t) => {
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const client = login(t);
  const pilot = new Pilot(client, { immune: false });
  for (let i = 0; i < 12; i++) {
    const hit = landed(pilot);
    assert.equal(hit.getTotalDamage(), 0, "prayed against");
    assert.equal(client.player.getPoisonDamage(), 0, `not yet, nor the shared first hit of 6 (${i})`);
    pilot.play(1);
    assert.equal(client.player.getPoisonDamage(), POISON, `attack ${i}`);
    client.player.setPoisonDamage(0);
  }
});

test("an attack that misses doesn't poison", (t) => {
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  const client = login(t);
  const pilot = new Pilot(client, { immune: false });
  for (let i = 0; i < 12; i++) {
    landed(pilot);
    pilot.play(1);
    assert.equal(client.player.getPoisonDamage(), 0, `attack ${i}`);
  }
});

test("a swing poisons as it starts, a tick before it lands, unless it misses (rsprox 241/900090 ticks 273, 305, 383, 415)", (t) => {
  let accurate = true;
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => accurate);
  const client = login(t);
  const pilot = new Pilot(client, { immune: false });
  pilot.close = true;
  const swing = () => client.player.getCombat().getHitQueue().pendingHits.find(({ hit }) => hit.__yamaStrike?.style === "melee")?.hit;
  for (let i = 0; i < 8; i++) {
    accurate = i % 2 === 0;
    pilot.until(() => !swing());
    client.player.setPoisonDamage(0);
    // A cast before he has come near poisons too, but a tick after it lands.
    pilot.until(() => { if (!swing()) client.player.setPoisonDamage(0); return swing(); });
    const hit = swing();
    assert.equal(hit.isAccurate(), accurate);
    assert.equal(client.player.getPoisonDamage(), accurate ? POISON : 0, `swing ${i}, still to land`);
    client.player.setPoisonDamage(0);
    pilot.play(2);
    assert.notEqual(swing(), hit, "landed");
    assert.equal(client.player.getPoisonDamage(), 0, `swing ${i}, not again as it lands`);
  }
});

for (const [slip, element] of [["rockfall", "fire"], ["spike", "shadow"]]) {
  test(`phase 1's ${slip} poisons from 20 the tick after it hurts, and not when a glyph takes it (rsprox 241/900090 ticks 223, 255)`, (t) => {
    // His standard attacks miss, so that only the special can poison.
    t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
    const client = login(t);
    const pilot = new Pilot(client, { immune: false });
    const blocked = t.mock.method(Glyphs, "blocked");
    const taken = () => blocked.mock.calls.filter(({ arguments: [fight, by] }) => fight === pilot.fight && by === element).length;
    pilot.until(() => taken() > 0).play(2);
    assert.equal(client.player.getPoisonDamage(), 0, "a glyph took it");
    pilot.slip = slip;
    pilot.until(() => pilot.slipped);
    assert.equal(pilot.fight.phase, 1);
    assert.equal(client.player.getPoisonDamage(), 0, "not yet");
    pilot.play(1);
    assert.equal(client.player.getPoisonDamage(), POISON);
  });
}

test("an attack that a glyph takes doesn't poison (rsprox 788 tick 25476)", (t) => {
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const client = login(t);
  const pilot = new Pilot(client, { immune: false });
  let taken = 0;
  for (let i = 0; i < 20 && taken < 3; i++) {
    const hit = landed(pilot, ({ __yamaStrike: { source } }) => { pilot.glyphFor = source; });
    pilot.play(1);
    // Its own splat, not a plain 0's: the attack met the glyph and not the prayer.
    const met = hit.getHits()[0].getSplatType(true) === Common.data.glyphs.blockSplat.mine;
    assert.equal(client.player.getPoisonDamage(), met ? 0 : POISON, `attack ${i}`);
    client.player.setPoisonDamage(0);
    if (met) taken++;
  }
  assert.equal(taken, 3);
});

const speeds = (player) => done(player).filter((task) => SPEED.includes(task));
const seconds = (text) => text.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/** One more kill, `ticks` long. */
function killIn(client, ticks) {
  const pilot = new Pilot(client);
  pilot.kill({ ticks, flare: false });
  const shown = client.lines.filter((line) => line.startsWith("Fight duration: ")).at(-1);
  assert.equal(seconds(/(\d+:\d\d)/.exec(shown)[1]), Math.round(ticks * 0.6));
  pilot.leave();
}

/** Logged out, saved, and in again on what was saved. */
async function relog(t, { player, name }) {
  World.getPlayers().remove(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return login(t, name);
}

test("the eight kills of rsprox 3285 earn the speed tasks on the kills they did there", (t) => {
  const client = login(t);
  const earned = [];
  for (const time of ["3:55", "3:31", "2:47", "2:43", "2:52", "2:47", "2:37", "2:34"]) {
    killIn(client, Math.round(seconds(time) / 0.6));
    earned.push(speeds(client.player).length);
  }
  assert.deepEqual(earned, [0, 0, 0, 1, 2, 2, 2, 2]);
});

test("the average is of the last four kills, strictly under, through a relog, an escape and a death", async (t) => {
  let client = login(t);
  killIn(client, 363);
  killIn(client, 363);
  client = await relog(t, client);
  killIn(client, 364);
  const fled = new Pilot(client);
  fled.until(() => fled.fight.state === "fighting").fight.flee();
  killIn(client, 364);
  assert.deepEqual(speeds(client.player), [], "1454 ticks: 218.1 seconds");
  const doomed = new Pilot(client);
  doomed.until(() => doomed.fight.state === "fighting");
  client.player.setHitpoints(0);
  tick(20);
  assert.equal(Domain.sessionOf(client.player)?.fight ?? null, null);
  assert.ok(client.player.getHitpoints() > 0, "alive again");
  client = await relog(t, client);
  killIn(client, 362);
  assert.deepEqual(speeds(client.player), [SPEED[0]], "1453 ticks: 217.95 seconds, without the first kill");
});

test("three fast kills are not enough, a fourth earns all three", (t) => {
  const client = login(t);
  for (let i = 0; i < 3; i++) killIn(client, 250);
  assert.deepEqual(speeds(client.player), []);
  killIn(client, 250);
  assert.deepEqual(speeds(client.player), SPEED);
});
