"use strict";

/**
 * The Crash Site cavern during Monkey Madness II, as the player's own copy of the cave.
 *
 * Wiki (Monkey Madness II/Quick guide, Chapter IV): "The fight there takes place in an instance"; four tortured gorillas
 * wait outside ("use Magic and Ranged", "you can run past them"), and inside the player fights "2 tortured gorillas and
 * 2 demonic gorillas": "When you kill one of the tortured gorillas, a demonic gorilla will jump down into the fight."
 * The Wiki does not say the cave can be entered before that part of the quest, and gives the cave no other population;
 * the cave's static gorillas (the demonic gorillas' own cave, after the quest) are for everyone else and stay as they are.
 *
 * Ours: where the four outside and the two inside stand (the tiles of the static gorillas of the same cave), that only
 * the two inside count, and that a player who leaves, logs out or dies leaves the copy, which is rebuilt with only what
 * is still to be beaten (kills are saved on the player).
 */

const SOURCE = { x: 2048, y: 5632 };
const LANDING = [2130, 5645, 0];
const OUTSIDE = [[7150, 2131, 5644], [7150, 2145, 5643], [7151, 2136, 5646], [7151, 2146, 5650]];
const INSIDE = [[7150, 2095, 5658], [7151, 2102, 5672]];
const DEMONIC = [7144, 7145];
const ATTRIBUTE = "monkey-madness-ii:cave";
const OUTSIDE_TILE = [2026, 5611, 0]; // beside the cavern entrance, where the rope leads out

