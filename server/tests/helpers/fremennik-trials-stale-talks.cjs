// The sweep of fremennik-trials-stale-*.test.cjs: one talk, every line and menu of every branch of it, left by every exit, and then
// the line continued or the option picked as the client that still shows it would. Nothing may follow.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const lab = require("./fremennik-trials-interrupts.cjs");
const { h, INTERRUPTIONS, LUMBRIDGE, at, near, each, logout, send, clicks, actor, carried, banked, onGround, saved, OVERLAYS, layOver } = lab;

const packet = (name) => (f) => send(f, clicks(f)[name]);
/** Exit -> how. `away`: the player ends in Lumbridge. The clicks close the chat instead, and are held in a scene. */
const EXITS = {
  ...Object.fromEntries(Object.entries(INTERRUPTIONS).map(([name, run]) => [name, { run, away: true }])),
  ...Object.fromEntries(["a walk", "Escape", "the run orb", "a prayer", "a worn item", "an emote", "a quest list row"].map((name) => [name, { run: packet(name) }])),
};
const LOGOUTS = { "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport };
/** A scene's longest wait between two lines. */
const WAIT = 24;

function untilLine(f) {
  for (let i = 0; i < WAIT && !h.shown(f); i++) h.tick(f);
  return h.shown(f);
}

/** The same talk every time: some lines are picked at random. */
async function open(t, setup) {
  const { random } = Math;
  Math.random = () => 0.3;
  t.after(() => { Math.random = random; });
  const f = actor(t, setup);
  if (setup.prepare) await setup.prepare(f);
  if (setup.start) await setup.start(f);
  else lab.startTalk(f, setup.npc, setup.variant);
  return f;
}

const answer = (f, line, pick) => {
  if (pick !== undefined) return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(pick) + 1 };
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([229, 11].includes(group) ? 4 : 5), childIndex: -1 };
};
const CONTINUE = null;

/** Plays `steps` (CONTINUE or a menu's pick); false when the talk ended early. */
async function replay(f, steps) {
  for (const step of steps) {
    if (!untilLine(f)) return false;
    if (step === CONTINUE) await h.continueLine(f);
    else await h.choose(f, step);
  }
  return true;
}

/** Every line and menu option of the talk, as the steps that lead to it and the answer it waits for. Each option of a menu once. */
async function nodes(setup) {
  const found = [], paths = [[]], tried = new Set();
  while (paths.length) {
    const steps = paths.pop();
    await each(async (t) => {
      const f = await open(t, setup);
      assert.ok(await replay(f, steps));
      for (let line = untilLine(f); line && steps.length < 90; line = untilLine(f)) {
        if (line.who !== "menu") {
          found.push({ steps: [...steps], pick: undefined, text: line.text });
          steps.push(CONTINUE);
          await h.continueLine(f);
          continue;
        }
        const fresh = line.text.split("|").filter((option) => !tried.has(`${line.text}>${option}`));
        for (const pick of fresh) {
          tried.add(`${line.text}>${pick}`);
          found.push({ steps: [...steps], pick, text: `${line.text} > ${pick}` });
          paths.push([...steps, pick]);
        }
        return;
      }
    });
  }
  return found;
}

/** `less` holds nothing that `more` does not. */
const within = (less, more) => { const left = [...more]; return less.every((item) => { const index = left.indexOf(item); if (index >= 0) left.splice(index, 1); return index >= 0; }); };

async function leave(setup, node, name, { run, away }) {
  await each(async (t) => {
    const f = await open(t, setup);
    assert.ok(await replay(f, node.steps));
    const line = untilLine(f), what = `${name} at "${node.text}"`;
    assert.ok(line, what);
    if (f.player.getMovementQueue().isMovementBlocked() && !away) return; // a scene holds these clicks: fremennik-trials-scene-interrupts
    if (name === "a worn item") f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(h.core.ItemIdentifiers.LEATHER_COWL, 1));
    const reply = answer(f, line, node.pick);
    await run(f);
    const was = saved(f), pack = carried(f), bank = banked(f), ground = onGround(f), said = f.said.length, messages = f.messages.length;
    const opened = [], sender = f.player.getPacketSender(), openMain = sender.sendInterface.bind(sender);
    sender.sendInterface = (id) => { opened.push(id); return openMain(id); };
    await send(f, reply);
    const same = () => {
      assert.deepEqual(saved(f), was, what);
      assert.deepEqual(banked(f), bank, what);
      // A death costs items, and Peer's house keeps its own.
      if (name === "death" || setup.keeps) return assert.ok(within(carried(f), pack), `${what}: ${carried(f)}`);
      assert.deepEqual(carried(f), pack, what);
      assert.deepEqual(onGround(f), ground, what);
    };
    same();
    h.ticks(f, away ? 12 : 4);
    same();
    assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
    assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
    assert.deepEqual(opened, [], `${what}: an interface`);
    assert.deepEqual(f.messages.slice(messages).map(({ text }) => text).filter((text) => !/^Oh dear|music track|gravestone|^You (?:have|can)|items/i.test(text)), [], what);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
    if (away) assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
  });
}

