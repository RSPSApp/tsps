/**
 * An unranked duel's fight, as captured (rsprox 20261106T111454, 20261107T010112,
 * 20261107T022508, world 578; six fights):
 * - both arrive on a copy of the battle arena (region 13384's chunks, unrotated), one on each
 *   side: "Unranked Duel participation: N", pvpa_battlearea_status 1 and _longbattle 1, the
 *   build's levels and load-out, the PvP Arena HUD (761) on overlay_atmosphere and "Fight" as
 *   the player option;
 * - each counts down overhead from "10" every two ticks, the first a tick after arriving, then
 *   "FIGHT!" and "Combat has begun!"; an attack before then: "The fight has not yet begun.";
 *   the time left (pvpa_stagingarea_timeremaining, _battlearea_timeremaining) counts down from
 *   2000 ticks, sent every two;
 * - a death: both hear "<winner> has won!"; the winner "Unranked Duel wins: w / n", "The fight
 *   is over.", the duel win jingle; the loser dies, is told "Oh dear, you are dead!", stands up
 *   next to their side's portal with their hands empty and pvpa_battlearea_status 2; the
 *   trapdoor is then out of their reach ("I can't reach that!"), the portal takes them out;
 * - the trapdoor (a Gateway, Leave) during a fight: "Stay for the fight | Exit the Duel", then "Are you sure you
 *   wish to quit this Duel?" - quitting hands the opponent the win, who is told so with the wins
 *   line; the trapdoor after the fight takes the winner out;
 * - out: the Emir's Arena by that side's steps, the HUD closed, the varbits back to 0.
 * Not captured: logging out mid-fight (a forfeit, as Legacy Duels count it) and the time
 * running out (both leave, nobody wins).
 * A Legacy Duel is fought on the same arena by the players as they are: its mode has `own`, and
 * LegacyFight.DuelArena.js says what differs.
 */
const Common = require("./Common.DuelArena");
const Stash = require("./Stash.DuelArena");
const Loadouts = require("./Loadouts.DuelArena");

const HUD = "pvp_arena_hud";
const FIGHT_OPTION = 1;
const RUNE_POUCH = "pvpa_rune_replacement";

/** Fights in play, and which fight each player is in (from arrival until they leave). */
const fights = new Set();
const fightOf = new Map();
/** Deaths that began in a fight end there. */
const dying = new Map();
/** Told when a player leaves a fight, so the Emir's Arena menu can come back. */
let onLeft = () => {};

let AreaClass = null;

function areaClass() {
  if (AreaClass) return AreaClass;
  const { TemplatedInstanceArea } = Common.core;
  AreaClass = class PvpArenaBattleArea extends TemplatedInstanceArea {
    constructor(fight) {
      const { chunk: [cx, cy], size: [w, h], planes } = Common.data.arena;
      super(w, h);
      this.fight = fight;
      this.origin = [cx * 8, cy * 8];
      for (let z = 0; z < planes; z++) {
        for (let x = 0; x < w; x++) {
          for (let y = 0; y < h; y++) {
            this.setChunk(z, x, y, { sourceChunkX: cx + x, sourceChunkY: cy + y, sourcePlane: z, rotation: 0 });
          }
        }
      }
    }

    getName() {
      return "PvP Arena";
    }

    isMulti() {
      return false;
    }

    allowSummonPet() {
      return false;
    }

    /** The instance's copy of a template tile. */
    at([x, y], z = 0) {
      return this.tile(x - this.origin[0], y - this.origin[1], z);
    }

    /** The template tile an instance tile copies. */
    templateOf(location) {
      return [location.getX() - this.getBaseX() + this.origin[0], location.getY() - this.getBaseY() + this.origin[1]];
    }

    canAttack(attacker, target) {
      return this.fight.canAttack(attacker, target);
    }

    canTeleport() {
      return false;
    }

    canTrade() {
      return false;
    }

    postLeave(mobile, logout) {
      const player = Common.asPlayer(mobile);
      if (player) this.fight.left(player, logout);
      super.postLeave(mobile, logout);
    }
  };
  return AreaClass;
}

