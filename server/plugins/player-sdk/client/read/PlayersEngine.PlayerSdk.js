"use strict";

// ClientQueries methods of the `read` group: Players.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.

const { spellbookName } = require("../../Data.PlayerSdk");
const { CHATBOX_MODAL_UID, ClientQueries, MAIN_MODAL_UID, WORN_SLOT_IDS, handles, itemsOf, plain, players, tileOf } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesPlayersEngine {
  // ---------------------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------------------


  /** This bot's own handle. */
  self() {
    return ClientQueries.handleOf(this.ownPlayer ?? this.core.World.getPlayerByName(this.username));
  }

  /** The handle of the player online by that name, or null. */
  playerNamed(name) {
    const own = this.actor === "self" ? (this.ownPlayer ?? this.core.World.getPlayerByName(this.username)) : null;
    if (own) {
      const wanted = String(name).toLowerCase();
      const found = require("../../ClientScene.PlayerSdk").clientScene(this.core, own).players.find((entry) => String(entry.name).toLowerCase() === wanted);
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

  /** Whether a real player's client is still connected (a bot is always). */
  connected(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown !== null;
    const player = ClientQueries.playerOf(handle);
    return !!player && (player.isPlayerBot?.() === true || this.core.World.isPlayerSessionConnected(player) === true);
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

  /** Whether auto retaliate is on. */
  autoRetaliate(handle) {
    const view = this._clientState(handle);
    if (view) return (view.widgets.vars.varps[172] ?? 1) === 0; // the combat tab's retaliate varp: 0 = on
    return this._srv(handle)?.autoRetaliateReturn?.() === true;
  }

  /** Run energy, 0 to 100. */
  runEnergy(handle) {
    const view = this._clientState(handle);
    if (view) return view.runEnergy;
    return this._srv(handle)?.getRunEnergy?.() ?? 0;
  }

  /** The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. */
  inventory(handle) {
    return this._clientInventory(handle) ?? itemsOf(this._srv(handle)?.getInventory?.());
  }

  /** How many of an item the player holds (stacks and single items together). */
  itemAmount(handle, itemId) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.reduce((total, item) => total + (item?.id === itemId ? item.amount : 0), 0);
    return this._srv(handle)?.getInventory?.()?.getAmount?.(itemId) ?? 0;
  }

  /** The first inventory slot holding the item, or -1. */
  inventorySlot(handle, itemId) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.findIndex((item) => item?.id === itemId);
    return (this._srv(handle)?.getInventory?.()?.getItems?.() ?? []).findIndex((item) => item?.getId?.() === itemId);
  }

  /** Whether every inventory slot is taken. */
  inventoryFull(handle) {
    const shown = this._clientInventory(handle);
    if (shown) return shown.every((item) => item != null);
    return this._srv(handle)?.getInventory?.()?.isFull?.() === true;
  }

  /** The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. */
  equipment(handle) {
    const view = this._clientState(handle);
    if (view) return require("../../ClientView.PlayerSdk").clientEquipment(this._srv(handle), this.core.World);
    const shown = this._shown(handle);
    if (shown !== undefined) { // another player: the worn items the appearance block shows
      const items = [];
      (shown?.worn ?? []).forEach((id, index) => { items[WORN_SLOT_IDS[index]] = id > 0 ? { id, amount: 1 } : null; });
      return items;
    }
    return itemsOf(this._srv(handle)?.getEquipment?.());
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

  /** The player's spellbook: "normal", "ancient" or "lunar". */
  spellbook(handle) {
    const view = this._clientState(handle);
    if (view) return ["normal", "ancient", "lunar"][view.widgets.vars.varbits[4070] ?? 0] ?? "normal";
    return spellbookName(this.core, this._srv(handle)?.getSpellbook?.());
  }

  /** A plugin's state on the player (a persisted attribute, saved with the player), as plain data, or null. Read only. */
  attribute(handle, key) {
    const value = this._srv(handle)?.getAttribute?.(String(key));
    return value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
  }

  /**
   * A plugin's state on the player itself: saves `value` (plain data) under `key` ("plugin:name") as a persisted attribute,
   * so a script keeps what it knows about its own account with the account. Only the script's own player; never items,
   * levels or anything else of the account (that is the plan's setup).
   */
  setAttribute(handle, key, value) {
    if (!/^[a-z0-9_-]+:[a-z0-9_.-]+$/i.test(String(key))) throw new Error("sdk.admin.setAttribute: the key is 'plugin:name'");
    const player = this._srv(handle);
    if (!player) return false;
    player.setAttribute(String(key), JSON.parse(JSON.stringify(value ?? null)));
    return true;
  }


  /** Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. */
  busy(handle) {
    const player = this._srv(handle);
    if (this.actor === "self" && this._clientState(handle)) {
      const scene = this._ownScene(handle);
      // What a client shows: a modal over the game screen or in the chatbox, a death, a teleport in progress.
      const modal = [...this._clientState(handle).widgets.mounts.values()].some((mount) => mount.targetUid === MAIN_MODAL_UID || mount.targetUid === CHATBOX_MODAL_UID);
      return modal || this.hitpoints(handle) <= 0 || scene?.me?.teleporting === true;
    }
    return player?.busy?.() === true;
  }
}

module.exports = ClientQueriesPlayersEngine;
