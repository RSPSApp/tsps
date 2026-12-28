// Run after `yarn build`: node --test tests/death-on-the-isle-chat-heads.test.cjs
//
// The words, rows and chat heads of Death on the Isle as its public recordings show them (fixtures/death-on-the-isle-lines.json:
// tick, speaker, animation, the NPC id of the head and the words, one row to a <br>). The quest's talks are driven with real
// packets, every plugin and the real transcripts, and each line the client is sent is checked against the recorded one.
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/death-on-the-isle.cjs");
const { h, assert } = X;
const RECORDED = require("./fixtures/death-on-the-isle-lines.json");

before(X.setup);
after(h.teardown);

const uid = (group, child) => (group << 16) | child;
const NAME = "[player name]";
const flat = (text) => text.replace(/(\w)-<br>(\w)/g, "$1-$2").replaceAll("<br>", " ");
const lines = new Map();
for (const [recording, entries] of Object.entries(RECORDED)) {
  for (const [tick, who, head, npc, text] of entries) lines.set(`${who}|${flat(text)}`, { where: `${recording} t${tick}`, head, npc, text });
}

/** What the client was sent for the line on screen. */
function sent(f) {
  const own = f.player.getPacketSender().getChatboxGroupId() === 217, group = own ? 217 : 231;
  const last = (name, match) => f.calls.findLast((call) => call.name === name && match(call.args))?.args;
  return {
    head: last("sendInterfaceAnimation", ([id]) => id === uid(group, 2))?.[1],
    npc: own ? null : last("sendNpcHeadOnInterface", ([, id]) => id === uid(group, 2))?.[0],
    text: h.core.ChatTextLayout.wrap(last("sendString", ([, id]) => id === uid(group, 6))?.[0] ?? "").join("<br>"),
  };
}

/** The client shows the form its own varbit gives the placed NPC. */
function headName(f, id) {
  const { NpcDefinition, CacheDefinitions } = h.core, { transforms, transformVarbit } = CacheDefinitions.getNpc(id) ?? {};
  const form = transforms?.length ? transforms[X.varbit(f, transformVarbit)] ?? transforms.at(-1) : id;
  return form < 0 ? null : NpcDefinition.forId(form)?.getName();
}

const seen = new Set();
for (const [talk, [who, open, picks]] of Object.entries(X.TALKS)) {
  test(`${talk}: recorded words, rows and heads`, () => X.each(async (t) => {
    const f = X.actor(t, who), left = [...picks];
    const animate = f.player.getPacketSender().sendInterfaceAnimation;
    f.player.getPacketSender().sendInterfaceAnimation = function (...args) {
      f.calls.push({ tick: f.tick, name: "sendInterfaceAnimation", args: args.map((arg) => arg?.getId?.() ?? arg) });
      return animate.apply(this, args);
    };
    const wrong = [];
    let shown = 0;
    await X.readThrough(f, open, left, ({ who: speaker, text }) => {
      shown++;
      if (["menu", "StatementDialogue", "ItemStatementDialogue", "DoubleItemStatementDialogue"].includes(speaker)) return;
      const key = `${speaker === "PLAYER" ? "player" : speaker}|${text.replace(/(\w)- (\w)/g, "$1-$2").replaceAll(f.player.getDisplayName(), NAME)}`;
      const live = lines.get(key);
      if (!live) return; // another branch's line, which no public recording shows
      seen.add(key);
      const now = sent(f);
      if (now.npc !== null) assert.equal(headName(f, now.npc), speaker, `${key}: whose head the client shows for ${now.npc}`);
      const named = live.text.includes(NAME), rows = (words) => words.split("<br>").length;
      const wanted = named ? live.head - rows(live.text) + rows(now.text) : live.head;
      const words = named ? flat(now.text).replaceAll(f.player.getDisplayName(), NAME) : now.text;
      if (now.head !== wanted || now.npc !== live.npc || words !== (named ? flat(live.text) : live.text)) wrong.push([live.where, live, now]);
    });
    assert.deepEqual(left, [], "every pick made");
    assert.ok(shown > 0, "the talk opens");
    assert.deepEqual(wrong, []);
  }));
}

test("every recorded line of those talks is still said", () => {
  const missing = [...lines].filter(([key]) => !seen.has(key)).map(([key, { where }]) => `${where} ${key}`);
  assert.deepEqual(missing, []);
});

// The transcript has two spaces at "them  through". Its recorded 589 is also the fallback.
// Give just this entry a distinct animation so the packet proves the lookup took place.
test("the player's window reply uses its recorded entry even across doubled whitespace", async (t) => {
  const heads = require("../plugins/quests/data/death-on-the-isle-chatheads.json").player;
  const words = "I have indeed. You must have a good eye to have seen them through a window as you walked by?";
  assert.equal(heads[words], 589);
  const [who, open] = X.TALKS["the uniform"], f = X.actor(t, who);
  const animations = [], sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = function (widget, id, ...args) {
    if (widget === uid(217, 2)) animations.push(id);
    return animate.call(this, widget, id, ...args);
  };
  heads[words] = 999;
  try {
    await X.readThrough(f, open, [], ({ text }) => {
      if (text === words) assert.equal(animations.at(-1), 999);
    });
    assert.equal(animations.filter(id => id === 999).length, 1);
  } finally {
    heads[words] = 589;
  }
});
