/**
 * A battle from both captains' last Accept to its result: two minutes to prepare behind the wall, safe deaths, the
 * jail, and the ways out of it. Modes that let fighters come back do so through the Challenge portal, as they came.
 * No rewards and no copies of anybody's items. What no recording settles (withdrawing, disconnecting, an empty arena,
 * where fighters land) is listed in docs/clan-wars.md.
 */
const C = require("./Common.ClanWars");
const Screens = require("./Screens.ClanWars");
const Capes = require("./Capes.ClanWars");
const Layout = require("./Layout.ClanWars");
const Rules = require("./Rules.ClanWars");
const Viewing = require("./Viewing.ClanWars");
const Restrictions = require("./Restrictions.ClanWars");
const Keeping = require("./Keeping.ClanWars");
const Oddskull = require("./Oddskull.ClanWars");
const Hill = require("./Hill.ClanWars");
const Symbols = require("./Symbols.ClanWars");
const Ghasts = require("./Ghasts.ClanWars");
const Entering = require("../../combat/EnteringInCombat");
const PREPARATION_TICKS = 200;
// Wiki and enum 2339: 60 seconds.
const REJOIN_DELAY_TICKS = 100;
/**
 * How long somebody who took the jail's portal counts as still in the battle: long enough to sit out the 60 seconds
 * and walk back in, so a side whose only fighter is on the way back has not left. TSPS choice.
 */
const RETURN_TICKS = 200;
const TEAM_FULL = "Your team has reached the agreed fighter cap.";
const NOT_NOW = "You cannot enter this battle now.";
// Rev242 varbits4290/4291 are 16 bits; HUD script595 renders this value as "Lots!".
const MAX_HUD_KILLS = 65535;
const active = new Set();
const dying = new Map();
const joining = new Map();
let Arena;

function arenaClass() {
  if (Arena) return Arena;
  Arena = class ClanWarsArena extends C.core.TemplatedInstanceArea {
    constructor(game) {
      super(game.layout.width ?? game.layout.size, game.layout.height ?? game.layout.size);
      this.pluginName = "ClanWars";
      this.game = game;
      const { origin, planes } = game.layout;
      for (const plane of planes) for (let x = 0; x < this.widthChunks; x++) for (let y = 0; y < this.heightChunks; y++) {
        this.setChunk(plane, x, y, { sourceChunkX: origin[0] / 8 + x,
          sourceChunkY: origin[1] / 8 + y, sourcePlane: plane, rotation: 0 });
      }
    }
    at(tile) { return this.tile(tile[0] - this.game.layout.origin[0], tile[1] - this.game.layout.origin[1], tile[2]); }
    getName() { return "Clan Wars"; }
    isMulti() { return true; }
    canAttack(attacker, target, method) {
      if (attacker.isPlayer() && !Oddskull.canAttack(this.game, attacker)) return false;
      if (!attacker.isPlayer() || !target.isPlayer()) {
        return (this.game.symbols ? Symbols : Ghasts).canAttack(this.game, attacker, target, method);
      }
      if (this.game.phase !== "combat" || this.game.expired()
        || attacker.getArea() !== this || target.getArea() !== this) return false;
      const a = this.game.fighters.get(attacker), b = this.game.fighters.get(target);
      if (a == null || b == null || a === b) return false;
      return Restrictions.canAttack(attacker, target, method, this.game.rules);
    }
    /** Single Spells: "multi-target attacks (such as chinchompas) will hit only one target" (enum 932). */
    canHitSecondary(attacker) { return attacker.isPlayer() && this.game.rules.singlespells === 1 ? false : null; }
    canFreeze(target) {
      const game = this.game;
      if (game.rules.freezing !== 1 || game.phase !== "combat" || game.expired()
        || game.area !== this || this.isDestroyed() || !target.isPlayer() || !C.live(target)
        || target.getArea() !== this || target.getPrivateArea() !== this
        || C.matches.get(target) !== game || game.jailed.has(target) || game.viewers.has(target)) return null;
      const side = game.members.get(target);
      // Target-owned TSPS policy: source metadata does not grant or remove protection.
      return (side === 0 || side === 1) && game.fighters.get(target) === side ? false : null;
    }
    npcAggression(player, npc) { return Ghasts.aggression(this.game, player, npc); }
    npcAggressionTolerance(player, npc) { return Ghasts.aggression(this.game, player, npc); }
    process(mobile) {
      if (mobile.isNpc()) for (const unit of [Ghasts, Oddskull, Symbols]) unit.registered(this.game, mobile.getAsNpc());
    }
    canTeleport() { return false; }
    canTrade() { return false; }
    postLeave(mobile, logout) {
      if (mobile.isPlayer()) this.game.remove(mobile.getAsPlayer(), logout);
      else if (mobile.isNpc()) { Ghasts.left(this.game, mobile.getAsNpc()); Oddskull.left(this.game, mobile.getAsNpc()); }
      this.detach(mobile);
      mobile.setArea(null);
      // Match lifetime is owned by Game, including empty staging and pending safe deaths.
    }
  };
  return Arena;
}

