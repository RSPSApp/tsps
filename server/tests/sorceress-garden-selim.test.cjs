// Run after `yarn build`: node --test tests/sorceress-garden-selim.test.cjs
// Selim asks for sq'irk juice and so opens the Sorceress's Garden, as Osman does before Beneath Cursed Sands.
// Every plugin, the server's definitions, real talk and menu packets, and the packets sent to the client.
// Live: rsprox.net recording 3170 (revision 232, a normal world), ticks 4457-4477.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SELIM = 4275; // bcs_selim, shown as 11489 once Beneath Cursed Sands is done
const APPRENTICE = 1808;
const JUICE_WANTED = 3329;
/** Beneath Cursed Sands' saved flags with "met Selim" (varbit 13852, bit 29): these are talks after the first. */
const MET_SELIM = { "quest.beneath_cursed_sands.varp3421": 1 << 29 };
const HELP = "Is there anything I can help you with?";
const SQIRKS = "I'd like to talk about sq'irks.";
const KERIS = "Could you sell me another Keris?";
const BYE = "I'm good, thanks.";
const ASKS = "Like my master, I am partial to juice from the sq'irk fruit. I would appreciate it if you could bring me some.";
const TOPICS = "Where do I get sq'irks?|How should I squeeze the fruit?|Is there a reward for getting these sq'irks?"
  + "|What's so good about sq'irk juice?|I should go.";

before(async () => {
  h.key = "prince_ali_rescue";
  await h.setup([[3288, 3180]], { definitions: true });
});
after(() => h.teardown());

function actor(t, attributes = {}) {
  const f = h.actor(t, { at: [3288, 3180, 0], done: [], stage: h.quest().completionValue, attributes: { ...MET_SELIM, ...attributes } });
  for (const name of ["Contact!", "Beneath Cursed Sands"]) {
    const quest = h.QuestRuntime.questNamed(name);
    quest.setStage(f.player, quest.completionValue);
  }
  f.heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id, ...rest) => { f.heads.push({ tick: f.tick, id }); return animate(uid, id, ...rest); };
  f.selim = h.spawn(f, SELIM, [3288, 3181, 0]);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const juiceWanted = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === JUICE_WANTED).map(({ tick, args }) => [tick, args[1]]);
/** Everything said in one talk, menus as their options, answering menus with `picks`. */
async function talk(f, picks = [], npc = f.selim) {
  const said = await h.converse(f, () => h.talk(f, npc), picks);
  f.player.closeInterruptibleInterfaces();
  h.ticks(f, 2);
  return said.map((line) => line.replace(/^MENU\[.*?\]: /, "MENU: "));
}
function gardenOpen(f) {
  const status = { player: f.player };
  h.PM.emitCustomEvent("sorceress-s-garden:osman-help-status", status);
  return status.unlocked;
}

test("before the ask Selim's menu offers help; taking it opens the garden and changes his menu", async (t) => {
  const f = actor(t);
  assert.equal(gardenOpen(f), false);
  const first = await talk(f, [HELP]);
  assert.deepEqual(first, ["Selim: Do you need something?", `MENU: ${HELP}|${KERIS}|${BYE}`, `PLAYER: ${HELP}`, `Selim: ${ASKS}`, `MENU: ${TOPICS}`]);
  const at = (text) => f.said.find((line) => line.text === text).tick;
  assert.deepEqual(juiceWanted(f), [[at(ASKS), 1]], "the varbit goes out with his line, once");
  assert.equal(f.heads.find(({ tick }) => tick === at(HELP) && f.said.some((line) => line.who === "PLAYER" && line.tick === tick)).id, 588);
  assert.equal(gardenOpen(f), true);
  const second = await talk(f);
  assert.deepEqual(second, ["Selim: Do you need something?", `MENU: ${SQIRKS}|${KERIS}|${BYE}`]);
  assert.equal(juiceWanted(f).length, 1);
});

test("the apprentice will then teleport the player", async (t) => {
  for (const asked of [false, true]) {
    const f = actor(t);
    if (asked) await talk(f, [HELP, "I should go."]);
    const status = { player: f.player, npcId: APPRENTICE, text: "If the player has talked to Osman about the Sorceress's Garden:" };
    assert.equal(require("../plugins/minigames/SorceresssGarden.plugin")._test.answerCondition(status), asked);
  }
});

test("leaving before his line, by walking, a teleport or another option, asks nothing", async (t) => {
  const leave = {
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 3288, worldY: 3177, modifierFlags: 0, run: false }]),
    teleport: (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
  };
  for (const [name, run] of Object.entries(leave)) {
    const f = actor(t);
    await h.talk(f, f.selim);
    await h.continueLine(f);
    await h.choose(f, HELP);
    assert.equal(h.shown(f).text, HELP, name);
    await run(f);
    h.ticks(f, 5);
    assert.deepEqual([juiceWanted(f), gardenOpen(f)], [[], false], name);
    f.player.moveTo(new h.core.Location(3288, 3180, 0));
    h.tick(f);
    assert.match((await talk(f, [])).at(-1), /^MENU: Is there anything/, name);
  }
  const f = actor(t);
  await talk(f, [BYE]);
  assert.deepEqual([juiceWanted(f), gardenOpen(f)], [[], false]);
});

test("asked about sq'irks with no juice carried, Selim explains instead of thanking for it", async (t) => {
  const f = actor(t, { "sorceress-s-garden:osman-help-asked": true });
  const said = await talk(f, [SQIRKS]);
  assert.deepEqual(said.slice(-3), [`PLAYER: ${SQIRKS}`, "Selim: Of course. What would you like to know?", `MENU: ${TOPICS}`]);
});

test("a player who asked Osman keeps it: the varbit at login, and Selim's later menu", async (t) => {
  const f = actor(t, { "sorceress-s-garden:osman-help-asked": true });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(juiceWanted(f).map(([, value]) => value), [1]);
  assert.deepEqual(await talk(f), ["Selim: Do you need something?", `MENU: ${SQIRKS}|${KERIS}|${BYE}`]);
  const fresh = actor(t);
  h.PM.emitPlayerLogin({ player: fresh.player, username: fresh.player.getUsername() });
  assert.equal(juiceWanted(fresh).some(([, value]) => value === 1), false);
});
