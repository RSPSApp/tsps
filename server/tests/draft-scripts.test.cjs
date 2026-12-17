// Draft scripts: in-memory `run` scripts the agent MCP defines (define_script), usable as plan rows, never saved.
// Run after `yarn build`: node --test tests/draft-scripts.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
const SdkPlugin = require("../plugins/player-sdk/PlayerSdk.plugin");
const Control = require("../plugins/bots/Control.Bots");
const Host = require("../plugins/bots/Host.Bots");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

function setup() {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "drafts-")), "bot-plans.json");
  Scripts.resetScripts([Scripts.defineBotScript({ id: "file_script", name: "File script", run: async () => {} })]);
  const handlers = {};
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: 2 } },
    emitCustomEvent: (name, payload) => handlers[name]?.(payload),
    onCustomEvent: (name, fn) => { handlers[name] = fn; },
    registerCommand() {}, log() {}, onPlayerLogout() {},
  };
  SdkPlugin.register(api);
  Control.registerControl(api);
  Host.host.scripts = null;
  Host.host.api = api;
  return api;
}
const control = (action, args = {}) => {
  const event = { action, ...args };
  Control.answer(event);
  if (event.error) throw new Error(event.error);
  return event.result;
};

test("a draft script is defined from code, listed with draft: true, redefined and removed; script files are never replaced", () => {
  setup();
  const made = control("draft-define", { id: "probe", name: "Probe", code: "log('hi'); return params.n;", params: { n: { type: "number", default: 3 } } });
  assert.equal(made.id, "probe");
  assert.equal(Host.scripts().get("probe").draft, true);
  assert.equal(Host.scripts().get("file_script").draft, false);
  assert.equal(Host.scripts().get("probe").params.n.default, 3);
  control("draft-define", { id: "probe", code: "return 2;" }); // again: replaced
  assert.equal(Scripts.getScript("probe").draft, true);
  assert.throws(() => control("draft-define", { id: "file_script", code: "return 1;" }), /script file/);
  assert.throws(() => control("draft-define", { id: "bad", code: "return (" }), /./);
  assert.throws(() => control("draft-define", { id: "Bad Id", code: "return 1;" }), /ids are/);
  control("draft-remove", { id: "probe" });
  assert.equal(Host.scripts().has("probe"), false);
  assert.throws(() => control("draft-remove", { id: "file_script" }), /script file/);
});

test("a draft script is a plan row of an unsaved run, but a saved plan refuses it", () => {
  setup();
  control("draft-define", { id: "probe", name: "Probe", code: "return 1;" });
  Host.deploy = ({ count, prefix }) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
  Plan.useHost({ ...Host, scripts: Host.scripts, api: { core: {} } });
  const plan = { id: "drafty", name: "Drafty", rows: [{ script: "probe", count: 1 }] };
  assert.throws(() => control("plan-save", { plan }), /draft script/);
  control("plan-save", { plan: { id: "ok", name: "Ok", rows: [{ script: "file_script", count: 1 }] } }); // a script file saves
  assert.throws(() => control("plan-save-run", { run: "nope", id: "x" }), /No run/);
});

test("the sdk:scripts listing carries a script's activity, so a trigger deploys a minigame's bots as that activity, not developer", () => {
  setup();
  Scripts.resetScripts([
    Scripts.defineBotScript({ id: "file_script", name: "File script", run: async () => {} }),
    Scripts.defineBotScript({ id: "lms_like", name: "LMS like", activity: "last-man-standing", run: async () => {} }),
  ]);
  Host.host.scripts = null;
  assert.equal(Host.scripts().get("lms_like").activity, "last-man-standing");
  assert.equal("activity" in Host.scripts().get("file_script"), false);
  Plan.useHost({ ...Host, scripts: Host.scripts, api: { core: {} } });
  const deps = Plan.triggerDeps({});
  assert.equal(deps.activityOf("lms_like"), "last-man-standing");
  assert.equal(deps.activityOf("file_script"), "developer");
});

test("a run's own time limit reaches the Runner: a run told to last until stopped has no timer, one left alone keeps the default", () => {
  const api = setup();
  const started = (extra) => { const event = { username: "nobody", id: "file_script", params: {}, ...extra }; api.emitCustomEvent("sdk:run-script", event); return event; };
  const forever = started({ timeoutMs: Infinity });
  assert.ifError(forever.error);
  assert.equal(forever.execution.timer, null, "Infinity: no timer");
  forever.execution.stop?.("cancelled", "test");
  const plain = started({});
  assert.ifError(plain.error);
  assert.ok(plain.execution.timer, "left out: the Runner's default 10-minute timer");
  plain.execution.stop?.("cancelled", "test");
});