/** Says why, and answers false: one line for each refusal. */
function refused(player, message) {
  player.sendMessage(message);
  return false;
}

function changedBit(player, name, value) {
  const id = C.core.CacheDefinitions.getVarbitId(name);
  if (id != null && player.getPacketSender().getVarbit(id) === value) return;
  C.bit(player, name, value);
}

function hud(game, player) {
  C.bit(player, "clanwars_useclansystem", C.isClan(game.channelKeys[game.members.get(player)]) ? 1 : 0);
  C.bit(player, "clanwars_wincondition", game.rules.wincondition);
  C.bit(player, "clanwars_kills_1", Math.min(MAX_HUD_KILLS, game.kills[0]));
  C.bit(player, "clanwars_kills_2", Math.min(MAX_HUD_KILLS, game.kills[1]));
  C.bit(player, "clanwars_points_1", game.points[0]);
  C.bit(player, "clanwars_points_2", game.points[1]);
  C.bit(player, "clanwars_timeremaining", game.timeRemaining());
  C.bit(player, "clanwars_myteam", game.members.get(player) + 1);
  C.bit(player, "clanwars_players_1", [...game.fighters.values()].filter((side) => side === 0).length);
  C.bit(player, "clanwars_players_2", [...game.fighters.values()].filter((side) => side === 1).length);
  C.bit(player, "clanwars_accept", 1);
  C.bit(player, "clanwars_countdown", game.phase === "staging" ? Math.max(0, game.starts - C.now()) : 0);
  player.getPacketSender().sendSubInterface(C.uid("toplevel_osrs_stretch:overlay_hud"), C.group("clanwars_hud"), 1);
}

