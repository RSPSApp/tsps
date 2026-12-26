// Run after `yarn build`: node --test tests/one-small-favour-stale-lines.test.cjs
// One Small Favour's stale lines: a line, a box or a menu still open when something has moved the player away (`moveTo`).
// Continued or chosen from there it moves no stage, takes and gives nothing, opens nothing and says nothing more. First the
// steps that matter, by name, each with the same step on the spot as its control; then every line and every option of every
// talk of the page, found by walking through them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, onPage, NOT_OURS, AWAY, I, TALKS, setup, begin, answer, playTo, shove, progress } = require("./one-small-favour-harness.cjs");

const SCROLL = 153;
before(setup);
after(() => h.teardown());

const open = (f) => ({
  line: h.shown(f)?.text ?? null, chat: f.player.getPacketSender().getChatboxGroupId(),
  talk: f.player.getDialogueManager().isActive(), panel: f.player.getInterfaceId(),
});
const CLOSED = { line: null, chat: -1, talk: false, panel: -1 };
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };

/** Moves the player away from what is open and answers it from there. */
async function stale(f, option) {
  const [was, said, messages] = [progress(f), f.said.length, f.messages.length];
  f.player.moveTo(new h.core.Location(...AWAY));
  await answer(f, option);
  assert.equal(h.shown(f)?.text ?? null, null, "nothing more is said, at once");
  h.ticks(f, 14);
  assert.deepEqual(progress(f), was);
  assert.deepEqual(open(f), CLOSED);
  assert.deepEqual(at(f), AWAY);
  assert.deepEqual(f.said.slice(said), []);
  assert.deepEqual(f.messages.slice(messages).map(({ text }) => text).filter((text) => !/unlocked a new music track/.test(text)), []);
}

const has = (id, count = 1) => (f) => assert.equal(f.player.getInventory().getAmount(id), count);
/** What it is: the talk, the answers up to it, what is open as the player is moved, the option chosen then, the stage it moves to on the spot, and more it does there. */
const STEPS = [
  ["Yanni's start", "Yanni, the start", ["Is there anything else interesting to do around here?"], "Yes.|No.", "Yes.", 5],
  ["the blunt axe", "the forester, first", ["I need to talk to you about red mahogany.", "Okay, I'll take your axe to get it sharpened."], "The Jungle Forester hands you", null, 10, has(I.BLUNT_AXE)],
  ["the blunt axe, a second one", "the forester, the axe lost", ["I've lost your unsharpened axe, I need a new one."], "I know. Another jungle forester", null, 10, has(I.BLUNT_AXE)],
  ["Captain Shanks refuses", "Captain Shanks, first", ["Actually I have a favour to ask."], "Well...the choice is yours!", null, 15],
  ["Brian keeps the axe", "Brian, first", ["Do you sharpen axes?", "Look, can you sharpen this cursed axe or what?", "Ok, ok, I'll do it! I'll go and see Aggie."], "Ok, ok, I'll do it!", null, 20, has(I.BLUNT_AXE, 0)],
  ["Horvik takes the bars", "Horvik, first", ["Hi, I need to talk to you about chicken cages!"], "Oh, no, not another favour!", "Ok, I guess one good turn deserves another.", 60, has(I.STEEL_BAR, 0)],
  ["the herbal tincture", "the Apothecary, first", ["Talk about One Small Favour."], "The Apothecary shows you the herbal tincture", null, 62, has(I.TINCTURE)],
  ["the pot smashed", "the Apothecary, the salts not shown yet", ["Talk about One Small Favour."], "Oh blimey...", null, 63],
  ["Bleemadge's tea", "Bleemadge, the tea", ["I have a special tea here for you from Sanfew!"], "You hand over the cup", null, 86, has(I.TEA, 0)],
  ["the stodgy mattress", "Tindel, first", ["Wizard Cromperty sent me to get some iron oxide.", "Okay, I'll do it!"], "Great, many thanks indeed!", null, 110, has(I.STODGY)],
  ["the mattress filled", "Rantz, the lights on", ["Ok, I've helped that Gnome, he shouldn't bother you anymore."], "Yous creature dun a gud fing", null, 135, has(I.COMFY)],
  ["the iron oxide", "Tindel, the mattress filled", ["I have the mattress."], "Great! Let's have a look then.", null, 140, has(I.OXIDE)],
  ["the animate rock scroll", "Cromperty, the oxide", ["I have that iron oxide you asked for!"], "After some time, he comes back", null, 145, has(I.SCROLL)],
  ["the weather report", "Phantuwti, the vane fixed", ["I've fixed the weather vane!"], "Phantuwti starts compiling", null, 190, has(I.REPORT)],
  ["the report handed in", "Arhein, the report", ["What did you want me to do again?"], "You show the weather report", null, 195, has(I.REPORT, 0)],
  ["the breathing salts", "the Apothecary, the airtight pot", ["Talk about One Small Favour."], "That's great! Many thanks friend", null, 240, has(I.SALTS)],
  ["the medicine", "Horvik, the medicine", ["I have the tincture and the breathing salts."], "Great! Let's have a look at them then!", null, 245, has(I.SALTS, 0)],
  ["the chicken cages", "Horvik, five pigeon cages", ["I have the five pigeon cages you asked for!"], "Horvik works for sometime", null, 250, has(I.CHICKEN_CAGE, 5)],
  ["Seth's five cages", "Seth, five cages", [], "You show Seth the chicken cages", null, 255, has(I.CHICKEN_CAGE, 0)],
  ["the sharpened axe", "Brian, the good news", ["I've returned with good news."], "Brian hands you the sharpened axe", null, 270, has(I.SHARP_AXE)],
  ["the red mahogany", "the forester, the axe sharp", ["Good news, I have your sharpened axe!"], "The jungle forester shows you", null, 275, has(I.LOG)],
  ["the finish", "Yanni, the finish", ["Here's the red mahogany you asked for."], "Yanni offers you two unusual", null, 280, has(I.LAMP, 2)],
];
for (const [name, talk, picks, text, option, stage, more] of STEPS) test(`a stale line does nothing: ${name}`, async () => {
  const control = await playTo(TALKS[talk], picks, text);
  await answer(control, option);
  for (let i = 0; i < 3 && h.stage(control) !== stage; i++) h.tick(control);
  assert.equal(h.stage(control), stage, "on the spot");
  more?.(control);
  control.leave();
  const f = await playTo(TALKS[talk], picks, text);
  await stale(f, option);
  f.leave();
});

