"use strict";

// A bot reads its Slayer task as a player's task overlay shows it: from the Slayer varps and varbits the client was sent, named from
// the cache's slayer_task table.

const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("getSlayerTask: none, then the task, count and master the server sent; a boss task names its boss", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const Slayer = require("../plugins/skills/slayer/Data.Slayer");
  const { CacheDefinitions } = s.core;
  const sender = s.player.getPacketSender();
  const varp = (name, v) => sender.sendConfig(CacheDefinitions.getVarpId(name), v);
  const varbit = (name, v) => sender.sendVarbit(CacheDefinitions.getVarbitId(name), v);
  assert.deepEqual([s.sdk.client.read.getSlayerTask().task, s.sdk.client.read.getSlayerTask().remaining], [null, 0]);

  const birds = [...Slayer.get().taskById.values()].find((task) => String(task.name).toLowerCase() === "birds");
  const vannaka = Slayer.masterForNpcName("Vannaka");
  varp("slayer_target", birds.id); varp("slayer_count", 17); varp("slayer_count_original", 25);
  varbit("slayer_master", vannaka.id); varbit("slayer_points", 12);
  const task = s.sdk.client.read.getSlayerTask();
  assert.deepEqual([task.task, task.taskId, task.remaining, task.assigned, task.master, task.points], ["birds", birds.id, 17, 25, "Vannaka", 12]);

  varp("slayer_count", 0);
  assert.equal(s.sdk.client.read.getSlayerTask().task, null, "a finished task is no task");

  const [bossId, boss] = [...Slayer.get().bosses.entries()][0];
  varp("slayer_target", Slayer.BOSS_TASK_ID); varp("slayer_count", 3); varbit("slayer_target_bossid", bossId);
  assert.equal(s.sdk.client.read.getSlayerTask().task, String(boss.name).toLowerCase());
});