class Game {
  constructor(session) {
    this.rules = Object.freeze({ ...session.rules });
    this.layout = Layout.get(this.rules.arena);
    if (!this.layout) throw new Error("Unsupported Clan Wars arena");
    this.channelKeys = session.channelKeys.slice();
    this.members = new Map();
    this.fighters = new Map();
    this.jailed = new Set();
    /** In the jail to watch: here after the fighting closed to them, so no part of either side. */
    this.observers = new Set();
    /** Left by the jail's portal to come back in: player -> { side, until }. */
    this.returning = new Map();
    this.returnAt = new Map();
    this.viewers = new Set();
    this.kills = [0, 0];
    this.points = [0, 0];
    this.phase = "staging";
    this.starts = C.now() + PREPARATION_TICKS;
    this.ends = null;
    this.area = new (arenaClass())(this);
    this.walls = this.layout.barrier ? this.buildWall() : [];
    this.task = new (class extends C.core.Task {
      constructor(game) { super(1, false); this.game = game; }
      execute() { if (this.game.phase === "over") this.stop(); else this.game.tick(); }
    })(this);
    C.core.TaskManager.submit(this.task);
  }
  buildWall() {
    const { barrier, barrierAxis, barrierX, barrierY, barrierFace, barrierRanges, barrierSkipBlocked } = this.layout;
    const id = C.loc(barrier), walls = [];
    for (const [start, end] of barrierRanges) for (let coordinate = start; coordinate <= end; coordinate++) {
      const at = this.area.at(barrierAxis === "x" ? [barrierX, coordinate, 0] : [coordinate, barrierY, 0]);
      // Solid template trees already close these tiles. Overlaying them would
      // clear shared loc bits when the temporary barrier is deregistered.
      if (barrierSkipBlocked && C.core.RegionManager.blocked(at, this.area)) continue;
      const wall = new C.core.GameObject(id, at, 10, barrierFace ?? 0, this.area);
      // Sylvan's blocked check already built the lazy collision grid. Native
      // registration must now add clipping; Plateau retains its original lazy route.
      C.core.ObjectManager.register(wall, barrierSkipBlocked);
      walls.push(wall);
    }
    return walls;
  }
  /** The side a player would be on: that of the first of their groups which agreed this battle. */
  sideOf(player) {
    const group = C.teams(player).find(({ key }) => this.channelKeys.includes(key));
    return group ? this.channelKeys.indexOf(group.key) : -1;
  }
  /** Fighters of a side, with those in the jail or on their way back from it, who keep their place. */
  seats(side) {
    const holds = (seat) => seat === side;
    return [...this.members].filter(([player, seat]) => holds(seat) && !this.observers.has(player)).length
      + [...this.returning.values()].filter((seat) => holds(seat.side)).length;
  }
  hasRoom(player, side) { return this.returning.get(player)?.side === side || this.seats(side) < Rules.teamCap(this.rules); }
  /** Whether the Challenge portal lets the player in to fight; otherwise it lets them in to watch. */
  canFight(player) {
    const side = this.sideOf(player);
    return side >= 0 && this.canJoin() && this.hasRoom(player, side);
  }
  admissible(player) {
    return this.phase !== "over" && !dying.has(player) && !this.members.has(player) && !C.matches.has(player)
      && C.inLobby(player) && player.getHitpoints() > 0 && !player.busy();
  }
  enter(player) {
    const side = this.sideOf(player);
    if (side < 0 || !this.canJoin() || !this.admissible(player)) return refused(player, NOT_NOW);
    if (!this.returnReady(player)) return false;
    if (!this.hasRoom(player, side)) return refused(player, TEAM_FULL);
    this.returning.delete(player);
    this.fighters.set(player, side);
    this.admit(player, side, this.layout.landings[side]);
    player.getPacketSender().sendPlayerOption(1, "Attack", true);
    return true;
  }
  /**
   * Wiki, Challenge portal rev 15368084: it "is also used to observe an ongoing battle". Where to is not recorded: the
   * watcher joins their own side's jail, which has the viewing orbs.
   */
  observe(player) {
    const side = this.sideOf(player);
    if (side < 0 || this.phase !== "combat" || !this.admissible(player)) return refused(player, NOT_NOW);
    this.observers.add(player);
    this.jailed.add(player);
    this.admit(player, side, this.layout.jails[side]);
    return true;
  }
  /** Fighters and watchers alike: no hit follows them in, and nothing the terms forbid is still running. */
  admit(player, side, tile) {
    Restrictions.discardQueuedHits(player);
    Restrictions.prepare(player, this.rules);
    this.members.set(player, side);
    C.matches.set(player, this);
    player.setAttribute(C.IN_MATCH_ATTRIBUTE, true);
    Keeping.arrive(player);
    Capes.wear(player, side);
    player.getCombat().reset();
    this.area.enter(player);
    player.moveTo(this.area.at(tile));
    hud(this, player);
  }
  canJoin() {
    return this.phase === "staging" && C.now() < this.starts
      || this.phase === "combat" && Rules.respawns(this.rules) && !this.expired();
  }
  expired() { return this.phase === "combat" && this.ends != null && C.now() >= this.ends; }
  timeRemaining() {
    if (this.phase === "staging") return Rules.timeLimitTicks(this.rules);
    return this.phase === "combat" && this.ends != null ? Math.max(0, this.ends - C.now()) : 0;
  }
  expire() {
    if (!this.expired()) return false;
    // Exact-deadline callbacks do not add kills or channel-leave penalties.
    // This cutoff and an equal-score draw are explicit, uncaptured policies.
    this.finish(this.kills[0] === this.kills[1] ? null : this.kills[0] > this.kills[1] ? 0 : 1);
    return true;
  }
  score(side) {
    if (this.expire() || this.phase !== "combat" || !Rules.respawns(this.rules)) return;
    this.kills[side]++;
    const target = Rules.killTarget(this.rules);
    if (target && this.kills[side] >= target) this.finish(side);
  }
  returnReady(player) {
    const key = player.getLongUsername();
    const until = this.returnAt.get(key);
    if (until != null && C.now() < until) {
      player.sendMessage("You must wait 60 seconds after death before returning to this Clan Wars battle.");
      return false;
    }
    this.returnAt.delete(key);
    return true;
  }
  holdDeath(player, scoreResolved = true) {
    let state = dying.get(player);
    if (!state) {
      state = { game: this, side: this.members.get(player), wasFighter: this.fighters.has(player), scoreResolved };
      dying.set(player, state);
    }
    return state;
  }
  /** Wiki, Portal (Clan Wars) rev 15201299: "Returns you to the lobby area." */
  leaveJail(player) {
    const side = this.members.get(player);
    const comesBack = this.phase === "combat" && Rules.respawns(this.rules) && !this.observers.has(player);
    this.remove(player, false);
    if (comesBack) this.returning.set(player, { side, until: C.now() + RETURN_TICKS });
  }
  forgetReturning() {
    for (const [player, { side, until }] of this.returning) {
      if (C.now() >= until || !C.live(player) || !C.team(player, this.channelKeys[side])) this.returning.delete(player);
    }
  }
  channelLeft(player) {
    const side = this.members.get(player);
    if (side == null || this.expire()) return;
    if (this.fighters.has(player)) {
      // Retain a real queued death's eligibility before removing its membership.
      // A counted departure resolves it before score() can finish the match.
      if (player.isDyingReturn()) this.holdDeath(player, this.rules.leavingcc === 0);
      if (this.rules.leavingcc === 0) this.score(1 - side);
    }
    this.remove(player, false);
  }
  tick() {
    if (this.expire()) return;
    for (const [player, offer] of joining) {
      if (offer.game === this && !currentOffer(player, offer)) lapse(player, offer);
    }
    Viewing.tick(this);
    this.forgetReturning();
    for (const [player, side] of this.members) {
      if (!C.team(player, this.channelKeys[side])) this.channelLeft(player);
      if (this.phase === "over") return;
    }
    if (this.phase === "staging" && C.now() >= this.starts) {
      if (!Ghasts.prepare(this)) {
        for (const player of this.members.keys()) player.sendMessage("This Clan Wars battle could not start. Please try a new challenge.");
        return this.finish(null);
      }
      this.phase = "combat";
      const duration = Rules.timeLimitTicks(this.rules);
      this.ends = duration ? C.now() + duration : null;
      for (const wall of this.walls) C.core.ObjectManager.deregister(wall, true);
      this.walls = [];
      Symbols.prepare(this);
      Hill.prepare(this);
      if (!Oddskull.prepare(this)) return;
      for (const player of this.members.keys()) player.sendMessage("The Clan Wars battle has begun.");
    }
    if (this.phase === "combat") {
      if (!Ghasts.reconcile(this)) {
        for (const player of this.members.keys()) player.sendMessage("This Clan Wars battle could not continue. Please try a new challenge.");
        return this.finish(null);
      }
      if (Rules.respawns(this.rules)) {
        // The jailed, the dying and those on their way back are still in it: a 1v1
        // must not end with its first kill.
        const manned = [0, 1].filter((side) => this.seats(side) > 0);
        if (manned.length < 2) return this.finish(manned.length ? manned[0] : null);
      } else {
        // Wiki/enum928: Kill all loses at zero; Ignore 5 loses at five or fewer.
        // Sample both sides together only in combat (including its first tick).
        // Both-low as a neutral draw and this phase boundary are explicit policies.
        const counts = [0, 0];
        for (const side of this.fighters.values()) counts[side]++;
        const limit = Rules.STRAGGLER_LIMITS[this.rules.stragglers];
        const lost = counts.map((count) => count <= limit);
        if (lost[0] || lost[1]) return this.finish(lost[0] ? lost[1] ? null : 1 : 0);
      }
    }
    if (this.phase === "combat") Symbols.tick(this);
    if (this.phase === "combat") Hill.tick(this);
    if (this.phase === "combat") Oddskull.tick(this);
    if (this.phase === "over") return;
    const fighters = [0, 0];
    for (const team of this.fighters.values()) fighters[team]++;
    const values = {
      clanwars_points_1: this.points[0],
      clanwars_points_2: this.points[1],
      clanwars_countdown: this.phase === "staging" ? Math.max(0, this.starts - C.now()) : 0,
      clanwars_kills_1: Math.min(MAX_HUD_KILLS, this.kills[0]),
      clanwars_kills_2: Math.min(MAX_HUD_KILLS, this.kills[1]),
      clanwars_timeremaining: this.timeRemaining(),
      clanwars_players_1: fighters[0],
      clanwars_players_2: fighters[1],
    };
    // hud() sends every value on entry and respawn; per tick only the changed ones go.
    for (const player of this.members.keys()) {
      for (const [name, value] of Object.entries(values)) changedBit(player, name, value);
    }
  }
  eliminate(player) {
    Oddskull.release(this, player);
    Restrictions.discardQueuedHits(player);
    Viewing.stop(player); this.fighters.delete(player); Ghasts.playerLeft(this, player); player.getCombat().reset();
  }
  remove(player, logout) {
    if (!this.members.has(player)) return;
    // A lethal hit queues its task before player:dying. Preserve safe-death
    // ownership before any departure deletes membership, including match finish.
    if (player.isDyingReturn() && !dying.has(player)) {
      // Other removal paths retain their existing score outcome; this backup owns safety.
      this.holdDeath(player);
    }
    Viewing.stop(player, false);
    this.eliminate(player);
    player.getCombat().setUnderAttack(null); // The battle's fight is over: they can enter the next activity at once.
    this.jailed.delete(player);
    this.observers.delete(player);
    this.members.delete(player);
    C.matches.delete(player);
    player.setAttribute(C.IN_MATCH_ATTRIBUTE, false);
    Capes.remove(player);
    player.getPacketSender().closeSubInterface(C.uid("toplevel_osrs_stretch:overlay_hud"));
    player.getPacketSender().sendPlayerOption(1, "", true);
    C.bit(player, "clanwars_accept", 0);
    for (const name of ["clanwars_myteam", "clanwars_wincondition", "clanwars_countdown", "clanwars_timeremaining", "clanwars_players_1", "clanwars_players_2", "clanwars_kills_1", "clanwars_kills_2", "clanwars_points_1", "clanwars_points_2"]) C.bit(player, name, 0);
    // Remove ownership before moving so Area.leave can safely re-enter without recursion.
    this.area.leave(player, logout);
    if (logout) player.setLocation(C.location(C.RETURN));
    else player.moveTo(C.location(C.RETURN));
    // Logging out too, before the save. A queued death keeps its own reset; restoring Hitpoints under it would race the
    // death task.
    if (!player.isDyingReturn()) Keeping.restore(player);
  }
  finish(winner) {
    if (this.phase === "over") return;
    this.phase = "over";
    Oddskull.stop(this);
    Ghasts.stop(this);
    Symbols.stop(this);
    this.returnAt.clear();
    this.returning.clear();
    this.task.stop();
    active.delete(this);
    for (const [player, offer] of joining) if (offer.game === this) {
      const current = Screens.intact(offer.screen);
      dismiss(player);
      if (current) player.sendMessage("This Clan Wars battle has ended.");
    }
    for (const key of this.channelKeys) if (C.channelGames.get(key) === this) C.channelGames.delete(key);
    const recipients = [...this.members.entries()];
    for (const [player, side] of recipients) {
      this.remove(player, false);
      player.getPacketSender().sendInterface(C.group("clanwars_gameover"));
      player.getPacketSender().sendClientScript(592, winner === side ? 1 : 0,
        winner == null ? "The battle ended without a winner." : winner === side ? "Your team won the battle." : "Your team lost the battle.");
    }
    // Dying players retain safe-death ownership independently; their final callback returns
    // to the lobby even if the match has already ended, with no inventory reconstruction.
    this.area.destroy();
  }
}

