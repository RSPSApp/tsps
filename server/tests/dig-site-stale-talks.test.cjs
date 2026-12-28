// Run after `yarn build`: node --test tests/dig-site-stale-talks.test.cjs
// The Dig Site's talks left behind: the player is moved away with a line, box or menu still on screen, or sets off on a
// teleport, and then answers it. Every line of every talk of the quest and its people. Real packets, plugins, cache and map; the rule is ours.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { startTranscript } = require("../plugins/quests/QuestRuntime");
const PAGES = require("../data/definitions/npc-dialogues.json");
h.key = "the_dig_site";
h.tick = h.worldTick;

const EXAMINER = 3636, CURATOR = 5214, GREEN = 3632, GUIDE = 3640, TERRY = 3639, DOUG = 3629, WORKMAN = 3631, RESEARCHER = 3638;
const CENTRE = [3362, 3341, 0], LUMBRIDGE = [3222, 3218, 0];
const ITEMS = [682, 683, 677, 1978, 681, 696, 699, 700, 702, 2357, 691, 692, 693];
// letters, tray, tea, talisman, invitation, tablet, chemicals, gold, certificates
const spot = (tile) => new h.core.Location(...tile);

let api;
before(async () => {
  await h.setup([[3362, 3341], [3222, 3218]], { definitions: true });
  api = h.PM.createApi("DigSiteStaleTalks");
});
after(() => h.teardown());

const LEAVES = {
  "moved by a teleport": (f) => f.player.moveTo(spot(LUMBRIDGE)),
  "set down elsewhere": (f) => f.player.setLocation(spot(LUMBRIDGE)),
  "moved away and back": (f) => { f.player.moveTo(spot(LUMBRIDGE)); f.player.moveTo(spot(CENTRE)); },
  "setting off on a teleport": (f) => h.core.TeleportHandler.teleport(f.player, spot(LUMBRIDGE), h.core.TeleportType.NORMAL, false),
};
const state = (f) => JSON.stringify([h.stage(f), f.player.getInventory().getItems().map((item) => [item.getId(), item.getAmount()]),
  h.core.Skill.values().map((skill) => f.player.getSkillManager().getExperience(skill)), f.player.getAttribute("dig-site:expert-letter") ?? null,
  f.player.getAttribute("dig-site:panning-permission") ?? null, f.player.getAttribute("quest.the_dig_site.letter_stamped") ?? null]);

/** Continue for a line or box; for a menu its `pick`th option, counted round. */
function answer(f, pick) {
  const { MultiChatboxPrompt } = h, menu = MultiChatboxPrompt.getPending(f.player);
  if (menu) return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: (pick % menu.options.length) + 1 };
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 };
}
const send = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };

/** `talk` played to its `step`th line or menu; false when it ends sooner. */
async function playTo(t, talk, step, pick) {
  const f = h.actor(t, { done: [], at: CENTRE, stage: talk.stage, items: ITEMS });
  const npc = h.spawn(f, talk.npc, [CENTRE[0] + 1, CENTRE[1], 0]);
  h.tick(f);
  startTranscript(api, f.player, talk.npc, talk.page, talk.variant, null, npc);
  h.tick(f);
  for (let i = 0; i < step; i++) {
    if (!h.shown(f)) return null;
    await send(f, answer(f, pick));
  }
  return h.shown(f) ? f : null;
}

/** The quest's page by stage and speaker; its people's own pages. The first that fits. */
const SCENES = [
  [/^starting-the-quest$/, 0, EXAMINER], [/curator/, 1, CURATOR], [/^starting|^the-first-exam-taking-the-exam$/, 1, EXAMINER], [/panning-guide/, 2, GUIDE],
  [/researcher/, 5, RESEARCHER], [/^the-first-exam-the-student/, 2, GREEN], [/^the-first-exam/, 2, EXAMINER], [/^the-second-exam-the/, 3, GREEN],
  [/^the-second-exam/, 3, EXAMINER], [/^the-third-exam-the/, 4, GREEN], [/^the-third-exam-talking/, 5, EXAMINER], [/^the-third-exam/, 4, EXAMINER],
  [/workman/, 6, WORKMAN], [/turning-in|identifying/, 8, TERRY], [/terry/, 5, TERRY], [/^making/, 6, DOUG],
];
const talks = [];
const add = (page, stage, npc) => { for (const variant of Object.keys(PAGES[page].variants)) talks.push({ page, variant, stage, npc }); };
for (const variant of Object.keys(PAGES["The Dig Site"].variants)) {
  const [, stage, npc] = SCENES.find(([like]) => like.test(variant));
  talks.push({ page: "The Dig Site", variant, stage, npc });
}
add("Digsite workman", 2, WORKMAN);
add("Student", 9, GREEN);
add("Terry Balando", 9, TERRY);
add("Doug Deeping", 9, DOUG);
add("Researcher", 9, RESEARCHER);
add("Panning guide", 9, GUIDE);
talks.push({ page: "Examiner", variant: "standard-dialogue-after-completing-the-dig-site-quest", stage: 9, npc: EXAMINER });
for (const level of [1, 2, 3]) talks.push({ page: "Curator Haig Halen", variant: `showing-digsite-certificates-level-${level}-certificate`, stage: 5, npc: CURATOR });

const played = new Map();
for (const talk of talks) test(`${talk.page}, ${talk.variant}: a line left behind is the last`, async (t) => {
  let lines = 0;
  for (const pick of [0, 1]) {
    let menus = false;
    for (let step = 0; step < 60; step++) {
      const stays = await playTo(t, talk, step, pick);
      if (!stays) break;
      lines++;
      menus ||= h.shown(stays).who === "menu";
      const line = h.shown(stays);
      await send(stays, answer(stays, pick));
      assert.notDeepEqual(h.shown(stays), line, `the control at ${step}: ${line.text}`);
      for (const [way, leave] of Object.entries(LEAVES)) {
        const f = await playTo(t, talk, step, pick), packet = answer(f, pick), had = state(f), heard = f.said.length;
        assert.equal(h.shown(f).text, line.text);
        await leave(f);
        await send(f, packet);
        await send(f, packet);
        assert.deepEqual([h.shown(f), f.said.length, state(f)], [null, heard, had], `${way} at ${step}: ${line.text}`);
      }
    }
    if (!menus) break;
  }
  played.set(`${talk.page}/${talk.variant}`, lines);
});

test("every talk with a line, box or menu was played", () => {
  assert.equal(played.size, talks.length);
  const silent = (step) => step.type === "message" || step.presentation === "overhead";
  const without = talks.filter(({ page, variant }) => PAGES[page].variants[variant].every(silent)).map(({ page, variant }) => `${page}/${variant}`);
  assert.deepEqual([...played].filter(([, lines]) => lines === 0).map(([name]) => name), without);
});
