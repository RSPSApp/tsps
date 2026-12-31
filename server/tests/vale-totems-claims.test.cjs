const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Server } = require("../dist/Server");
const State = require("../plugins/minigames/valetotems/State.ValeTotems");
const Shared = require("../plugins/minigames/valetotems/Shared.ValeTotems");

const SITE = 3;
const MAX = 0x7fffffff;
let loot, pile;

before(async () => {
  h.key = "vale_totems";
  await h.setup([[1385, 3274], [1370, 3374]], { definitions: true });
  h.tick = h.worldTick;
  loot = Shared.obj("ent_totems_loot");
  const id = Shared.loc("ent_totems_site_3_offerings");
  pile = { type: "object_option", id, x: 1385, y: 3275, clickType: 1 };
});
after(() => h.teardown());

async function start(t, amount = 0, full = false) {
  const f = h.actor(t, { at: [pile.x, pile.y + 1, 0], stage: 70, attributes: { "account:onboarded": true } });
  const pack = f.player.getInventory();
  if (amount) pack.adds(loot, amount);
  if (full) pack.adds(h.core.ItemIdentifiers.BUCKET, pack.getFreeSlots());
  h.ticks(f, 3);
  State.set(f.player, SITE, { points: 20 });
  await h.dispatch(f, pile);
  assert.equal(State.get(f.player, SITE, "points"), 20);
  return f;
}

function check(f, amount, left = 20) {
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(loot), amount);
  assert.equal(State.get(f.player, SITE, "points"), left);
  assert.equal(h.core.World.getItems().filter(item => item.getOwner() === f.player.getUsername()).length, 0);
}

test("site 1 gives the miniquest pile once and shows the item statement", async t => {
  const f = h.actor(t, { at: [1370, 3373, 0], stage: 50, attributes: { "account:onboarded": true } });
  h.ticks(f, 3);
  State.set(f.player, 1, { points: 100 });
  await h.dispatch(f, { type: "object_option", id: Shared.loc("ent_totems_site_1_offerings"),
    x: 1370, y: 3374, clickType: 1 });
  assert.equal(State.get(f.player, 1, "points"), 100);
  h.tick(f);
  assert.equal(State.get(f.player, 1, "points"), 0);
  assert.equal(f.player.getInventory().getAmount(loot), 100);
  assert.equal(h.shown(f)?.text, "You collect 100 offerings.");
  assert.equal(h.stage(f), 60);
});

test("Claim adds the entire pile to a full pack at the stack limit", async t => {
  check(await start(t, MAX - 20, true), MAX, 0);
});

test("Claim leaves a pile intact if the stack is one short of room", async t => {
  check(await start(t, MAX - 19), MAX - 19);
});

test("the modified award must fit even when the base award fits", async t => {
  const f = await start(t, MAX - 20);
  const api = Shared.api();
  const emit = api.emitCustomEvent;
  let asked = 0;
  t.mock.method(api, "emitCustomEvent", function (name, event) {
    if (name === "minigame:points" && event.player === f.player) {
      asked++;
      event.points *= 2;
    }
    return emit.call(this, name, event);
  });
  check(f, MAX - 20);
  assert.equal(asked, 1);
});

test("Claim needs an empty slot without a stack", async t => {
  check(await start(t, 0, true), 0);
});

for (const [name, interrupt] of Object.entries({
  "equal replacement": p => p.getInventory().setItem(0, new h.core.Item(loot, 5)),
  "movement hold": p => p.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "cancelled teleport": p => { p.setTeleporting(true); p.setTeleporting(false); },
  "busy rewrite": p => p.getPacketSender().sendVarbit(12393, 0),
  "zero HP": p => p.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false),
  "logout": p => h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }),
  "same-tile relocation": p => p.moveTo(p.getLocation().clone()),
  "superseded interaction": p => p.interactionCleared("attack"),
  "transient modal": p => { p.getPacketSender().sendInterface(12); p.getPacketSender().sendInterfaceRemoval(); },
  "bank": p => p.getPacketSender().sendInterface(12),
})) test("Claim interrupted by " + name, async t => {
  const f = await start(t, 5);
  interrupt(f.player);
  check(f, 5);
  if (name === "bank") assert.equal(f.player.getInterfaceId(), 12);
});

test("an unregistered player cannot collect", async t => {
  const f = await start(t);
  h.core.World.getPlayers().remove(f.player);
  assert.equal(f.player.isRegistered(), false);
  check(f, 0);
});

test("a later visit leaves its enlarged pile for a new claim", async t => {
  const f = await start(t);
  State.set(f.player, SITE, { points: 40 });
  check(f, 0, 40);
  await h.dispatch(f, pile);
  check(f, 40, 0);
});

test("a cancelled shutdown retires the pending pickup", async t => {
  const f = await start(t);
  await new Promise(resolve => Server.shutdown("test", {
    afterPersist() { throw new Error("cancel test shutdown"); }, onCancelled: resolve,
  }));
  assert.equal(Server.shuttingDown, false);
  check(f, 0);
});
