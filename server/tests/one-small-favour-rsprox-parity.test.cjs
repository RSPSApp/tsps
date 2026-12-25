// Run after `yarn build`: node --test tests/one-small-favour-rsprox-parity.test.cjs
// One Small Favour as five public recordings play it (e7f12737, fc1f7ab9, a21ec6db, 7f3bb30e, c5626bac; their ticks are in
// docs/quests/one-small-favour/README.md): which continue hands an item over, the Apothecary's and Sanfew's menus, the
// lights, the vane and the scroll. Talks and clicks are packets on the quest capture harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, HERE, I, N, TALKS, partners, setup, begin, answer, playTo, shove, OVER, items } = require("./one-small-favour-harness.cjs");

const MULTI = "one-small-favour:multi";
const VANE = 5811, VANE_AT = [2702, 3476], ON_ROOF = [2702, 3475, 3];
const ANVIL = 2097, ANVIL_AT = [2712, 3495], AT_ANVIL = [2712, 3494, 0];
const LIGHT = [2545, 2969], AT_LIGHT = [2545, 2968, 0], SAPPHIRE_LIGHT = 5823;
const HAMMER = 2347, [IRON_BAR, BRONZE_BAR] = [2351, 2349];
const [BROKEN_DIRECTIONALS, DIRECTIONALS, BROKEN_ORNAMENT, ORNAMENT, BROKEN_PILLAR, PILLAR] = [4429, 4430, 4431, 4432, 4433, 4434];
const SAPPHIRE = 1607;
const BOX_LOG = 115; // a box's own line in the chat log (mesbox)

before(async () => {
  await setup();
  for (const [x, y] of [[2702, 3476], LIGHT]) h.core.RegionManager.loadMapFiles(x, y);
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const multi = (f) => Number(f.player.getAttribute(MULTI)) || 0;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const player = (t, options) => {
  const f = h.actor(t, { ...options, attributes: { "one-small-favour:save-version": 3, ...options.attributes } });
  for (const skill of ["SMITHING", "AGILITY", "CRAFTING"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60, false);
  h.tick(f);
  return f;
};
const escape = async (f) => { await f.connection.dispatch([{ type: "interface_close" }]); h.ticks(f, 4); };

/** Every line `talk` can send, as it is sent, by every way through its menus. */
async function everyLine(talk) {
  const sent = new Set(), api = h.PM.createApi("FavourLinesSent"), paths = [[]], seen = new Set();
  let who = null;
  api.onCustomEvent("npc-dialogue:line", ({ player: of, text }) => { if (of === who?.player) sent.add(String(text)); });
  while (paths.length) {
    const picks = paths.shift(), queue = [...picks], f = await begin({ ...talk, watch: (g) => { who = g; } });
    for (let i = 0, idle = 0; i < 90 && idle < 8; i++) {
      const line = h.shown(f);
      if (!line) { idle++; h.tick(f); continue; }
      idle = 0;
      if (line.who === "menu" && !queue.length) {
        if (!seen.has(line.text) && picks.length < 6) for (const option of line.text.split("|")) paths.push([...picks, option]);
        seen.add(line.text);
        break;
      }
      await answer(f, line.who === "menu" ? queue.shift() : undefined);
    }
    f.leave();
  }
  return sent;
}

/** The first menu of `f`'s talk. */
async function menuOf(f) {
  for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await answer(f);
  return h.shown(f)?.text.split("|") ?? [];
}

// ------------------------------------------------------------------ the airtight pot, the note and the scroll

test("the scroll: the mahogany log at zoom 400, 78 across and 128 down, with jingle 154 (c5626bac t2837)", async () => {
  const f = await playTo(TALKS["Yanni, the finish"], ["Here's the red mahogany you asked for."], "Yanni offers you two unusual");
  const sender = f.player.getPacketSender(), sent = [];
  for (const name of ["sendItemOnInterfaces", "sendInterfacePosition", "sendJingle"]) {
    const original = sender[name];
    sender[name] = function (...args) { sent.push([name, ...args]); return original.apply(this, args); };
  }
  await answer(f);
  const MODEL = (153 << 16) | 5;
  assert.deepEqual(sent.filter(([name, uid]) => name === "sendItemOnInterfaces" && uid === MODEL), [["sendItemOnInterfaces", MODEL, I.LOG, 400]]);
  assert.deepEqual(sent.filter(([name]) => name === "sendInterfacePosition"), [["sendInterfacePosition", MODEL, 78, 128]]);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle").map(([, id]) => id), [154]);
  assert.deepEqual([h.stage(f), count(f, I.LOG), count(f, I.KEY_RING), count(f, I.LAMP)], [280, 0, 1, 2]);
  f.leave();
});
