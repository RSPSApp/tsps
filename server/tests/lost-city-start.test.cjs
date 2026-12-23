// Run after `yarn build`: node --test tests/lost-city-start.test.cjs
// Lost City: when the quest starts, against nine rsprox.com recordings (normal worlds). All send varp 147 = 1 and "You've
// started a new quest: Lost City" as "So a leprechaun knows where Zanaris is eh?" is continued (577cff7c t2003-2004),
// not on the "Yes." before it. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WARRIOR = 1158;
const START_LINE = "So a leprechaun knows where Zanaris is eh?";
const PICKS = {
  "What are you camped out here for?|Do you know any good adventures I can go on?": "What are you camped out here for?",
  "Who's Zanaris?|What's Zanaris?|What makes you think it's out here?": "What makes you think it's out here?",
  "If it's hidden how are you planning to find it?|There's no such thing!": "If it's hidden how are you planning to find it?",
  "Please tell me.|Looks like you don't know either.": "Looks like you don't know either.",
};
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[3149, 3207]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const started = (f) => f.messages.filter(({ text }) => /You've started a new quest: .*Lost City/.test(text));
const varps = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === 147 && args[1] === 1);

function actor(t) {
  const f = h.actor(t, { stage: 0, at: [3150, 3207, 0], done: [] });
  f.warrior = h.spawn(f, WARRIOR, [3149, 3207, 0]);
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  return f;
}

/** Talks to the Warrior until `text` is on screen. */
async function talkTo(f, text, answer = "Yes.") {
  await h.talk(f, f.warrior);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk stopped at ${JSON.stringify(f.said.at(-1))}`);
    if (line.text === text) return;
    if (line.who === "menu") await h.choose(f, PICKS[line.text] ?? answer);
    else await h.continueLine(f);
  }
  assert.fail(`never reached ${text}`);
}

test("the quest starts, with live's message, as the player's line is continued", async (t) => {
  const f = actor(t);
  await talkTo(f, "Leprechaun?");
  assert.equal(h.stage(f), 0, "not on Yes.");
  await talkOn(f, START_LINE);
  assert.equal(h.stage(f), 0);
  assert.equal(started(f).length, 0);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Ye\.\. uh, no\./, "the Warrior goes on in the same tick");
  assert.equal(h.stage(f), 1);
  assert.deepEqual(started(f).map(({ tick }) => tick), [f.tick]);
  assert.deepEqual(varps(f).map(({ tick }) => tick), [f.tick]);
  for (let i = 0; i < 6 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(started(f).length, 1);
});

async function talkOn(f, text) {
  for (let i = 0; i < 10 && h.shown(f)?.text !== text; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, text);
}

test("saying no, or leaving before that line is continued, starts nothing and the talk plays again", async (t) => {
  const leave = {
    no: null,
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 3152, worldY: 3205, modifierFlags: 0, run: false }]),
    teleport: (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
    moved: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    death: (f) => f.player.appendDeath(),
    logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  };
  for (const [name, go] of Object.entries(leave)) {
    const f = actor(t);
    if (go) {
      await talkTo(f, START_LINE);
      await go(f);
    } else {
      await talkTo(f, "Right... Well good luck with it.", "No");
      await h.continueLine(f);
    }
    h.ticks(f, 8);
    assert.equal(h.stage(f), 0, name);
    assert.equal(started(f).length, 0, name);
  }
  const f = actor(t);
  await talkTo(f, START_LINE);
  await leave.walk(f);
  h.ticks(f, 6);
  await talkTo(f, START_LINE);
  await h.continueLine(f);
  assert.equal(h.stage(f), 1);
});

test("two Continues of the line in one tick start it once", async (t) => {
  const f = actor(t);
  await talkTo(f, START_LINE);
  const cont = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([cont, cont]);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 1);
  assert.equal(started(f).length, 1);
  assert.equal(varps(f).length, 1);
});
