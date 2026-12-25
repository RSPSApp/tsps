// Run after `yarn build`: node --test tests/tears-of-guthix-stale-lines.test.cjs
//
// Every talk with Juna, in the quest and after it, left at every line and menu: moved far away, teleporting or dying, and
// then the line continued or the option picked. Nothing may follow. A walk, Escape, the run orb, an emote and a prayer
// close the chat, and a continue after them does nothing either. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LUMBRIDGE, BESIDE_JUNA, JUNA, AWAY, CLICKS, home, send, readyToTeleport, logout, each, OTHER_BOXES, box } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Cave = require("../plugins/minigames/tearsofguthix/Cave.TearsOfGuthix");

const PAGE = "Tears of Guthix", JUNA_NPC = 5785;
const INTRO = "tears-of-guthix:heard-intro", STORIES = "tears-of-guthix:stories", REMINDERS_OFF = "tears-of-guthix:reminders-off";
const TEARS = "Tell me about the Tears of Guthix", NEW_STORY = "Tell me a new story.", HER_STORY = "You tell me a story.";
let I;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

/** Talk -> how it starts, and the menus' picks. */
const TALKS = {
  "the first meeting": [{ stage: 0 }, ["What are the Tears of Guthix?", "Okay...", "Yes."]],
  "no story to tell": [{ stage: 0, intro: true }, ["Okay...", "No."]],
  "who she is, asked again": [{ stage: 0, intro: true }, ["A story?", "Not now"]],
  "her own story, before the quest": [{ stage: 0, intro: true }, [HER_STORY, TEARS]],
  "a new story, before the quest": [{ stage: 0, intro: true }, [HER_STORY, NEW_STORY]],
  "the way to the cave": [{ stage: 1 }, ["But I don't know how to reach the cave!"]],
  "the Tears, before the bowl": [{ stage: 1 }, ["What are the Tears of Guthix?"]],
  "the bowl": [{ stage: 1, items: () => [I.STONE_BOWL] }, []],
  "the stone on Juna": [{ stage: 1, variant: "starting-off-using-the-magic-stone-on-juna" }, []],
  "a visit": [{ stage: 2 }, ["Okay..."]],
  "Story": [{ stage: 2, option: 2 }, []],
  "her first story": [{ stage: 2 }, [HER_STORY]],
  "her second story": [{ stage: 2, told: 1 }, [HER_STORY, NEW_STORY]],
  "her third story": [{ stage: 2, told: 2 }, [HER_STORY, NEW_STORY]],
  "the cave goblins again": [{ stage: 2, told: 3 }, [HER_STORY, "Tell me about the Cave Goblins"]],
  "reminders off": [{ stage: 2 }, ["I don't want any messages reminding me to return here."]],
  "reminders on": [{ stage: 2, remindersOff: true }, ["I'd like to receive messages prompting me to return here."]],
};

async function open(t, { stage, items = () => [], intro = stage > 0, told = 0, remindersOff = false, variant, option = 1 }) {
  const f = h.actor(t, { stage, at: BESIDE_JUNA, done: [], items: items(),
    attributes: { [INTRO]: intro, [STORIES]: told, [REMINDERS_OFF]: remindersOff, "account:onboarded": true } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 50);
  readyToTeleport(f);
  h.ticks(f, 2);
  if (variant) h.QuestRuntime.startTranscript(h.PM.createApi("TearsOfGuthixStaleTest"), f.player, JUNA_NPC, PAGE, variant);
  else await h.clickObject(f, JUNA, [3252, 9516], option);
  assert.ok(h.shown(f), "she answers");
  return f;
}

/** Continues the line on screen, or picks the menu's next option; false when the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else if (picks.length) await h.choose(f, picks.shift());
  else return false;
  return !!h.shown(f);
}

const saved = (f) => ({
  stage: h.stage(f), intro: f.player.getAttribute(INTRO), told: f.player.getAttribute(STORIES), remindersOff: f.player.getAttribute(REMINDERS_OFF),
  points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE), crafting: f.player.getSkillManager().getExperience(h.core.Skill.CRAFTING),
  collecting: Cave.isPlaying(f.player),
});
const bowls = (f) => f.player.getInventory().getAmount(I.STONE_BOWL);
/** All a reply could change: the quest's own state and every item carried. */
const state = (f) => ({ ...saved(f), carried: f.player.getInventory().getItems().map((item) => (item?.getId() > 0 ? [item.getId(), item.getAmount()] : null)) });
const lastCamera = (f) => f.calls.findLast(({ name }) => /^sendCamera/.test(name))?.name;

/** Plays the talk to its `depth`-th line: the actor, or null when the talk is shorter. */
async function toLine(t, setup, picks, depth) {
  const f = await open(t, setup), left = [...picks], sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return original(...args); };
  }
  for (let i = 0; i < depth; i++) if (!await goOn(f, left)) return null;
  const line = h.shown(f);
  return line.who === "menu" && !left.length ? null : { f, line, pick: left[0] };
}

/** The control: the same exit from the same line with no reply, `ticks` ticks on. What the exit itself takes, such as the bowl, is not judged. */
async function unanswered(setup, picks, depth, leave, ticks) {
  let end = null;
  await each(async (t) => {
    const reached = await toLine(t, setup, picks, depth);
    if (!reached) return;
    await leave(reached.f);
    h.ticks(reached.f, ticks);
    end = state(reached.f);
  });
  return end;
}

