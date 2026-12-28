"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Varps

const { track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadVarps {
  /** A varp's value, as the client was told it. */
  getVarp(id) {
    return track(this.player(), this.core.World).widgets.vars.varps[id] ?? 0;
  }

  /** A varbit's value, as the client was told it. */
  getVarbit(id) {
    return require("../mirror/ClientView.PlayerSdk").varbitOf(track(this.player(), this.core.World).widgets.vars, id);
  }

  /**
   * The Slayer task as the client's task overlay and Rewards interface show it, from the Slayer varps and varbits the client was
   * sent (slayer_target, slayer_count, slayer_count_original, slayer_target_bossid, slayer_area, slayer_master, slayer_points,
   * slayer_tasks_completed, slayer_wilderness_tasks_completed), the task named from the cache's slayer_task table, the area from its
   * slayer_area table and the master from the Slayer plugin's master list (the name a player sees): `{ task, taskId, bossId, area,
   * remaining, assigned, master, masterId, points, streak }`. `task` is the lower-case task name ("birds", a boss's own name on a boss
   * task), null when it has none; `taskId` is slayer_target as sent (98 on any boss task) and `bossId` slayer_target_bossid on a boss
   * task; `area` is the overlay's Area line (a Konar task), null when there is none. `streak` is the one the overlay shows: the
   * Wilderness streak on a Krystilia task (cache script helper_slayer_streak: slayer_master 7), the standard streak otherwise.
   */
  getSlayerTask() {
    const varp = (name) => { const id = this.data.cache.varp(name); return id == null ? 0 : this.getVarp(id); };
    const varbit = (name) => { const id = this.data.cache.varbit(name); return id == null ? 0 : this.getVarbit(id); };
    const Slayer = require("../../../skills/slayer/Data.Slayer"); // the cache's slayer tables and the master list: the names a client shows
    const data = Slayer.get();
    const remaining = varp("slayer_count");
    const target = varp("slayer_target");
    let task = remaining > 0 ? data.taskById.get(target) ?? null : null;
    const bossId = task && task.id === Slayer.BOSS_TASK_ID ? varbit("slayer_target_bossid") : null;
    if (bossId != null) task = data.bosses.get(bossId) ?? task;
    const areaId = task ? varp("slayer_area") : 0;
    const area = areaId > 0 ? [...data.areas.values()].find((row) => row.id === areaId) ?? null : null;
    const masterId = varbit("slayer_master");
    const master = data.masters.get(masterId) ?? null;
    const KRYSTILIA = 7; // the cache's helper_slayer_streak tests slayer_master = 7
    return {
      task: task?.name ? String(task.name).toLowerCase() : null, taskId: task ? target : null, bossId,
      area: area ? (area.name || area.text || null) : null,
      remaining: task ? remaining : 0, assigned: task ? varp("slayer_count_original") : 0,
      master: master?.names?.[0] ?? null, masterId: master?.id ?? null,
      points: varbit("slayer_points"), streak: varbit(masterId === KRYSTILIA ? "slayer_wilderness_tasks_completed" : "slayer_tasks_completed"),
    };
  }
}

module.exports = { Sdk: SdkReadVarps };