function attach(api, { progress, active }) {
  const { Location, TemplatedInstanceArea, Task, TaskManager } = api.core;
  const scenes = new WeakMap();

  class CaveScene extends TemplatedInstanceArea {
    constructor(player) {
      super(16, 8);
      this.owner = player;
      this.closing = false;
      this.inside = new Map(); // NPC -> its index in INSIDE
      this.demonic = new Set();
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 8; y++) {
          this.setChunk(0, x, y, { sourceChunkX: SOURCE.x / 8 + x, sourceChunkY: SOURCE.y / 8 + y, sourcePlane: 0, rotation: 0 });
        }
      }
    }

    sourceTile(x, y) { return this.tile(x - SOURCE.x, y - SOURCE.y, 0); }

    /** A teleport or a walk out of the copy ends it. */
    process(mobile) {
      if (mobile === this.owner && !this.closing && !this.contains(mobile.getLocation())) close(this);
    }

    postLeave(mobile, logout) {
      super.postLeave(mobile, logout);
      // A logout inside the copy is saved at the real cavern, not at an instance tile that is gone at the next login.
      if (mobile === this.owner && logout && !this.closing) mobile.moveTo(new Location(...LANDING));
      if (mobile === this.owner) close(this);
    }
  }

  function spawn(scene, id, x, y) {
    const tile = scene.sourceTile(x, y);
    const npc = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: 0, wanderRadius: 0, owner: scene.owner, ownerOnly: true });
    if (!npc) return null;
    scene.add(npc);
    npc.getCombat().attack(scene.owner);
    return npc;
  }

  function close(scene) {
    if (scene.closing) return;
    scene.closing = true;
    scenes.delete(scene.owner);
    scene.owner.setAttribute(ATTRIBUTE, false);
    for (const npc of [...scene.inside.keys(), ...scene.demonic]) api.removeNpc(npc);
    for (const npc of scene.outside ?? []) api.removeNpc(npc);
    // Not inside the area's own leave: the copy is taken down on the next tick.
    TaskManager.submit(new (class extends Task {
      execute() {
        this.stop();
        if (scene.owner.getPrivateArea() === scene) scene.leave(scene.owner, false);
        scene.destroy();
      }
    })(1, false));
  }

  /** The player's copy of the cave, with what is still to be beaten in it; null when there is no room for one. */
  function enter(player) {
    // Not for a player who is dying: they are not put into a new copy; the grave is made by the entrance (see the grave-location answer below).
    if (player.getHitpoints() <= 0 || player.isDyingReturn?.()) return null;
    const open = scenes.get(player);
    if (open && !open.closing) return open;
    const scene = new CaveScene(player);
    scenes.set(player, scene);
    try {
      const { tortured, demonic } = progress(player);
      player.moveTo(scene.sourceTile(LANDING[0], LANDING[1]));
      scene.enter(player);
      player.setAttribute(ATTRIBUTE, true);
      scene.outside = OUTSIDE.map(([id, x, y]) => spawn(scene, id, x, y)).filter(Boolean);
      // A player half way through: the tortured gorillas not yet beaten, and the demonic ones already dropped in.
      INSIDE.forEach(([id, x, y], index) => {
        if (index < tortured) {
          if (index >= demonic) scene.demonic.add(spawn(scene, DEMONIC[index], x, y));
        } else scene.inside.set(spawn(scene, id, x, y), index);
      });
      return scene;
    } catch (error) {
      close(scene);
      throw error;
    }
  }

  /** `npc` died to `killer`: which of the two kinds it was, or null when it is not one of the player's two. */
  function death(npc, killer) {
    const scene = scenes.get(killer);
    if (!scene || scene.closing) return null;
    if (scene.inside.has(npc)) {
      const index = scene.inside.get(npc);
      scene.inside.delete(npc);
      const [, x, y] = INSIDE[index];
      scene.demonic.add(spawn(scene, DEMONIC[index], x, y));
      return "tortured";
    }
    if (scene.demonic.delete(npc)) return "demonic";
    return null;
  }

  /** The real cavern (its own area, as the quest's own zone): a player standing there at the quest has no copy yet. */
  const inRealCave = (at) => at.getZ() === 0 && at.getX() >= 2050 && at.getX() <= 2167 && at.getY() >= 5640 && at.getY() <= 5695;

  function login({ player }) {
    const bound = player.getAttribute(ATTRIBUTE) === true;
    if (bound) {
      player.setAttribute(ATTRIBUTE, false);
      player.moveTo(new Location(...LANDING));
    }
    // A save made inside the copy (it is put at the cavern on logout), or one made before the copy existed, is put into one.
    if ((bound || (!player.getPrivateArea() && inRealCave(player.getLocation()))) && active(player)) enter(player); // rebuilt with what is still to be beaten
  }

  /**
   * A death in the copy: the grave (and what a death without a grave drops) is outside the instance, next to Garkor at the
   * cavern's entrance (Wiki, Monkey Madness II/Quick guide: the gravestone stands outside the instance next to Garkor). The tile
   * is the one the rope leads out to and the one players enter from, so it can be walked to at this stage; the exact tile is ours.
   * Not the real cavern: at this stage that is entered as a copy again, so a grave there could not be reached.
   */
  api.onCustomEvent("gravestones:grave-location", (request) => {
    const scene = scenes.get(request.player);
    if (!scene || scene.closing) return;
    request.tile = { x: OUTSIDE_TILE[0], y: OUTSIDE_TILE[1], z: OUTSIDE_TILE[2] };
  });

  api.persistAttribute(ATTRIBUTE, false, { boundToPlace: true });
  api.onPlayerLogin(login);
  api.onPlayerLogout(({ player }) => { const scene = scenes.get(player); if (scene) close(scene); });
  /** What is left outside is gone once both pairs are beaten, so that Glough's words are not cut short. */
  function clear(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    for (const npc of scene.outside ?? []) api.removeNpc(npc);
    scene.outside = [];
  }

  return { enter, death, clear, leave: (player) => {
    const scene = scenes.get(player);
    if (!scene) return;
    if (player.getPrivateArea() === scene) scene.leave(player, false);
    close(scene);
  }, sceneFor: (player) => scenes.get(player) ?? null, LANDING, ATTRIBUTE };
}

module.exports = { attach, LANDING, ATTRIBUTE, OUTSIDE, INSIDE };