for (const [talk, [setup, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, it gives, moves on and opens nothing`, async () => {
    let depth = 0;
    for (let more = true; more; depth++) {
      for (const [name, leave] of Object.entries({ ...AWAY, ...CLICKS })) {
        const control = name in AWAY ? await unanswered(setup, picks, depth, leave, 14) : null;
        await each(async (t) => {
          const reached = await toLine(t, setup, picks, depth);
          if (!reached) { more = false; return; }
          const { f, line, pick } = reached, what = `${name} at "${line.text}"`, away = name in AWAY;
          const group = f.player.getPacketSender().getChatboxGroupId();
          const was = saved(f), carried = bowls(f), said = f.said.length, opened = [];
          await leave(f);
          const sender = f.player.getPacketSender(), openMain = sender.sendInterface.bind(sender);
          sender.sendInterface = (id) => { opened.push(id); return openMain(id); };
          const before = state(f);
          // The client's answer to the box it had on screen.
          await send(f, line.who === "menu"
            ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(pick) + 1 }
            : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
          assert.deepEqual(state(f), before, `${what}: the reply`);
          assert.deepEqual(saved(f), was, what);
          h.ticks(f, away ? 14 : 4);
          assert.deepEqual(saved(f), was, what);
          if (away) assert.deepEqual(state(f), control, `${what}: as with no reply`);
          else assert.equal(bowls(f), carried, what);
          assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
          assert.deepEqual(opened, [], `${what}: an interface`);
          assert.notEqual(lastCamera(f), "sendCameraMoveTo", `${what}: the camera is kept`);
          if (away) assert.ok(home(f), `${what}: at ${f.player.getLocation()}`);
        });
      }
    }
    assert.ok(depth > 1, `${depth} lines`);
  });

  test(`${talk}: a logout at any line leaves everything as it was`, async () => {
    for (let depth = 0, more = true; more; depth++) {
      for (const [name, first] of Object.entries({ "a logout": () => {}, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] })) {
        await each(async (t) => {
          const reached = await toLine(t, setup, picks, depth);
          if (!reached) { more = false; return; }
          const { f, line } = reached, what = `${name} at "${line.text}"`, was = saved(f), carried = bowls(f);
          await first(f);
          logout(f);
          h.ticks(f, 6);
          assert.deepEqual(saved(f), was, what);
          if (name === "a logout") assert.equal(bowls(f), carried, what);
        });
      }
    }
  });
}

test("carried on without a break, each talk that changes something still does", async () => {
  const ends = { "the first meeting": { stage: 1 }, "the bowl": { stage: 2 }, "a visit": { collecting: true }, "reminders off": { remindersOff: true }, "reminders on": { remindersOff: false } };
  for (const [talk, expected] of Object.entries(ends)) await each(async (t) => {
    const [setup, picks] = TALKS[talk], f = await open(t, setup), left = [...picks];
    while (await goOn(f, left));
    const end = saved(f);
    for (const [key, value] of Object.entries(expected)) assert.equal(end[key], value, `${talk}: ${key}`);
  });
});

const PAN_LINE = /^There is a cave on the south side/, LAST_LINE = /^Mine some stone from that cave/;
const [, FIRST_PICKS] = TALKS["the first meeting"];
const cameras = (f) => f.calls.filter(({ name }) => /^sendCamera/.test(name)).map(({ name }) => name);

/** The quest just started, `ticks` ticks into the pan: at its first line, or its last. */
async function panning(t, last, ticks) {
  for (let depth = 1; depth < 40; depth++) {
    const reached = await toLine(t, { stage: 0 }, FIRST_PICKS, depth);
    if (!(last ? LAST_LINE : PAN_LINE).test(reached?.line.text)) continue;
    h.ticks(reached.f, ticks);
    assert.deepEqual(cameras(reached.f), ["sendCameraMoveTo"], "held while she talks");
    return reached.f;
  }
  return assert.fail("no pan");
}

for (const closed of [true, false]) for (const [name, open] of Object.entries(OTHER_BOXES)) {
  test(`the start's camera goes back when ${name} ${closed ? "opens as her box closes" : "takes her box's place"}, and the box stays`, async () => {
    for (const last of [false, true]) for (let ticks = 0; ticks < 4; ticks++) await each(async (t) => {
      const f = await panning(t, last, ticks), what = `${last ? "last" : "first"} line, ${ticks} ticks on`, said = f.said.length;
      if (closed) f.player.getPacketSender().sendInterfaceRemoval();
      open(f);
      const other = box(f);
      assert.ok(other[0] >= 0, what);
      h.tick(f);
      assert.deepEqual(cameras(f), ["sendCameraMoveTo", "sendCameraReset"], `${what}: at once`);
      h.ticks(f, 25);
      assert.deepEqual(cameras(f), ["sendCameraMoveTo", "sendCameraReset"], `${what}: once`);
      assert.equal(box(f)[0], other[0], `${what}: the box stays`);
      assert.equal(box(f)[1], other[1], `${what}: and is whose it was`);
      assert.ok(!f.said.slice(said).some(({ text }) => LAST_LINE.test(text) && !last), `${what}: she says no more`);
      assert.equal(h.stage(f), 1, what);
    });
  });
}

test("a chat open before the pan is not taken for hers", async () => {
  for (const name of ["a statement", "a lone message box", "a menu", "an item box"]) await each(async (t) => {
    const { f } = await toLine(t, { stage: 0 }, FIRST_PICKS, 0);
    f.player.getPacketSender().sendInterfaceRemoval();
    OTHER_BOXES[name](f);
    const other = box(f);
    h.PM.createApi("TearsOfGuthixPanTest").emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: JUNA_NPC, stepId: "ZFn96I", playing: { page: PAGE }, startedOn: {}, step: { type: "action", id: "ZFn96I" } });
    assert.deepEqual(cameras(f), ["sendCameraMoveTo"], name);
    h.ticks(f, 25);
    assert.deepEqual(cameras(f), ["sendCameraMoveTo", "sendCameraReset"], name);
    assert.equal(box(f)[0], other[0], `${name}: the box stays`);
  });
});
