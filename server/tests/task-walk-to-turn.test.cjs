// A player's turn runs their own walk-to tasks: once a cycle, until they stop, also those submitted during the turn, and
// it does not go through everyone's tasks when they have none. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { TaskManager } = require("../dist/game/task/TaskManager.js");
const { Task } = require("../dist/game/task/Task.js");
const { TaskType } = require("../dist/game/task/TaskType.js");

class Walk extends Task {
  constructor(key, runs, type = TaskType.WALK_TO) { super(1, key, false); this.type = type; this.runs = runs; this.ran = 0; }
  execute() { if (++this.ran >= this.runs) this.stop(); }
}

test("a player's walk-to runs on their turn, once a cycle, until it stops", () => {
  const me = {}, other = {};
  const mine = new Walk(me, 2), theirs = new Walk(other, 5);
  TaskManager.submit(mine);
  TaskManager.submit(theirs);
  TaskManager.processWalkTo(me);
  TaskManager.processWalkTo(me);
  assert.deepEqual([mine.ran, theirs.ran], [1, 0]);
  TaskManager.process();
  TaskManager.processWalkTo(me);
  assert.equal(mine.isRunning(), false);
  const again = new Walk(me, 1);
  TaskManager.submit(again);
  TaskManager.process();
  TaskManager.processWalkTo(me);
  assert.equal(again.ran, 1, "a later one runs too");
  theirs.stop();
  TaskManager.process();
});

test("a turn without a walk-to reads nobody's tasks", (t) => {
  const idle = {};
  let read = 0;
  const others = Array.from({ length: 50 }, () => new Walk({}, 99, TaskType.DEFAULT));
  for (const task of others) TaskManager.submit(task);
  TaskManager.process();
  for (const task of others) { const { type } = task; Object.defineProperty(task, "type", { configurable: true, get: () => { read++; return type; } }); }
  t.after(() => { for (const task of others) task.stop(); TaskManager.process(); });
  TaskManager.processWalkTo(idle);
  assert.equal(read, 0);
});