function start(session) {
  if (!Rules.validate(session.rules) || Rules.conflict(session.rules) || session.channelKeys.some((key) => C.channelGames.has(key))) return false;
  const game = new Game(session);
  active.add(game);
  for (const key of game.channelKeys) {
    C.channelGames.set(key, game);
    for (const player of C.groupByKey(key)?.members ?? []) {
      player.sendMessage(`Your ${C.isClan(key) ? "clan" : "chat-channel"} has agreed a Clan Wars battle. Enter the purple portal within two minutes.`);
    }
  }
  return game;
}
function enter({ player }) {
  if (!C.inLobby(player) || C.negotiations.has(player)) return false;
  // A team may enter its next battle straight from the last result.
  if (!Screens.available(player)) return true;
  if (player.busy() && player.getInterfaceId() !== C.group("clanwars_gameover")) return true;
  const teams = C.teams(player);
  const game = teams.map((team) => C.channelGames.get(team.key)).find(Boolean);
  if (!game) {
    player.sendMessage(teams.length ? "Your team has no Clan Wars battle to join."
      : "You must be in a chat-channel or a clan channel to join a Clan Wars battle.");
    return true;
  }
  const watch = !game.canFight(player);
  if (watch && game.phase !== "combat") {
    player.sendMessage(TEAM_FULL);
    return true;
  }
  const offer = {
    game, watch, side: game.sideOf(player),
    screen: Screens.open(player, C.group("clanwars_confirm")),
  };
  joining.set(player, offer);
  paintOffer(player, offer);
  return true;
}
function paintOffer(player, { game, watch }) {
  const sender = player.getPacketSender();
  sender.sendString(watch ? "Observe Clan Wars" : "Join Clan Wars", C.uid("clanwars_confirm:title"));
  sender.sendClientScript(554, 1, (watch ? "You can't join the fighting now, but you can watch the battle.<br><br>" : "") + Rules.summary(game.rules));
}
function currentOffer(player, { game, side, screen }) {
  return !C.negotiations.has(player) && Screens.intact(screen) && game.sideOf(player) === side;
}
function dismiss(player) {
  const offer = joining.get(player);
  if (!offer) return;
  joining.delete(player);
  Screens.close(offer.screen);
}
/** An offer that no longer stands. Whoever left their side with the screen still open is told why it closed. */
function lapse(player, { game, screen }) {
  const lost = !C.negotiations.has(player) && Screens.intact(screen) && game.sideOf(player) < 0;
  dismiss(player);
  if (lost) player.sendMessage(NOT_NOW);
}
function redrawOffer({ player }) {
  const offer = joining.get(player);
  if (!offer) return;
  if (!currentOffer(player, offer)) return lapse(player, offer);
  Screens.redraw(offer.screen, () => paintOffer(player, offer));
}
function joinClicked(event) {
  const { player } = event, offer = joining.get(player);
  if (!offer || event.groupId !== C.group("clanwars_confirm")) return;
  if (!Screens.consistent(event)) return;
  if (!currentOffer(player, offer)) {
    // A channel change and Accept can arrive together. Preserve the cap
    // explanation without transferring consent to the player's other side.
    const side = offer.game.sideOf(player);
    const full = Screens.intact(offer.screen) && Screens.clicked(offer.screen, event)
      && side >= 0 && side !== offer.side && !offer.game.hasRoom(player, side);
    lapse(player, offer);
    if (full) player.sendMessage(TEAM_FULL);
    return;
  }
  event.handled = true;
  if (!Screens.clicked(offer.screen, event)) return;
  const { game, watch } = offer;
  const open = active.has(game) && (watch ? game.phase === "combat" : game.canJoin());
  if (open && (event.childId !== (C.uid("clanwars_confirm:button") & 65535) || (event.opId ?? event.action) !== 1)) return;
  dismiss(player);
  if (!open) return void refused(player, NOT_NOW);
  if (Entering.refused(player)) return; // The same rule as at the other activities' entrances.
  if (watch) game.observe(player);
  else game.enter(player);
}
function joinClosed({ player, interfaceId }) {
  if (interfaceId === C.group("clanwars_confirm")) dismiss(player);
}
/** Until a death that began in a battle is over, it is that battle's, wherever the player has gone since. */
const inBattle = (player) => C.matches.has(player) || dying.has(player);
function dyingStarts({ player, killer }) {
  const held = dying.get(player);
  const game = held?.game ?? C.matches.get(player);
  if (!game || !held && !game.members.has(player)) return;
  const state = held ?? game.holdDeath(player, false);
  if (game.members.has(player)) game.eliminate(player);
  if (state.scoreResolved) return;
  state.scoreResolved = true;
  const scoringSide = game.members.get(killer);
  // Use the death task's captured damage owner, before its reset, and require an
  // opposing participant still owned by this match. Unattributed deaths award no guessed kill.
  if (state.wasFighter && scoringSide != null && scoringSide !== state.side) game.score(scoringSide);
}
function keepItems(event) {
  if (inBattle(event.player)) event.shouldDrop = false;
}
/** The Items Kept on Death screen's message. */
function deathNotice(notice) {
  if (inBattle(notice.player)) notice.place = C.DEATH_NOTICE;
}
function deathBegan({ player }) {
  if (inBattle(player)) Keeping.rememberForDeath(player);
  else Keeping.forgetDeath(player);
}
function noBones(event) { if (inBattle(event.player)) event.allow = false; }
function died(event) {
  const state = dying.get(event.player);
  if (!state) return;
  state.game.expire();
  dying.delete(event.player);
  // The completed death callback is this implementation's explicit clock anchor.
  // Wiki/cache specify 60 seconds, but not the exact death-animation phase.
  if (state.wasFighter && state.game.phase !== "over" && state.game.rules.rejoiningdelay === 1) {
    state.game.returnAt.set(event.player.getLongUsername(), C.now() + REJOIN_DELAY_TICKS);
  }
  event.handled = true;
  Keeping.giveBackAfterDeath(event.player);
  if (state.game.phase === "over" || !state.game.members.has(event.player)) event.player.moveTo(C.location(C.RETURN));
  else {
    state.game.jailed.add(event.player);
    event.player.moveTo(state.game.area.at(state.game.layout.jails[state.side]));
    hud(state.game, event.player);
  }
}
/**
 * "player:death-failed": it still ends as a battle's death does, also when it stopped before "player:dying". Once the
 * death hooks have run, the player is where `died` put them, unless another hook took the death and left the mark.
 */
