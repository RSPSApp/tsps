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

// ------------------------------------------------------------------ the Apothecary, Sanfew, Cromperty

/** Plays on from here: each line with the ticks the empty box before it stood, and what the partner's body did. */
async function hear(f, npc, lines) {
  const said = [], moves = [], perform = npc.performAnimation;
  npc.performAnimation = function (animation) { moves.push([animation.getId(), animation.getDelay?.()]); return perform.call(this, animation); };
  try {
    for (let i = 0; i < lines; i++) {
      await answer(f);
      let empty = 0;
      while (!h.shown(f) && empty < 5) {
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "an empty box");
        empty++;
        h.tick(f);
      }
      said.push([h.shown(f)?.text.slice(0, 30), empty]);
    }
  } finally { npc.performAnimation = perform; }
  return { said, moves };
}

test("the Apothecary at 60: an empty box for a tick where he turns, picks up the salts and stumbles (e7f12737 t1382-t1405)", async () => {
  const f = await playTo(TALKS["the Apothecary, first"], ["Talk about One Small Favour."], "Wow that was surprisingly easy!");
  const { said, moves } = await hear(f, partners.get(N.APOTHECARY), 7);
  assert.deepEqual(said, [["No problem, pleased to help.", 0], ["Oh...but...what about the brea", 1], ["Oh, yes, breathing salts...erm", 0], ["Ok...", 0],
    ["Yep, here they are....", 0], ["The Apothecary gets out a jar ", 1], ["Oh blimey...I've dropped the p", 1]]);
  assert.deepEqual(moves, [[827, 30], [846, 30]]);
  assert.equal(h.stage(f), 62);
  f.leave();
});

test("the Apothecary at 62, a talk left before the pot is smashed: he is asked for Horvik's salts and gets them out again (e7f12737 t1406-t1433)", async () => {
  const f = await begin(TALKS["the Apothecary, the salts not shown yet"]);
  await answer(f);
  await answer(f, "Talk about One Small Favour.");
  const lines = [];
  for (let i = 0; i < 12 && lines.length < 6; i++) {
    if (h.shown(f)) { lines.push(h.shown(f).text); await answer(f); } else h.tick(f);
  }
  assert.deepEqual(lines.map((text) => text.slice(0, 30)), ["What about the breathing salts", "Oh, yes, breathing salts...erm", "Ok...", "Yep, here they are....",
    "The Apothecary gets out a jar ", "Oh blimey...I've dropped the p"]);
  assert.equal(lines[0], "What about the breathing salts for Horvik?");
  assert.equal(h.stage(f), 63, "smashed as that line is continued");
  assert.equal(count(f, I.TINCTURE), 1, "one tincture");
  f.leave();
});

test("an empty box that is left stays left: a step away at it ends the Apothecary's talk", async () => {
  const f = await playTo(TALKS["the Apothecary, the salts not shown yet"], ["Talk about One Small Favour."], "Yep, here they are....");
  await answer(f);
  assert.equal(h.shown(f), null);
  await f.connection.dispatch([{ type: "move", worldX: HERE[0] - 1, worldY: HERE[1], modifierFlags: 0, run: false }]);
  h.ticks(f, 6);
  assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId(), h.stage(f)], [null, -1, 62]);
  f.leave();
});