/** Another's box over the line, continued at once: nothing of the talk goes on, and the box stays. */
async function laidOver(setup, node, name, group) {
  await each(async (t) => {
    const f = await open(t, setup);
    assert.ok(await replay(f, node.steps));
    const what = `${name} over "${node.text}"`, sender = f.player.getPacketSender(), manager = f.player.getDialogueManager();
    assert.ok(untilLine(f), what);
    const was = saved(f), pack = carried(f), bank = banked(f), ground = onGround(f), place = at(f), said = f.said.length;
    const under = await layOver(f, group);
    h.ticks(f, 3);
    assert.deepEqual([saved(f), carried(f), banked(f), onGround(f), at(f)], [was, pack, bank, ground, place], what);
    assert.equal(sender.getChatboxGroupId(), under ? group : -1, `${what}: the box`);
    assert.equal(sender.getChatboxOwner(), undefined, `${what}: whose`);
    if (group !== 219) assert.equal(manager.isActive(), false, `${what}: the talk under it`);
    if (group !== 219) assert.deepEqual(f.said.slice(said), [], what);
    assert.equal(f.player.getInterfaceId() > 0, false, `${what}: an interface`);
  });
}

async function logOut(setup, node, name, first) {
  await each(async (t) => {
    const f = await open(t, setup);
    assert.ok(await replay(f, node.steps));
    const line = untilLine(f), what = `${name} at "${node.text}"`;
    first(f);
    const was = saved(f), pack = carried(f), bank = banked(f), said = f.said.length;
    logout(f);
    h.ticks(f, 14);
    assert.deepEqual(saved(f), was, what);
    assert.deepEqual(banked(f), bank, what);
    if (name !== "a logout while dying" && !setup.keeps) assert.deepEqual(carried(f), pack, what);
    assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
  });
}

/** Every exit at every line takes half an hour (FREMENNIK_SWEEP=full); otherwise the exits take turns along the lines. */
const FULL = process.env.FREMENNIK_SWEEP === "full";
const turn = (exits, index) => FULL ? exits : [exits[index % exits.length]];

/** One test for each talk. `lines`: how many lines and options it has at least, so that a talk that does not open fails. */
function sweep(talks) {
  for (const [name, make] of Object.entries(talks)) {
    test(`${name}: left at any line by any exit or under another's box, it gives, moves on and opens nothing`, async () => {
      const setup = make(), all = await nodes(setup);
      assert.ok(all.length >= (setup.lines ?? 2), `${all.length} lines: ${all.map(({ text }) => text)}`);
      if (setup.says) assert.ok(all.some(({ text }) => text.includes(setup.says)), `"${setup.says}" in ${JSON.stringify(all.map(({ text }) => text))}`);
      for (const [index, node] of all.entries()) {
        for (const [exit, how] of turn(Object.entries(EXITS).filter(([, { away }]) => away), index)) await leave(setup, node, exit, how);
        for (const [exit, how] of turn(Object.entries(EXITS).filter(([, { away }]) => !away), index)) await leave(setup, node, exit, how);
        for (const [exit, first] of turn(Object.entries(LOGOUTS), index)) await logOut(setup, node, exit, first);
        if (node.pick === undefined) for (const [over, group] of turn(Object.entries(OVERLAYS), index)) await laidOver(setup, node, over, group);
      }
    });
  }
}

module.exports = { sweep, laidOver, open, replay, nodes, untilLine, answer, EXITS };
