// Run after `yarn build`: node --test tests/selim-first-meeting.test.cjs
// Selim's first talk after Beneath Cursed Sands: every plugin, the server's definitions, real talk and menu packets,
// and the packets sent to the client. Live: rsprox.net recording 3170 (revision 232, a normal world), ticks 4452-4475.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SELIM = 4275; // bcs_selim, shown as 11489 once the quest is done
const WINTER_JUICE = 10851;
const MET_SELIM = 13852;
const ASKED = "sorceress-s-garden:osman-help-asked";
const HELP = "Is there anything I can help you with?";
const MENU = `MENU: ${HELP}|Could you sell me another Keris?|I'm good, thanks.`;
const MEETING = [
  ["PLAYER: You're not Osman. Who are you?", 554],
  ["Selim: My name is Selim. Osman is currently on a diplomatic visit. I expect to be filling in for him for the forseeable future.", 590],
  ["PLAYER: Okay... But where is he really?", 575],
  ["Selim: I have told you all that I can. Now, do you need something?", 555],
];

before(async () => {
  h.key = "prince_ali_rescue";
  await h.setup([[3288, 3180]], { definitions: true });
});
after(() => h.teardown());

function actor(t, attributes = {}) {
  const f = h.actor(t, { at: [3288, 3180, 0], done: [], stage: h.quest().completionValue, attributes });
  for (const name of ["Contact!", "Beneath Cursed Sands"]) {
    const quest = h.QuestRuntime.questNamed(name);
    quest.setStage(f.player, quest.completionValue);
  }
  f.heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id, ...rest) => { f.heads.push(id); return animate(uid, id, ...rest); };
  f.selim = h.spawn(f, SELIM, [3288, 3181, 0]);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const met = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === MET_SELIM).map(({ tick, args }) => [tick, args[1]]);
async function talk(f, picks = []) {
  const said = await h.converse(f, () => h.talk(f, f.selim), picks);
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 2);
  return said.map((line) => line.replace(/^MENU\[.*?\]: /, "MENU: "));
}

test("he introduces himself once, with live's lines, heads, varbit and menu", async (t) => {
  const f = actor(t);
  assert.deepEqual(await talk(f), [...MEETING.map(([line]) => line), MENU]);
  assert.deepEqual(f.heads, MEETING.map(([, id]) => id));
  assert.deepEqual(met(f), [[f.said.find(({ text }) => text.startsWith("I have told you")).tick, 1]]);
  assert.equal((await talk(f))[0], "Selim: Do you need something?");
  assert.equal(met(f).length, 1);
});

test("the help option goes on to his answer", async (t) => {
  const said = await talk(actor(t), [HELP]);
  assert.ok(said.some((line) => line.startsWith("Selim: Like my master, I am partial to juice")));
  assert.match(said.at(-1), /^MENU: Where do I get sq'irks\?/);
});

test("walking off or a teleport before the last line leaves him to be met again", async (t) => {
  const leave = {
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 3288, worldY: 3177, modifierFlags: 0, run: false }]),
    teleport: (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
  };
  for (const [name, run] of Object.entries(leave)) {
    const f = actor(t);
    await h.talk(f, f.selim);
    await h.continueLine(f);
    await run(f);
    h.ticks(f, 5);
    assert.deepEqual(met(f), [], name);
    f.player.moveTo(new h.core.Location(3288, 3180, 0));
    h.tick(f);
    assert.equal((await talk(f))[0], MEETING[0][0], name);
  }
});

test("unchanged: before the quest's end, once Osman has asked for juice, and with juice to hand in", async (t) => {
  const early = actor(t);
  const quest = h.QuestRuntime.questNamed("Beneath Cursed Sands");
  quest.setStage(early.player, 106);
  h.tick(early);
  assert.equal((await talk(early)).includes(MEETING[0][0]), false);
  assert.equal((await talk(actor(t, { [ASKED]: true })))[0], "Selim: Do you need something?");
  const carrying = actor(t);
  carrying.player.getInventory().adds(WINTER_JUICE, 1);
  assert.equal((await talk(carrying))[0], "PLAYER: I have some sq'irk juice for you.");
  assert.equal(carrying.player.getInventory().getAmount(WINTER_JUICE), 0);
  assert.equal((await talk(carrying))[0], MEETING[0][0], "and then he is met");
});
