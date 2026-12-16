// Run after `yarn build`: node --test tests/task-manager-errors.test.cjs
// A task that throws is logged and retried; it never holds up the tasks after it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Task } = require("../dist/game/task/Task");
const { PluginContext } = require("../dist/plugins/PluginContext");

class FinishedTask extends Task { execute() { this.stop(); } }
class BrokenTask extends Task {
  runs = 0;
  broken = true;
  execute() {
    this.runs++;
    if (this.broken) throw new Error("broken");
  }
}
class HealthyTask extends Task {
  runs = 0;
  contexts = [];
  execute() { this.runs++; this.contexts.push(PluginContext.current()); }
}

test("a throwing task is logged each cycle and retried, and the other tasks still run and finish", (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const base = TaskManager.getTaskAmount();
  const previous = PluginContext.enter("BrokenPlugin");
  const broken = new BrokenTask(1);
  PluginContext.exit(previous);
  const healthy = new HealthyTask(1);
  t.after(() => { broken.stop(); healthy.stop(); TaskManager.process(); });
  for (const task of [new FinishedTask(1), broken, new FinishedTask(1), healthy]) TaskManager.submit(task);

  for (let cycle = 1; cycle <= 3; cycle++) {
    TaskManager.process();
    assert.deepEqual([broken.runs, healthy.runs], [cycle, cycle], `cycle ${cycle}`);
    assert.equal(errors.mock.callCount(), cycle, "every failure is logged");
    assert.equal(TaskManager.getTaskAmount() - base, 2, "the finished tasks are gone, the other two stay");
  }
  const [message, error] = errors.mock.calls[0].arguments;
  assert.match(message, /BrokenTask.*BrokenPlugin/);
  assert.equal(error.message, "broken");
  assert.deepEqual(healthy.contexts, [null, null, null], "the failed task's plugin context is left");

  broken.broken = false;
  TaskManager.process();
  assert.deepEqual([broken.runs, healthy.runs, errors.mock.callCount()], [4, 4, 3], "it carries on once it stops failing");
});

test("a task that stops itself and then throws is not run again", (t) => {
  t.mock.method(console, "error", () => {});
  const base = TaskManager.getTaskAmount();
  let runs = 0;
  class StoppedTask extends Task { execute() { runs++; this.stop(); throw new Error("broken"); } }
  TaskManager.submit(new StoppedTask(1));
  for (let cycle = 0; cycle < 3; cycle++) TaskManager.process();
  assert.deepEqual([runs, TaskManager.getTaskAmount() - base], [1, 0]);
});
