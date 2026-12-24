// Run after `yarn build`: node --test tests/pandemonium-recordings.test.cjs
//
// Pandemonium as the public rsprox.com recordings on docs/quests/pandemonium/README.md show it. The ticks beside the
// tests are those of ef724086e59c45818cc3bb4adb258ec6 (revision 243, a normal world).
// Real packets, every plugin, the real transcripts; heads, songs and cameras are read from the packets that send them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
let core, N, I;

before(async () => {
  h.key = "pandemonium";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([[3025, 3208], [3054, 3193], [3032, 3040], [3050, 2968], [3069, 2987], [2084, 2730]], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
});
after(h.teardown);

/** A player of this quest, logged in at `stage`: a login brings back the tutorial ship (6 to 14) and Steve. */
function actor(t, { stage = 0, at = [3025, 3209, 0], items = [], name } = {}) {
  const f = h.actor(t, { stage, at, items, done: [], attributes: { "pandemonium:stage-version": 3 } });
  if (name) f.player.setUsername(name);
  const sender = f.player.getPacketSender();
  f.heads = {}; f.cameras = []; f.songs = [];
  const spy = (name, note) => {
    const real = sender[name];
    sender[name] = function (...args) { note(...args); return real.apply(this, args); };
  };
  spy("sendInterfaceAnimation", (uid, animation) => { f.heads[uid] = animation; });
  spy("sendCameraMoveTo", (x, y, height) => f.cameras.push(["from", x, y, height]));
  spy("sendCameraLookAt", (x, y, height) => f.cameras.push(["at", x, y, height]));
  spy("sendSong", (track) => f.songs.push([f.tick, track]));
  if (stage > 0) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.ticks(f, 3);
  return f;
}
const own = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const cups = (f) => f.player.getInventory().getAmount(I.OLD_CUP);
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

/** Reads on, a tick at a time, until `done()`, `quiet` ticks without a line, or a menu without a pick. */
async function read(f, { picks = [], quiet = 8, done = () => false } = {}) {
  const lines = [];
  const queue = [...picks];
  for (let idle = 0, i = 0; i < 700 && idle < quiet && !done(); i++) {
    const line = h.shown(f);
    if (!line?.text) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      const pick = queue.findIndex((option) => line.text.split("|").includes(option));
      if (pick < 0) break;
      await h.choose(f, queue.splice(pick, 1)[0]);
      continue;
    }
    if (line.who === "PLAYER" || line.npcId !== undefined) {
      const text = `${line.who}: ${line.text}`.replaceAll(f.player.getDisplayName(), "NAME");
      lines.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], text]);
    }
    await h.continueLine(f);
  }
  return lines;
}

const ship = (f) => require("../plugins/skills/sailing/StaticShips.Sailing").all().find((s) => s.boat.ownerPlayerId === f.player.getIndex());
async function deploy(f) {
  const { boat } = ship(f);
  await h.dispatch(f, { type: "object_option", id: core.CacheDefinitions.getLocId("sailing_intro_salvaging_hook"),
    x: boat.deckBaseX + 3, y: boat.deckBaseY + 2, clickType: 1 });
}
/** The intro HUD's steps, as [tick, step]. */
function introSteps(f) {
  const INTRO_HUD = 627;
  const steps = [], sender = f.player.getPacketSender(), script = sender.sendClientScript;
  sender.sendClientScript = function (id, ...args) { if (id === INTRO_HUD) steps.push([f.tick, args[0]]); return script.call(this, id, ...args); };
  return steps;
}
/** Stands the player at `at` and talks to `npc`. */
async function talk(f, npc, at) {
  if (at) f.player.moveTo(new core.Location(...at));
  h.ticks(f, 2);
  await h.talk(f, npc);
}
const steve = (f) => own(f, STEVE);
// The quest's own NPCs, under their ids before the client's multi.
const ABOARD_WILL = 14958, STEVE = 14967, SHIPYARD_JIM = 14973, OLD_GROG = 14976;
const PUB = [3050, 2968, 0], DOCK = [3059, 2978, 0];
const dockJim = (f) => h.spawn(f, N.JUNIOR_JIM, [3059, 2979, 0]);

// t1192, with a hammer and saw in the inventory; without them he points at the crates.
test("Jim sends only a player without the tools to the crates", async (t) => {
  for (const [items, words] of [[[], "You'll want to grab yourself some tools"], [[I.SAW], "You'll want to grab yourself some tools"], [[I.SAW, I.HAMMER], "Just use the gangplank over there"]]) {
    const f = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP, ...items] });
    await talk(f, dockJim(f), DOCK);
    const [, last] = (await read(f, { quiet: 12 })).at(-1);
    assert.ok(last.startsWith(`Junior Jim: ${words}`), last);
  }
});

test("a full pack takes no tool from the shipyard crates, and gets no box for one", async (t) => {
  const f = actor(t, { stage: 26, at: DOCK, items: [I.OLD_CUP] });
  await talk(f, dockJim(f), DOCK);
  await read(f, { quiet: 12 });
  const pack = f.player.getInventory();
  pack.adds(I.TINDERBOX, pack.getFreeSlots());
  for (const [crate, tool, x, y] of [["CRATE_OF_HAMMERS", I.HAMMER, 2082, 2721], ["CRATE_OF_SAWS", I.SAW, 2082, 2720]]) {
    const click = async () => {
      const from = f.calls.length, told = f.messages.length;
      f.player.moveTo(new core.Location(2083, y, 0));
      h.ticks(f, 2);
      await h.clickObject(f, core.ObjectIdentifiers[crate], [x, y]);
      return { boxes: f.calls.slice(from).filter(({ name, args }) => /^sendItemOnInterface/.test(name) && args.includes(tool)).length,
        told: f.messages.slice(told).map(({ text }) => text) };
    };
    const refused = await click();
    assert.deepEqual([pack.getAmount(tool), refused.boxes, h.stage(f)], [0, 0, 28], crate);
    assert.equal(h.shown(f), null, crate);
    assert.equal(refused.told.length, 1, refused.told.join("|"));
    pack.deleteNumber(I.TINDERBOX, 1);
    assert.equal((await click()).boxes, 1, crate);
    assert.equal(pack.getAmount(tool), 1);
    await h.continueLine(f);
  }
});
