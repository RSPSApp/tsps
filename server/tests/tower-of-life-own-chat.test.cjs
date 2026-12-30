// Run after `yarn build`: node --test tests/tower-of-life-own-chat.test.cjs
//
// Every scene of Tower of Life and the mind puzzle, with their chat lost on each of their ticks: closed, or replaced by one
// that has nothing to do with them. The scene goes, nothing more of it comes and the other chat stays as it is. Ours: no
// public recording shows it. Real packets, every plugin and the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, actor, tileOf, done, SCENES, climb, effigy, readTo, WAYS_OUT, YARD, SECOND_FLOOR, MACHINES_WORKING } = require("./helpers/tower-of-life-interruptions.cjs");

const CUTSCENE_VARBIT = 542, MINIMAP_VARBIT = 6719, SCARE_VARBIT = 3359;
const MENU = 219;
const OTHER = "Nothing to do with the tower.";
const TOP_FLOOR = [2649, 3220, 3], WAY_OUT = [2648, 3221, 2], COPIES = 6400;
const CAGED = 6155, EFFIGY = 6154, LOGS = 1511;
const AFTER = 25;

before(setup);
after(h.teardown);

const hasChat = (f) => f.player.getDialogueManager().isActive() || f.player.getPacketSender().getChatboxGroupId() >= 0;
const closeChat = (f) => f.player.getPacketSender().sendInterfaceRemoval();
/** The four kinds of chat. `left`: its group, and its words when a chain or a menu shows them. The second and the last have no chain. */
const CHATS = {
  "a dialogue": { open: (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER))), left: [229, OTHER] },
  "a lone message box": { open: (f) => h.core.StatementDialogue.send(f.player, OTHER), left: [229, undefined] },
  "a menu": { open: (f) => h.MultiChatboxPrompt.showPrompt("test", f.player, OTHER, ["Yes.", () => closeChat(f), "No.", () => closeChat(f)]), left: [MENU, "Yes.|No."] },
  "an item box": { open: (f) => h.core.ItemStatementDialogue.send(f.player, LOGS, OTHER), left: [193, undefined] },
};
const LOSSES = { closed: { lose: closeChat, left: [-1, undefined] } };
for (const [kind, { open, left }] of Object.entries(CHATS)) {
  LOSSES[`replaced by ${kind}`] = { lose: open, left };
  LOSSES[`closed, and ${kind} opened at once`] = { lose: (f) => { closeChat(f); open(f); }, left };
}

/** Answers the other chat: it closes, and nothing of the quest goes on. */
async function answer(f, [group], label) {
  if (group < 0) return;
  const stage = h.stage(f);
  if (group === MENU) await h.choose(f, "Yes.");
  else await f.connection.dispatch([{ type: "dialogue_continue", widgetId: group << 16, childIndex: group === 193 ? 0 : -1 }]);
  h.ticks(f, 5);
  assert.equal(hasChat(f), false, `${label}: answered, it closes`);
  assert.equal(h.stage(f), stage, `${label}: and moves nothing on`);
}

/** What a scene shows and plays, counted from here on. */
function sceneSends(f) {
  const sent = [], sender = f.player.getPacketSender();
  for (const name of ["sendSound", "sendGraphic", "sendCameraMoveTo", "sendCameraLookAt", "mountSubInterface"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push(name); return original(...args); };
  }
  return sent;
}