test("Sanfew's menu names the dwarf only once he has been asked about dwarves (e7f12737 t1911-t1923, fc1f7ab9 t1892-t1904)", async () => {
  const f = await playTo(TALKS["Sanfew, first"], ["Are you taking any new initiates?"], "How does someone become");
  assert.equal(h.shown(f).text, "How does someone become an initiate?|Do you accept dwarves?|Ok, thanks.");
  await answer(f, "How does someone become an initiate?");
  await menuOf(f);
  assert.equal(h.shown(f).text, "How does someone become an initiate?|Do you accept dwarves?|Ok, thanks.");
  await answer(f, "Do you accept dwarves?");
  await menuOf(f);
  const all = "How does someone become an initiate?|Do you accept dwarves?|A dwarf I know wants to become an initiate.|Ok, thanks.";
  assert.equal(h.shown(f).text, all);
  await answer(f, "How does someone become an initiate?");
  await menuOf(f);
  assert.equal(h.shown(f).text, all, "and it stays");
  f.leave();
  const g = await playTo(TALKS["Sanfew, first"], ["Are you taking any new initiates?"], "How does someone become");
  assert.equal(h.shown(g).text.includes("A dwarf I know"), false, "another talk starts over");
  g.leave();
});

test("Cromperty goes straight to his questions without the essence claim (7f3bb30e t3442-t3451)", async () => {
  const f = await begin(TALKS["Cromperty, the oxide"]);
  await answer(f);
  assert.match(h.shown(f).text, /^You must be /);
  f.leave();
  const g = await begin({ ...TALKS["Cromperty, the oxide"], stage: 0, items: [] });
  await answer(g);
  assert.match(h.shown(g).text, /^Chat\./, "his own page keeps its menu");
  g.leave();
});

test("Arhein introduces himself to a player he hasn't met, once (a21ec6db t7439-t7455)", async () => {
  const f = await begin(TALKS["Arhein, never met"]);
  for (const [who, words] of [["Arhein", "Hello there!"], ["PLAYER", "Hello! Who are you?"], ["Arhein", "The name's Arhein. I'm a local merchant."]]) {
    assert.deepEqual([h.shown(f).who, h.shown(f).text.startsWith(words)], [who, true], words);
    await answer(f);
  }
  assert.ok(h.shown(f).text.split("|").includes("I need to talk T.R.A.S.H. to you."));
  assert.equal(f.player.getAttribute("current-affairs:arhein-met"), true);
  await escape(f);
  await h.talk(f, partners.get(N.ARHEIN));
  assert.equal(h.shown(f).text, "Hello again!");
  f.leave();
});

// ------------------------------------------------------------------ the airtight pot, the note and the scroll

test("live's own line breaks (7f3bb30e t4765, t5407, a21ec6db t6267, t6397, t7073, t7504, t7919, t8171)", async () => {
  const BREAKS = [
    ["Bleemadge, the T.R.A.S.H. fitted", ["Hey there, did you get your T.R.A.S.H?"], "Hey there, did you get your T.R.A.S.H? <br>Arhein said that he'd send one of this associates up with it."],
    ["the Apothecary, the airtight pot", [], "I am the Apothecary. I brew potions.<br>Do you need anything specific?"],
    ["Horvik, first", ["Hi, I need to talk to you about chicken cages!"], "Ok then! Great... tell me a little more about these chicken cages...<br>Cough Cough Cough!"],
    ["the Apothecary, first", ["Talk about One Small Favour."], "Wow that was surprisingly easy! <br>Fantastic, thanks very much."],
    ["Sanfew, first", [], "Well, that's the life of an adventurer.<br>Is it a deal, or not?"],
    ["Arhein, first", ["I need to talk T.R.A.S.H. to you."], "Yeah, I've heard that before!<br>Go on...tell me anyway."],
    ["Cromperty, first", [], " Just one small favour? Pop along to Port Khazard and get some iron oxide, it's a component of the spell."],
    ["Tindel, first", ["Wizard Cromperty sent me to get some iron oxide."], "Rust? What do you mean? <br>How much does it cost?"],
  ];
  for (const [talk, , text] of BREAKS) {
    // Any path through the talk: the line is sent with the recorded break wherever it comes.
    const sent = await everyLine(TALKS[talk]);
    assert.ok(sent.has(text), `${talk}: ${text}\n${[...sent].filter((line) => line.slice(0, 12).trim() === text.slice(0, 12).trim()).join("\n")}`);
  }
});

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
