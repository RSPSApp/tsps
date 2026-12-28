// Run after `yarn build`: node --test tests/sea-slug-stages.test.cjs
// Sea Slug: when the start and Kennith's talks change the quest's varp (159), against seven rsprox.com recordings
// (revisions 241 to 243, normal worlds), which all agree. Ticks are 82ae8a2e56814a0a9da1d437506f487b's.
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VARP = 159;
const CAROLINE = [5067, 2715, 3303, 0];
const KENNITH = [5065, 2766, 3288, 1];

before(async () => {
  h.key = "sea_slug";
  await h.setup([[2716, 3303], [2768, 3288]], { definitions: true });
});
after(() => h.teardown());

function actor(t, [id, x, y, z], stage) {
  const f = h.actor(t, { stage, at: [x, y - 2, z], done: [] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.FIREMAKING, 50);
  skills.setCurrentLevel(h.core.Skill.FIREMAKING, 50, false);
  f.npc = h.spawn(f, id, [x, y, z]);
  f.calls.length = 0;
  return f;
}
const sent = (f) => f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === VARP).map((call) => call.args[1]);
const started = (f) => f.messages.filter((message) => /You've started a new quest/.test(message.text)).length;

/** Continues to the line starting with `text`, answering menus with "Yes.". */
async function until(f, text) {
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, "Yes.");
    else if (line.text.startsWith(text)) return;
    else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-3))}`);
}

const TALKS = [
  ["the start", CAROLINE, 0, 1, "Ok, I'll go and see if they're ok.", "t287-297"],
  ["Kennith's first talk", KENNITH, 3, 4, "That's good advice, you stay here", "t453-472"],
  ["Kennith's second talk", KENNITH, 7, 8, "Okay, you wait here and I'll go figure", "t735-757"],
  ["Kennith's third talk", KENNITH, 9, 10, "Ok, when you have I'll come out.", "t778-795"],
];

for (const [name, npc, from, to, last, ticks] of TALKS) {
  test(`${name} moves ${from} -> ${to} once "${last}" is continued (${ticks})`, async (t) => {
    const f = actor(t, npc, from);
    await h.talk(f, f.npc);
    await until(f, last);
    assert.deepEqual(sent(f), [], "the client is sent no change while the line is up");
    assert.equal(h.stage(f), from);
    if (from === 0) assert.equal(started(f), 0);
    await h.continueLine(f);
    assert.deepEqual(sent(f), [to]);
    assert.equal(h.stage(f), to);
    if (from === 0) {
      assert.equal(started(f), 1, "the start message comes with it");
      assert.match(h.shown(f).text, /^I'll reward you for your time\./);
    } else assert.equal(h.shown(f), null);
  });

  test(`${name} left on its last line changes nothing, and plays again: walking off, a teleport, a death, a logout`, async (t) => {
    const leave = {
      walk: (f) => f.connection.dispatch([{ type: "move", worldX: f.player.getLocation().getX() - 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false }]),
      teleport: (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false),
      death: (f) => f.player.appendDeath(),
      logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
    };
    for (const [how, run] of Object.entries(leave)) {
      const f = actor(t, npc, from);
      const tile = f.player.getLocation().clone();
      await h.talk(f, f.npc);
      await until(f, last);
      await run(f);
      h.ticks(f, 12);
      assert.deepEqual(sent(f), [], how);
      assert.equal(h.stage(f), from, how);
      if (how === "logout") continue;
      assert.equal(h.shown(f), null, `${how} closes the chat`);
      f.player.moveTo(tile);
      h.ticks(f, 2);
      await h.talk(f, f.npc);
      await until(f, last);
      await h.continueLine(f);
      assert.equal(h.stage(f), to, `${how}, then talked through`);
    }
  });
}

test("two Continues of the last line in one tick move the quest once", async (t) => {
  const f = actor(t, KENNITH, 3);
  await h.talk(f, f.npc);
  await until(f, "That's good advice");
  const packet = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 3);
  assert.deepEqual(sent(f), [4]);
});