function assertLetGo(f, [group, words], label) {
  const { faded, camera, overlay, tabs, varbits } = f.view;
  assert.deepEqual({ faded, camera, overlay, tabs }, { faded: false, camera: false, overlay: false, tabs: true }, label);
  for (const id of [CUTSCENE_VARBIT, MINIMAP_VARBIT, SCARE_VARBIT]) assert.equal(varbits[id] ?? 0, 0, `${label}: varbit ${id}`);
  assert.equal(f.player.isUntargetable(), false, `${label}: targetable`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${label}: can walk`);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, `${label}: the other chat`);
  assert.equal(h.shown(f)?.text, words, `${label}: its words`);
  assert.equal(f.player.getDialogueManager().isActive(), group === 229 && words !== undefined, `${label}: no talk left waiting under it`);
}

const ALL_SCENES = {
  ...SCENES,
  "the blast": { stage: 10, ticks: 15, options: { at: SECOND_FLOOR }, start: async (f) => { await climb(f); await readTo(f, "Oh no..."); } },
  "\"Run away!\"": { stage: 10, ticks: 1, options: { at: SECOND_FLOOR }, start: async (f) => { await climb(f); await readTo(f, "Run away!"); } },
};

for (const [name, scene] of Object.entries(ALL_SCENES)) {
  for (const [how, { lose, left }] of Object.entries(LOSSES)) {
    test(`${name}: its chat ${how} on each tick ends it there`, async (t) => {
      let tried = 0;
      // Without a stage of its own to end on, the scene goes on after the last tick tried.
      for (let tick = 0; tick < (scene.last ?? scene.ticks + 1); tick++) {
        const label = `${name}, ${how} at +${tick}`;
        const f = actor(t, scene.stage, scene.options);
        await scene.start(f);
        h.ticks(f, tick);
        const at = tileOf(f);
        // The climb has no chat until its talk begins: there is none to close.
        if (left[0] < 0 && !hasChat(f)) {
          assert.equal(name, "the climb to the creation", label);
          done(f);
          continue;
        }
        tried++;
        lose(f);
        h.tick(f);
        const sent = sceneSends(f);
        h.ticks(f, AFTER);
        assert.equal(h.stage(f), scene.stage, label);
        assert.deepEqual(sent, [], label);
        assert.deepEqual(tileOf(f), at[0] >= COPIES ? WAY_OUT : at, label);
        // A scene that had them in its copy teleports them out, and a teleport closes an unanswered menu; the rest stays.
        const kept = at[0] >= COPIES && left[0] === MENU ? LOSSES.closed.left : left;
        assertLetGo(f, kept, label);
        await answer(f, kept, label);
        done(f);
      }
      assert.ok(tried > 0);
    });
  }
}

test("a scene that lost its chat plays again from its start", async (t) => {
  for (const name of ["the flight", "the scare's end", "the hand-off"]) {
    const scene = SCENES[name];
    const f = actor(t, scene.stage, scene.options);
    await scene.start(f);
    LOSSES["closed, and a dialogue opened at once"].lose(f);
    h.ticks(f, AFTER);
    await h.continueLine(f);
    await scene.start(f);
    h.ticks(f, scene.last);
    assert.equal(h.stage(f), scene.next, name);
    done(f);
  }
});

test("the hand-off: another chat over \"Wait! What about-\" keeps the alchemists down", async (t) => {
  const scene = SCENES["the hand-off"];
  for (const [kind, { open, left }] of Object.entries(CHATS)) {
    const f = actor(t, scene.stage, scene.options);
    await effigy(f);
    await readTo(f, "Wait! What about-");
    open(f);
    h.ticks(f, 2);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), left[0], kind);
    const sent = sceneSends(f);
    await answer(f, left, kind);
    h.ticks(f, AFTER);
    assert.deepEqual([h.stage(f), sent, hasChat(f)], [scene.stage, [], false], kind);
    done(f);
  }
});

test("a scene cut short leaves every varbit as it found it, the cage's too", async (t) => {
  const CAGE_VARBIT = 3354;
  // Vale Totems' spirits, which its ent visits roll anew at any time for a player who logs in.
  const spirits = (id) => id >= 17600 && id < 17760;
  const ways = { "its chat replaced": CHATS["a lone message box"].open, "a move": WAYS_OUT.move, "a teleport": WAYS_OUT.teleport, "a death": WAYS_OUT.death };
  for (const [name, scene] of Object.entries(ALL_SCENES)) {
    for (const [way, cut] of Object.entries(ways)) {
      const label = `${name}, ${way}`;
      const f = actor(t, scene.stage, { ...scene.options, attributes: MACHINES_WORKING });
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      assert.equal(f.view.varbits[CAGE_VARBIT], scene.stage < 11 ? 1 : 0, label);
      h.ticks(f, 3); // the login's own
      const found = { ...f.view.varbits };
      await scene.start(f);
      if (name === "the flight") assert.equal(f.view.varbits[CAGE_VARBIT], 0, `${label}: broken by then`);
      cut(f);
      h.ticks(f, AFTER);
      assert.equal(h.stage(f), scene.stage, label);
      const left = Object.entries(f.view.varbits).filter(([id, value]) => !spirits(id) && value !== (found[id] ?? 0));
      assert.deepEqual(left, [], label);
      done(f);
    }
  }
});

/** `from`: some steps from where the click's walk ends. */
const WALKS = {
  "the top ladder": { stage: 10, from: [2646, 3217, 2], starts: (f) => f.player.isUntargetable(), click: (f) => climb(f) },
  "Effigy, for the scare": { stage: 16, from: [YARD[0] - 4, YARD[1], 0], npc: [EFFIGY, [YARD[0] + 1, YARD[1], 0]], starts: (f) => !f.view.tabs },
  "Effigy, for the hand-off": { stage: 8, from: [YARD[0] - 4, YARD[1], 0], npc: [EFFIGY, [YARD[0] + 1, YARD[1], 0]], options: { attributes: MACHINES_WORKING }, starts: (f) => h.shown(f)?.text.startsWith("I've fixed") },
  // In the yard: round its cage there is no room to be on the way.
  "the Homunculus": { stage: 12, from: [YARD[0] - 4, YARD[1], 0], npc: [CAGED, [YARD[0] + 1, YARD[1], 0]], starts: (f) => h.shown(f) !== null },
};
for (const [where, { stage, from, npc, options, starts, click }] of Object.entries(WALKS)) {
  test(`a chat opened on the way to ${where} stays, and nothing starts`, async (t) => {
    for (const [kind, { open, left }] of Object.entries(CHATS)) {
      const f = actor(t, stage, { ...options, at: from });
      const target = npc && h.spawn(f, npc[0], npc[1]);
      target?.setScriptedMovement(true);
      const go = click ?? (() => h.dispatch(f, { type: "npc_option", index: target.getIndex(), clickType: 1 }));
      await go(f);
      assert.notDeepEqual(tileOf(f), from, `${kind}: on their way`);
      open(f);
      f.animations.length = 0;
      const sent = sceneSends(f);
      h.ticks(f, AFTER);
      assert.deepEqual([h.stage(f), sent, f.animations], [stage, [], []], kind);
      assertLetGo(f, left, kind);
      await answer(f, left, kind);
      await go(f);
      for (let i = 0; i < 5 && !starts(f); i++) h.tick(f);
      assert.ok(starts(f), `${kind}: the next click starts it`);
      done(f);
    }
  });
}

const MAGIC = ["With the aid of 5 fire runes.", "With the help of the magical dragonstones!", "Runecraft, enchant jewellery, perform alchemy.", "Turn them into bananas or peaches!"];

for (const [how, { lose, left }] of Object.entries(LOSSES)) {
  test(`the mind puzzle: its question ${how} takes the overlay and the camera with it`, async (t) => {
    for (const stage of [12, 14]) {
      for (let answered = 0; answered <= MAGIC.length; answered++) {
        const label = `${how}, from ${stage} after ${answered} answers`;
        const f = actor(t, stage, { at: TOP_FLOOR });
        await h.talk(f, h.spawn(f, CAGED, [2649, 3219, 3]));
        const queue = MAGIC.slice(0, answered);
        for (let i = 0; i < 100; i++) {
          const box = h.shown(f);
          if (box?.who === "menu" && !queue.length) break;
          if (box?.who === "menu") await h.choose(f, queue.shift());
          else if (box) await h.continueLine(f);
          else h.tick(f);
        }
        h.ticks(f, 3);
        assert.deepEqual([f.view.overlay, f.view.camera, h.shown(f)?.who], [true, true, "menu"], label);
        lose(f);
        h.tick(f);
        const sent = sceneSends(f);
        h.ticks(f, AFTER);
        assert.equal(h.stage(f), 14, label);
        assert.deepEqual(sent, [], label);
        assertLetGo(f, left, label);
        await answer(f, left, label);
        done(f);
      }
    }
  });
}

test("the mind puzzle: another chat over its opening message box ends it", async (t) => {
  for (const [how, { lose, left }] of Object.entries(LOSSES)) {
    const f = actor(t, 12, { at: TOP_FLOOR });
    await h.talk(f, h.spawn(f, CAGED, [2649, 3219, 3]));
    await readTo(f, "You must now make sense");
    h.tick(f);
    assert.deepEqual([f.view.overlay, f.view.camera], [true, true], how);
    lose(f);
    h.tick(f);
    const sent = sceneSends(f);
    h.ticks(f, AFTER);
    assert.deepEqual([h.stage(f), sent], [14, []], how);
    assertLetGo(f, left, how);
    await answer(f, left, how);
    done(f);
  }
});
