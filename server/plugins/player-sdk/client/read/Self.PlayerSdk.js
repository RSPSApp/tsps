"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Self

const { spellbookName } = require("../../data/Data.PlayerSdk");
const { ANIMATION_RECENT, ClientQueries, handles, players, tileOf } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadSelf {
  /** This bot's own handle. */
  self() {
    return ClientQueries.handleOf(this.ownPlayer ?? this.core.World.getPlayerByName(this.username));
  }

  /** The handle of the player online by that name, or null. */
  playerNamed(name) {
    const own = this.actor === "self" ? (this.ownPlayer ?? this.core.World.getPlayerByName(this.username)) : null;
    if (own) {
      const wanted = String(name).toLowerCase();
      const found = require("../mirror/ClientScene.PlayerSdk").clientScene(this.core, own).players.find((entry) => String(entry.name).toLowerCase() === wanted);
      return found ? ClientQueries.handleOf(found.actor) : null;
    }
    return ClientQueries.handleOf(this.core.World.getPlayerByName(name));
  }

  /** A player's username. */
  name(handle) {
    // Scripts start before the first scene update. The client already knows its own login.
    if (handle && this.actor === "self" && ClientQueries.playerOf(handle) === ClientQueries.playerOf(this.self())) return this.username;
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.kind === "player" ? shown.name : null;
    return ClientQueries.playerOf(handle)?.getUsername?.() ?? null;
  }

  /** An NPC's type id (its definition), or -1 for a player. */
  npcId(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.kind === "npc" ? shown.typeId : -1;
    const npc = ClientQueries.playerOf(handle);
    return npc?.isNpc?.() === true ? npc.getId() : -1;
  }

  /** Where the player stands: `{ x, y, z }`. */
  location(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown ? { x: shown.x, y: shown.y, z: shown.z } : null;
    return tileOf(ClientQueries.playerOf(handle)?.getLocation?.());
  }

  /** Whether the player is teleporting. */
  teleporting(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.teleporting === true;
    return ClientQueries.playerOf(handle)?.isTeleportingReturn?.() === true;
  }

  /** Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. */
  forceMoving(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.forced === true;
    return ClientQueries.playerOf(handle)?.getForceMovement?.() != null;
  }

  /** Whether the player's own tile changed within the last two ticks (what a client sees as walking). */
  moving(handle) {
    const own = this._ownScene(handle);
    if (own) {
      const steps = own.scene.steps;
      const last = steps[steps.length - 1];
      return !!last && steps.slice(-3, -1).some((then) => then.x !== last.x || then.y !== last.y || then.z !== last.z);
    }
    return this._srv(handle)?.getMovementQueue?.()?.hasPendingWork?.() === true;
  }

  /** Whether the player's own character played an animation within the last few ticks (chopping, fishing, cooking: a client sees it work). */
  animating(handle) {
    const player = this._srv(handle);
    if (!player) return false;
    const World = this.core.World;
    return World.getProcessCycle() - require("../mirror/ClientView.PlayerSdk").track(player, World).animatedAt <= ANIMATION_RECENT;
  }

  /** Whether the player is running now (its run setting, as the client's run orb shows it). */
  running(handle) {
    const view = this._clientState(handle);
    if (view) return view.running;
    return this._srv(handle)?.isRunningReturn?.() === true;
  }

  /** Whether the player's run is switched on. */
  runToggled(handle) {
    const view = this._clientState(handle);
    if (view) return view.running;
    return this._srv(handle)?.getMovementQueue?.()?.isRunToggled?.() === true;
  }

  /** Run energy, 0 to 100. */
  runEnergy(handle) {
    const view = this._clientState(handle);
    if (view) return view.runEnergy;
    return this._srv(handle)?.getRunEnergy?.() ?? 0;
  }

  /** Whether auto retaliate is on. */
  autoRetaliate(handle) {
    const view = this._clientState(handle);
    if (view) return (view.widgets.vars.varps[172] ?? 1) === 0; // the combat tab's retaliate varp: 0 = on
    return this._srv(handle)?.autoRetaliateReturn?.() === true;
  }

  /** The player's spellbook: "normal", "ancient", "lunar" or "arceuus". */
  spellbook(handle) {
    const view = this._clientState(handle);
    if (view) return ["normal", "ancient", "lunar", "arceuus"][view.widgets.vars.varbits[4070] ?? 0] ?? "normal";
    return spellbookName(this.core, this._srv(handle)?.getSpellbook?.());
  }

  /** Whether the handle is a player (an attacker or a target can also be an NPC). */
  isPlayer(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.kind === "player";
    return this._srv(handle)?.isPlayer?.() === true;
  }

  /** The players this player's client shows (its local players), as handles. */
  localPlayers(handle) {
    const own = this._ownScene(handle);
    if (own) return own.scene.players.slice(1).map((entry) => ClientQueries.handleOf(entry.actor));
    return (this._srv(handle)?.getLocalPlayers?.() ?? []).map((player) => ClientQueries.handleOf(player));
  }
}

module.exports = { Queries: QueriesReadSelf };