/**
 * What kind of fight it is: its label ("Unranked Duel participation"), the counters it keeps, and
 * what else it does at the result (ranked: the rank and points), a draw, and each player's leaving.
 * A mode with `own` is fought with the players' own levels and items: nothing is lent or put aside,
 * and it answers for itself in `arrive`, `begun`, `record`, `after`, `died`, `spawn`, `exit` and `mayForfeit`.
 * With `still` nobody can move in it.
 */
const UNRANKED = {
  label: "Unranked",
  participation: Common.PARTICIPATION_ATTRIBUTE,
  wins: Common.WINS_ATTRIBUTE,
};

class Fight {
  constructor(players, build, mode = UNRANKED) {
    this.players = players;
    this.build = build;
    this.mode = mode;
    this.area = new (areaClass())(this);
    this.sides = new Map(players.map((player, index) => [player, index]));
    this.elapsed = 0;
    this.begun = false;
    this.over = false;
    this.winner = null;
    /** Who gave up, if anybody did. */
    this.quitter = null;
    this.timeLeft = Common.data.fight.timeLimit;
    this.toldNotBegun = new Map();
    /** Each player's Emir's Arena tile, by their side's steps: where they leave (and any save puts them). */
    this.exits = new Map(players.map((player) => [player, mode.own ? here(player) : pick(this.side(player).exits)]));
  }

  opponentOf(player) {
    return this.players.find((p) => p !== player) ?? null;
  }

  side(player) {
    return Common.data.arena.sides[this.sides.get(player) ?? 0];
  }

  begin() {
    fights.add(this);
    for (const player of this.players) this.arrive(player);
    Common.every(() => this.tick());
  }

  arrive(player) {
    fightOf.set(player, this);
    if (this.mode.own) {
      clearCombat(player);
      player.getMovementQueue().reset();
      this.mode.arrive(this, player);
    } else this.lend(player);
    Common.varbit(player, "pvp_area_client", 1);
    Common.varbit(player, "pvpa_battlearea_longbattle", 1);
    Common.varbit(player, "pvpa_battlearea_status", 1);
    Common.api.emitCustomEvent("prayer:sync-unlocks", { player });
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    this.area.enter(player);
    player.moveTo(this.area.at(this.mode.own ? this.mode.spawn(this, player) : this.side(player).spawn));
    sender.sendSubInterface(Common.component("toplevel_osrs_stretch:overlay_atmosphere"), Common.interfaceId(HUD), 1);
    sender.sendPlayerOption(FIGHT_OPTION, "Fight", true);
    sender.sendPlayerOption(Loadouts.LOADOUTS_OPTION, "", false);
  }

  /** Their own character is put aside, and the build's levels and load-out are theirs for the fight. */
  lend(player) {
    // The player's own poison or venom is put aside with their character, not cured by the fight's clean start.
    const affliction = Stash.afflictionOf(player);
    clearCombat(player);
    player.getMovementQueue().reset();
    Common.core.PrayerHandler.deactivatePrayers(player);
    Stash.save(player, this.exits.get(player), affliction);
    const count = Common.add(player, this.mode.participation, 1);
    player.sendMessage(Common.message("participation", { label: this.mode.label, count }));
    Loadouts.equip(player, this.build);
  }

  tick() {
    if (fights.has(this) === false) return false;
    this.elapsed++;
    // Also when somebody left before the count was done: it stops there.
    if (this.over) {
      this.mode.after?.(this);
      return true;
    }
    const { countFrom, countEvery, timerEvery } = Common.data.fight;
    if (!this.begun) {
      const step = this.elapsed - 1;
      if (step % countEvery !== 0) return true;
      const count = countFrom - step / countEvery;
      for (const player of this.inArena()) player.forceChat(count > 0 ? String(count) : "FIGHT!");
      if (count <= 0) {
        this.begun = true;
        this.mode.begun?.(this);
        for (const player of this.inArena()) {
          player.sendMessage(Common.message("begun"));
          this.sendTime(player);
        }
      }
      return true;
    }
    this.timeLeft = Math.max(0, this.timeLeft - 1);
    if (this.timeLeft % timerEvery === 0) for (const player of this.inArena()) this.sendTime(player);
    if (this.timeLeft === 0) this.timeUp();
    return true;
  }

