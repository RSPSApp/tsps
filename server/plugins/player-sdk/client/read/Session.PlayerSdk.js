"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Session

const { DEFAULT_RADIUS, clientWorld, queriesOf, takeClient, takeMessages, track } = require("../../runtime/Sdk.PlayerSdk").shared;
const { CHATBOX_MODAL_UID, ClientQueries, MAIN_MODAL_UID, plain, players } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadSession {
  /**
   * The whole client view in one object, as rs-sdk's getState(). Builds every part, so call the
   * targeted reads (getInventory, findNearbyNpc, ...) in loops that run every tick.
   */
  getState({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    const near = clientWorld(this.core, p, radius);
    const view = track(p, this.core.World);
    return {
      tick: this.tick(),
      inGame: true,
      player: this.getPlayer(),
      skills: this.getSkills(),
      inventory: this.getInventory(),
      equipment: this.getEquipment(),
      nearbyNpcs: this._withDistance(p, near.npcs),
      nearbyPlayers: this._withDistance(p, near.players),
      nearbyLocs: this._withDistance(p, near.objects),
      groundItems: this._withDistance(p, near.groundItems),
      worldEntities: this.getWorldEntities(),
      gameMessages: this.getChat({ types: ["game", "typed"], limit: 50 }),
      dialog: this.getDialog(),
      interfaces: this.getInterfaces(),
      prompt: view.prompt,
      creationMenu: view.creationMenu,
      shop: this.getShop(),
      bank: { isOpen: this.isBankOpen(), items: this.isBankOpen() ? this.getBankItems() : [] },
      trade: this.getTradeState(),
      combatStyle: this.getCombatStyle(),
      prayers: this.getPrayerState(),
      hintArrow: view.hint,
      projectiles: this.getProjectiles(),
      graphics: this.getGraphics(),
      specialEnergy: this.getPlayer().specialEnergy,
      specialActive: this.getPlayer().specialActive,
      isSkulled: this.getPlayer().skulled,
      autoRetaliateEnabled: this.getPlayer().autoRetaliate,
      opFeedback: { sent: this.sent, lastSentTick: this.lastSentTick },
    };
  }

  /** How many ticks old the state is: the ticks since the client was last sent its scene (its last TICK frame). */
  getStateAge() {
    const scene = track(this.player(), this.core.World).scene;
    return scene.tick < 0 ? 0 : Math.max(0, (this.core.World.getProcessCycle?.() ?? scene.tick) - scene.tick);
  }

  /** When the client was last sent its scene (ms since epoch, as rs-sdk's), or now before the first. */
  getStateReceivedAt() {
    const scene = track(this.player(), this.core.World).scene;
    return scene.receivedAt ?? Date.now();
  }

  // rs-sdk's connection checks. There is no connection here: the SDK runs inside the server, so
  // "connected" means the player is logged in.

  /** Whether the player is logged in. */
  isConnected() {
    return this.isOnline();
  }

  /** Whether the player is logged in (rs-sdk: the gateway accepted the credentials). */
  isAuthenticated() {
    return this.isOnline();
  }

  /** "connected" while the player is logged in, "disconnected" after. */
  getConnectionState() {
    return this.isOnline() ? "connected" : "disconnected";
  }

  /** This player: position, hitpoints, run, prayer points, combat flags, what they are busy with. */
  getPlayer() {
    const p = this.player();
    const { Skill } = this.core;
    const view = track(p, this.core.World); // what the client was sent
    const scene = require("../mirror/ClientScene.PlayerSdk").clientScene(this.core, p);
    const me = scene.self;
    const level = (skill) => view.skills.get(skill.getIndex()) ?? { level: 0, max: 0 };
    const { attackerIndex } = scene;
    return {
      name: p.getDisplayName?.() ?? p.getUsername(), index: me.index,
      x: me.x, y: me.y, z: me.z,
      hitpoints: level(Skill.HITPOINTS).level, maxHitpoints: level(Skill.HITPOINTS).max,
      prayerPoints: level(Skill.PRAYER).level, maxPrayerPoints: level(Skill.PRAYER).max,
      combatLevel: me.combat ?? 0,
      runEnergy: view.runEnergy, running: view.running === true, weightKg: view.weightKg ?? 0,
      specialEnergy: view.specialEnergy ?? null, specialActive: view.specialActive === true,
      skulled: (me.skull ?? -1) >= 0, autoRetaliate: (view.widgets.vars.varps[172] ?? 1) === 0,
      inCombat: !!me.bar || !!me.faces || attackerIndex >= 0,
      targetIndex: me.faces?.getIndex?.() ?? -1,
      attackerIndex,
      animation: me.anim?.id ?? null, // the animation its own update block last played
      graphics: me.spots.map((spot) => ({ ...spot })), // the last few drawn on it, as on an NPC: id, tick, slot
      area: this._area(p),
      busy: this._activity(p),
      open: this._waitingOn(p),
      movementBlocked: queriesOf(this).movementBlocked(queriesOf(this).self()) === true,
    };
  }

  /** Whether the player is online. */
  isOnline() {
    if (this.owner) return this.owner.isRegistered?.() === true;
    return !!this.core.World.getPlayerByName(this.username);
  }

  /** The game tick now (the world's process cycle). */
  tick() {
    return this.core.World.getProcessCycle();
  }

  /** Game messages since the last call, each once (the MCP's per-call view). */
  takeMessages() {
    return takeMessages(this.player(), this.core.World);
  }

  /** Client updates since the last call (the MCP's per-call view). */
  takeClient() {
    return takeClient(this.player(), this.core.World);
  }
}

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadSession {
  /** Whether a real player's client is still connected (a bot is always). */
  connected(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown !== null;
    const player = ClientQueries.playerOf(handle);
    return !!player && (player.isPlayerBot?.() === true || this.core.World.isPlayerSessionConnected(player) === true);
  }

  /** Writes a line to the server log (`[bot] message`). */
  log(message, extra) {
    if (extra && Object.keys(extra).length > 0) console.log(`[bot] ${message}`, extra);
    else console.log(`[bot] ${message}`);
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

module.exports = { Sdk: SdkReadSession, Queries: QueriesReadSession };