// ------------------------------------------------------------------ a forced move, and another box over it
for (const [name, talk, picks, text, option] of STEPS) {
  test(`a forced move under way counts as gone: ${name}`, async () => {
    const f = await playTo(TALKS[talk], picks, text);
    const [was, said] = [progress(f), f.said.length];
    shove(f);
    assert.notEqual(f.player.getForceMovement() ?? null, null);
    await answer(f, option);
    assert.deepEqual(progress(f), was, "before it lands");
    h.ticks(f, 14);
    assert.deepEqual([progress(f), open(f), f.said.slice(said)], [was, CLOSED, []], "and after");
    f.leave();
  });
  test(`another's lone box over it, continued in the same tick, moves nothing: ${name}`, async () => {
    const f = await playTo(TALKS[talk], picks, text);
    const [was, said] = [progress(f), f.said.length];
    h.core.ItemStatementDialogue.send(f.player, I.LAMP, "Something else altogether."); // as a feature opens one: nothing closed first
    if (option) await answer(f, option);
    else await h.continueLine(f);
    const up = f.player.getPacketSender().getChatboxGroupId();
    assert.equal(up, option ? 193 : -1, "the box is left up, but for its own continue");
    h.ticks(f, 14);
    assert.deepEqual([progress(f), f.player.getDialogueManager().isActive(), f.said.slice(said), f.player.getPacketSender().getChatboxGroupId()], [was, false, [], up]);
    f.leave();
  });
}

test("a talk that is not the quest's is left as it was: no owner of ours", async () => {
  const f = await begin({ npc: TALKS["Aggie, first"].npc, stage: 0 });
  assert.notEqual(h.shown(f), null);
  assert.equal(onPage(f), false);
  assert.equal(f.player.getPacketSender().getChatboxOwner(), undefined);
  f.leave();
});

// ------------------------------------------------------------------ every line and every option

/** Walks through `talk`, each new line and menu once, and tries each from elsewhere; how many there were. */
async function walkThrough(talk) {
  const seen = new Set(), paths = [[]], faults = [];
  while (paths.length) {
    const picks = paths.shift();
    const f = await begin(talk);
    const queue = [...picks];
    for (let step = 0, idle = 0; step < 90 && idle < 14; step++) {
      const line = h.shown(f);
      if (!line) {
        idle++;
        if (f.player.getInterfaceId() > 0) break; // a shop, a make menu or the scroll: the talk is over
        h.tick(f);
        continue;
      }
      idle = 0;
      if (!onPage(f)) break; // the NPC's own conversation
      const options = line.who === "menu" ? line.text.split("|").filter((option) => !NOT_OURS.has(option)) : [undefined];
      const key = `${line.who}: ${line.text}`;
      if (!seen.has(key)) {
        seen.add(key);
        for (const option of options) {
          const g = await replay(talk, picks, step, line.text);
          if (!g) continue; // a random line was another one
          try { await stale(g, option); } catch (error) { faults.push(`${key.slice(0, 80)} ${option ?? ""}: ${error.message.replace(/\s+/g, " ").slice(0, 300)}`); }
          g.leave();
          if (option && picks.length < 6) paths.push([...picks.slice(0, picks.length - queue.length), option]);
        }
      }
      if (line.who === "menu" && !queue.length) break;
      await answer(f, line.who === "menu" ? queue.shift() : undefined);
    }
    f.leave();
  }
  assert.deepEqual(faults, []);
  return seen.size;
}

/** A second player at the same step: the same answers, as many lines on. */
async function replay(talk, picks, steps, text) {
  const g = await begin(talk), queue = [...picks];
  for (let step = 0; step < steps; step++) await answer(g, h.shown(g)?.who === "menu" ? queue.shift() : undefined);
  if (h.shown(g)?.text === text) return g;
  g.leave();
  return null;
}

for (const [name, talk] of Object.entries(TALKS)) test(`every line and option, stale: ${name}`, async (t) => {
  t.mock.method(Math, "random", () => 0.6);
  assert.ok(await walkThrough(talk) >= 1);
});

test("the finish: the scroll closed from elsewhere changes nothing", async () => {
  const f = await playTo(TALKS["Yanni, the finish"], ["Here's the red mahogany you asked for."], "Yanni offers you two unusual");
  await answer(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  const was = progress(f);
  f.player.moveTo(new h.core.Location(...AWAY));
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.deepEqual(progress(f), was);
  f.leave();
});