  sendTime(player) {
    Common.varbit(player, "pvpa_stagingarea_timeremaining", this.timeLeft);
    Common.varbit(player, "pvpa_battlearea_timeremaining", this.timeLeft);
  }

  /** Players still on the arena copy. */
  inArena() {
    return this.players.filter((player) => fightOf.get(player) === this);
  }

  canAttack(attacker, target) {
    const a = Common.asPlayer(attacker);
    const t = Common.asPlayer(target);
    if (!a || !t) return null;
    if (fightOf.get(a) !== this || fightOf.get(t) !== this || this.opponentOf(a) !== t || this.over) return false;
    if (!this.begun) {
      if (this.toldNotBegun.get(a) !== this.elapsed) {
        this.toldNotBegun.set(a, this.elapsed);
        a.sendMessage(Common.message("notBegun"));
      }
      return false;
    }
    return true;
  }

  /** The fight's result: both hear the winner; the winner their record (and, after a death, its end). */
  decide(winner, byDeath) {
    if (this.over) return;
    this.over = true;
    this.winner = winner;
    const loser = this.opponentOf(winner);
    if (this.mode.own) {
      clearCombat(winner);
      if (loser) clearCombat(loser);
      return this.mode.record(this, winner, loser, byDeath);
    }
    for (const player of this.inArena()) player.sendMessage(Common.message("won", { name: winner.getDisplayName() }));
    this.mode.won?.(this, winner, loser);
    const wins = Common.add(winner, this.mode.wins, 1);
    const count = Common.number(winner, this.mode.participation);
    winner.sendMessage(Common.message("wins", { label: this.mode.label, wins, count }));
    if (byDeath) winner.sendMessage(Common.message("over"));
    const sender = winner.getPacketSender();
    sender.sendSong(Common.data.music.silence);
    sender.sendJingle(Common.data.jingles.win);
    clearCombat(winner);
    if (loser) clearCombat(loser);
  }

  /** Over with nobody winning (the time limit, a shutdown). */
  draw() {
    if (this.over) return;
    this.over = true;
    this.mode.drawn?.(this);
  }

  /** The time ran out: nobody wins, both leave. */
  timeUp() {
    if (this.over) return;
    this.draw();
    for (const player of this.inArena()) {
      player.sendMessage(Common.message("over"));
      this.exit(player);
    }
  }

  /** A death here: the result as the loser falls, then their stand next to the portal. */
  dyingStarts(player) {
    dying.set(player, this);
    const winner = this.opponentOf(player);
    if (winner && fightOf.get(winner) === this) this.decide(winner, true);
  }

  died(player) {
    if (fightOf.get(player) !== this) return;
    if (this.mode.own) this.mode.died(this, player);
    else Stash.clear(player);
    Common.varbit(player, "pvpa_battlearea_status", 2);
    player.getPacketSender().sendPlayerOption(FIGHT_OPTION, "", false);
    player.moveTo(this.area.at(pick(this.side(player).dead)));
  }

  /** The trapdoor: out after the fight; during it, the forfeit questions. */
  trapdoor(player) {
    if (this.over) {
      if (this.winner === player) this.exit(player);
      else player.sendMessage(Common.message("cantReach"));
      return;
    }
    if (this.mode.mayForfeit?.(this) === false) {
      player.sendMessage(Common.message("noForfeit"));
      return;
    }
    Common.api.sendMultiChatboxPrompt(player, "Select an option",
      "Stay for the fight", () => {},
      "Exit the Duel", () => Common.api.sendMultiChatboxPrompt(player, Common.message("quitTitle"),
        "Yes", () => this.forfeit(player),
        "No", () => {}));
  }

  /** The spectator portal (Use, Exit): the way out once the fight is over (spectating isn't modelled). */
  portal(player) {
    if (!this.over) {
      this.trapdoor(player);
      return;
    }
    this.exit(player);
  }

  forfeit(player) {
    if (fightOf.get(player) !== this) return;
    const winner = this.opponentOf(player);
    if (!this.over && winner && fightOf.get(winner) === this) {
      this.quitter = player;
      this.decide(winner, false);
    }
    this.exit(player);
  }