function deathFailed(event) {
  const { player } = event;
  if (!event.hooksRan) {
    dyingStarts({ player, killer: null });
    died(event);
  }
  const takenElsewhere = dying.delete(player);
  if (Keeping.giveBackAfterDeath(player) && !takenElsewhere) event.handled = true;
}
function leave({ player }) { const game = C.matches.get(player); if (!game) return false; game.remove(player, false); return true; }
function forfeit(event) {
  const game = C.matches.get(event.player);
  if (!game || !Layout.owns(game, event.object, game.layout.exits)) return false;
  return leave(event);
}
function exit(event) {
  const game = C.matches.get(event.player);
  if (!game || !Layout.owns(game, event.object, [game.layout.jailPortal])) return false;
  game.leaveJail(event.player);
  return true;
}
/** Told at once by the chat-channel; a clan channel left is noticed on the next tick. */
function channelLeft({ player, channelKey }) {
  const game = C.matches.get(player);
  if (game && (channelKey == null || game.channelKeys[game.members.get(player)] === channelKey)) game.channelLeft(player);
}
function gone({ player }) {
  dismiss(player);
  const game = C.matches.get(player);
  // World's removal runs this before the logout hook that leaves the chat-channel: a fighter whose lethal hit
  // already landed keeps the kill for the other side, scored when the queued death reaches player:dying.
  if (game?.fighters.has(player) && player.isDyingReturn()) game.holdDeath(player, false);
  // A live fighter leaves the chat-channel by going, but channelLeft would then find no membership:
  // where leaving counts as a death, the other side scores here, after the removal (a finish moves members).
  const scores = game?.fighters.has(player) && !player.isDyingReturn() && game.rules.leavingcc === 0;
  const side = game?.members.get(player);
  game?.remove(player, true);
  if (scores) game.score(1 - side);
}
function recover({ player }) {
  if (player.getAttribute(C.IN_MATCH_ATTRIBUTE) !== true) return;
  player.setAttribute(C.IN_MATCH_ATTRIBUTE, false);
  player.setLocation(C.location(C.RETURN));
  Keeping.restore(player);
}
function presets(event) { if (inBattle(event.player)) { event.allow = false; event.message = "Leave Clan Wars before loading a preset."; } }
function noPvpRewards(event) {
  if (inBattle(event.victim)) event.allow = false;
}
/** The battle's own rules still decide who may attack. */
function inOneBattle({ attacker, target }) {
  const game = C.matches.get(attacker);
  return game != null && attacker.getArea() === game.area && target.getArea() === game.area;
}
/** Wiki, each (bh) weapon's page: Clan Wars is one of the places it works. */
function allowBountyHunterWeapons(event) { if (inOneBattle(event)) event.allowed = true; }
/** "combat:safe-pvp": a battle is safe on every world. Powered staves work where a place names itself: here, if the terms do. */
function describeSafePvp(event) {
  if (!inOneBattle(event)) return;
  event.safe = true;
  if (C.matches.get(event.attacker).rules.tots === 1) event.place = "Clan Wars";
}
function shutdown() { for (const game of [...active]) game.finish(null); }
function attach(api) {
  Ghasts.attach(api);
  Oddskull.attach(api);
  Symbols.attach(api);
  api.onInterfaceActionClick(joinClicked);
  api.onCustomEvent("gameframe:ready", redrawOffer);
  api.onCustomEvent("interface:closed", joinClosed);
  api.onCustomEvent("player:dying", dyingStarts);
  api.onCustomEvent("player:death-failed", deathFailed);
  api.onCustomEvent("player:death-began", deathBegan);
  api.onCustomEvent("player:death-bones", noBones);
  api.onCustomEvent("presets:can-use", presets);
  api.onCustomEvent("pvp:count-stats", noPvpRewards);
  api.onCustomEvent("bounty-hunter:weapon-area", allowBountyHunterWeapons);
  api.onCustomEvent("combat:safe-pvp", describeSafePvp);
  api.onShouldDropItemsOnDeath(keepItems);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onPlayerDeath(died);
  api.onCustomEvent("friends-chat:left", channelLeft);
  api.onPlayerDisconnect(gone);
  api.onPlayerLogout(gone);
  api.onPlayerLogin(recover);
  api.persistAttribute(C.IN_MATCH_ATTRIBUTE, false, { boundToPlace: true });
  api.onServerShutdown(shutdown);
}
module.exports = { start, enter, leave, forfeit, exit, attach, shutdown, active, dying };