  /** Back to the Emir's Arena by their side's steps. */
  exit(player) {
    if (fightOf.get(player) !== this) return;
    player.moveTo(Common.location(this.mode.exit?.(this, player) ?? this.exits.get(player)));
    if (player.getArea() === this.area) this.area.leave(player, false);
  }

  /** Left the copy (an exit, a logout): their own character back, the fight's marks gone. */
  left(player, logout) {
    if (fightOf.get(player) !== this) return;
    if (!this.over) {
      const winner = this.opponentOf(player);
      if (winner && fightOf.get(winner) === this) this.decide(winner, false);
    }
    fightOf.delete(player);
    // A death begun here still ends safe (no drop, no respawn elsewhere) once they're out.
    if (!player.isDying && player.getHitpoints() > 0) dying.delete(player);
    this.toldNotBegun.delete(player);
    clearCombat(player);
    const sender = player.getPacketSender();
    for (const name of ["pvp_area_client", "pvpa_battlearea_status", "pvpa_battlearea_longbattle"]) Common.varbit(player, name, 0);
    sender.sendPlayerOption(FIGHT_OPTION, "", false);
    sender.closeSubInterface(Common.component("toplevel_osrs_stretch:overlay_atmosphere"));
    if (!this.mode.own) {
      Common.core.PrayerHandler.deactivatePrayers(player);
      // The entire fight load-out is temporary. Restore the original inventory afterwards.
      Common.api.emitCustomEvent("price-checker:remove-temporary-items", { player, discard: () => true });
      Stash.restore(player);
    }
    if (logout) player.setLocation(Common.location(this.exits.get(player)));
    else Common.api.emitCustomEvent("prayer:sync-unlocks", { player });
    this.mode.left?.(this, player, logout);
    if (this.inArena().length === 0) {
      fights.delete(this);
      Common.later(2, () => {
        if (!this.area.isDestroyed()) this.area.destroy();
      });
    }
    onLeft(player);
  }
}

/** Where a player stands, as a tile. */
function here(player) {
  return [player.getLocation().getX(), player.getLocation().getY()];
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** What a fight leaves on a player: queued hits, a bleed, a burn, poison, venom and freeze. */
function clearCombat(player) {
  const { TimerKey } = Common.core;
  const combat = player.getCombat();
  combat.reset();
  combat.setUnderAttack(null); // The fight is over: they can enter the next one at once.
  combat.getHitQueue().clear();
  Common.api.emitCustomEvent("combat:clear-bleed", { target: player });
  Common.api.emitCustomEvent("combat:clear-burn", { target: player });
  player.setPoisonDamage(0);
  player.setVenomed(false);
  player.getTimers().cancel(TimerKey.FREEZE);
  player.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
}

/**
 * A fight for two players that `begin` starts, or null when either still has a character put aside or the server has
 * no room for another arena copy.
 */
function create(players, build, mode = UNRANKED) {
  if (players.some((player) => Stash.stashed(player) || fightOf.has(player))) return null;
  try {
    return new Fight(players, build, mode);
  } catch (error) {
    console.error("[DuelArena] no arena copy for a duel:", error);
    return null;
  }
}

/** `create`, begun at once. */
function start(players, build, mode) {
  const fight = create(players, build, mode);
  fight?.begin();
  return fight;
}

function fightFor(player) {
  return fightOf.get(player) ?? null;
}

// ---------------------------------------------------------------- hooks

function dyingStarts(event) {
  const fight = fightOf.get(event.player);
  if (fight) fight.dyingStarts(event.player);
}

function died(event) {
  const fight = dying.get(event.player) ?? fightOf.get(event.player);
  dying.delete(event.player);
  if (!fight) return;
  event.handled = true;
  fight.died(event.player);
}

function keepItems(event) {
  if (fightOf.has(event.player) || dying.has(event.player)) event.shouldDrop = false;
}

function noBones(event) {
  if (fightOf.has(event.player) || dying.has(event.player)) event.allow = false;
}

/** Whether a player is in a fight with a lent build. */
function lent(player) {
  return fightOf.has(player) && !fightOf.get(player).mode.own;
}

function noExperience(event) {
  if (lent(event.player)) event.allow = false;
}

/** The build's prayers, whatever the account unlocked (as Last Man Standing's builds). */
function bypassPrayerUnlocks(event) {
  if (lent(event.player)) event.bypass = true;
}

/** A save made in a fight of their own puts them where they'll come back to, and on their feet if they are falling. */
function savedOutside({ player, save }) {
  const fight = fightOf.get(player);
  if (!fight?.mode.own) return;
  save.setPosition(Common.location(fight.exits.get(player)));
  const { level } = save.getSkills();
  const hitpoints = Common.core.Skill.HITPOINTS;
  if (level[hitpoints.getIndex()] <= 0) level[hitpoints.getIndex()] = player.getSkillManager().getRestingLevel(hitpoints);
}

/** The load-out's items, whatever quests the account did (Wiki, Emir's Arena: duellists "use a separate profile"). */
function waiveQuests(request) {
  if (fightOf.has(request.player)) request.waived = true;
}

function excludePvpStats(event) {
  if ([event.killer, event.victim].some((player) => player && fightOf.has(player))) event.allow = false;
}

/** The fight's rune pouch (pvpa_rune_replacement): the load-out's spells, without runes (inferred). */
function pouchCovers(player, missingItems) {
  if (!lent(player) || !player.getInventory().contains(Common.objId(RUNE_POUCH))) return false;
  return missingItems.every((item) => / rune$/.test(Common.core.CacheDefinitions.getItem(item.getId())?.name ?? ""));
}

function pouchSpends() {}

function useTrapdoor({ player }) {
  const fight = fightOf.get(player);
  if (!fight) return false;
  fight.trapdoor(player);
  return true;
}

/**
 * Where nobody can move the trapdoor answers from where they stand: a quit in rsprox 1604 t357, "Forfeiting is not
 * permitted in this battle." in 1591 t522, and the winner's way out in 1592 t575.
 */
function routeTrapdoor(event) {
  const fight = fightOf.get(event.player);
  if (!fight?.mode.still || event.objectId !== Common.locId("pvpa_battlearea_trapdoor")) return;
  if (!fight.over || fight.winner === event.player) event.destination = event.sourceLocation;
}

function usePortal({ player }) {
  const fight = fightOf.get(player);
  if (!fight) return false;
  fight.portal(player);
  return true;
}

/** The world stopping: every fight ends with no winner, and everyone's own character comes back. */
function shutdown() {
  for (const fight of [...fights]) {
    fight.draw();
    for (const player of fight.inArena()) fight.exit(player);
  }
}

function attachBattle(api, { leftFight }) {
  onLeft = leftFight;
  api.persistAttribute(Common.PARTICIPATION_ATTRIBUTE, 0);
  api.persistAttribute(Common.WINS_ATTRIBUTE, 0);
  api.registerSpellRuneSource({ check: pouchCovers, consume: pouchSpends });
  // By gameval id, not name: they're named "Gateway" and "Portal", as many other locs are.
  api.onObjectFirstClick([Common.locId("pvpa_battlearea_trapdoor")], useTrapdoor);
  api.onObjectRoute(routeTrapdoor);
  api.onObjectFirstClick([Common.locId("pvpa_battlearea_spectatorportal")], usePortal);
  api.onObjectSecondClick([Common.locId("pvpa_battlearea_spectatorportal")], usePortal);
  api.onPlayerBeforeDeath(dyingStarts);
  api.onPlayerDeath(died);
  api.onShouldDropItemsOnDeath(keepItems);
  api.onCustomEvent("player:death-bones", noBones);
  api.onCanGainExperience(noExperience);
  api.onCustomEvent("prayer:unlocks-bypass", bypassPrayerUnlocks);
  api.onCustomEvent("quest:equipment-waived", waiveQuests);
  api.onCustomEvent("pvp:count-stats", excludePvpStats);
  api.onCustomEvent("persistence:snapshot", savedOutside);
  api.onServerShutdown(shutdown);
}

module.exports = { attachBattle, create, start, fightFor, Fight, _test: { fights, fightOf } };
