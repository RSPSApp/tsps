// Run after `yarn build`: node --test tests/enlightened-journey-stale-lines.test.cjs
//
// Every talk of the quest and of Auguste's page after it, left at every line and menu: moved far away, teleporting or dying,
// and then the line continued or the option picked. Nothing may follow. A walk, Escape, the run orb and an emote close the
// chat, and a continue after them does nothing either. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, LUMBRIDGE, INTERRUPTIONS, at, near, each, logout, send, clicks } = require("./helpers/enlightened-journey-interrupts.cjs");

const PAGE = "Enlightened Journey", AUGUSTE = 4715, BESIDE = [2809, 3355, 0], AUGUSTE_AT = [2810, 3356, 0];
const IN_TAVERLEY = [2939, 3420, 0], AUGUSTE_THERE = [2940, 3420, 0], SEA = [1800, 4893, 0];
const FLAGS = "quest.enlightened_journey.flags", RETURN_CHECK = "quest.enlightened_journey.return_check";
const PREFERENCE = "balloon-transport:log-preference", STORED = "balloon-transport:stored-logs";
let I;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], [2938, 3421], LUMBRIDGE, [1800, 4893], [3058, 3374]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const FLIGHT = () => [I.TINDERBOX, ...Array(10).fill(I.LOGS)];
const HAND_INS = () => [I.YELLOW_DYE, I.RED_DYE, ...Array(8).fill(I.SANDBAG), ...Array(10).fill(I.SILK), I.BOWL];
const FAILING = "getting-ready-for-first-flight-failing-on-the";
/** Talk -> how it starts, and the menus' picks. */
const TALKS = {
  "the start": [{ stage: 0 }, ["Yes."]],
  "his explanation": [{ stage: 6 }, ["Umm, yes. What's your point?"]],
  "the materials gathered": [{ stage: 10, items: () => [I.PAPYRUS, I.PAPYRUS, I.PAPYRUS, I.BALL_OF_WOOL, I.POTATOES_10_, I.CANDLE] }, ["Yes."]],
  "materials lost": [{ stage: 20 }, ["I lost some items, what do I need again?"]],
  "how to make a balloon": [{ stage: 20 }, ["How do you make the origami balloon?"]],
  "the first experiment": [{ stage: 20, items: () => [I.ORIGAMI_BALLOON] }, []],
  "the second experiment": [{ stage: 40, items: () => [I.PAPYRUS, I.PAPYRUS, I.POTATOES_10_] }, ["Yes, I have them here."]],
  "after the experiments": [{ stage: 60 }, []],
  "the hand-ins": [{ stage: 70, flags: 32, items: HAND_INS }, ["Yes, I want to give you some items.", "Dye.", "Sandbags.", "Silk.", "Bowl.", "Fine thanks."]],
  "another sapling": [{ stage: 70, flags: 32, coins: 30_000 }, ["I have lost my willow sapling. Can I buy a replacement?", "Yes."]],
  "the basket": [{ stage: 80, flags: 63, items: () => Array(12).fill(I.WILLOW_BRANCH), variant: "making-the-basket-frame" }, []],
  "the flight explained": [{ stage: 90, flags: 63, items: FLIGHT }, ["Wait, tell me what we're doing.", "Fine, I will.", "No, I'm not ready."]],
  "the first flight": [{ stage: 90, flags: 63, items: FLIGHT }, ["Okay.", "Take logs from my inventory first."]],
  "the first flight, asked for its logs": [{ stage: 90, flags: 63, items: FLIGHT, saved: () => ({ [PREFERENCE]: "ask", [STORED]: { logs: 10 } }) }, ["Okay.", "Use logs from inventory"]],
  "the crash at sea": [{ stage: 90, flags: 63, at: SEA, variant: `${FAILING}-second-stage` }, []],
  "the crash in the woods": [{ stage: 90, flags: 63, at: SEA, variant: `${FAILING}-final-stage` }, []],
  "the way out of the woods": [{ stage: 90, flags: 63, at: SEA, variant: `${FAILING}-final-stage-leaving-the-crash-site` }, []],
  "the landing": [{ stage: 100, flags: 63, at: IN_TAVERLEY, auguste: AUGUSTE_THERE }, []],
  "in Taverley again": [{ stage: 200, flags: 63, at: IN_TAVERLEY, auguste: AUGUSTE_THERE }, ["Yes."]],
  "after the quest, his enterprise": [{ stage: 200, flags: 63 }, ["Yes."]],
  "after the quest, the lost cap and jacket": [{ stage: 200, flags: 63, returned: true }, ["Could you replace some items for me?"]],
  "after the quest, the cap and goggles": [{ stage: 200, flags: 63, returned: true, items: () => [I.BOMBER_CAP, I.GNOME_GOGGLES] }, ["More...", "Could you combine my cap and goggles?"]],
  "after the quest, his motives": [{ stage: 200, flags: 63, returned: true }, ["What motivates you?"]],
};

const packet = (name) => (f) => send(f, clicks(f)[name]);
/** Exit -> whether the player ends in Lumbridge. The clicks close the chat instead, and are held in a scene. */
const EXITS = {
  ...Object.fromEntries(Object.entries(INTERRUPTIONS).map(([name, run]) => [name, { run, away: true }])),
  "a walk": { run: packet("a walk") },
  Escape: { run: packet("Escape") },
  "the run orb": { run: packet("the run orb") },
  "an emote": { run: packet("an emote") },
  "a prayer": { run: packet("a prayer") },
  "a worn item": { run: packet("a worn item") },
};
/** A logout, also of a player who is dying or teleporting. */
const LOGOUTS = { "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport };

async function open(t, { stage, flags = 0, items = () => [], coins = 0, at: tile = BESIDE, auguste = AUGUSTE_AT, variant, returned = false, saved = () => ({}) }) {
  const f = h.actor(t, { stage, at: tile, done: [], items: items(), attributes: { [FLAGS]: flags, [RETURN_CHECK]: returned, "account:onboarded": true, ...saved() } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 20);
  if (coins) f.player.getInventory().add(new h.core.Item(I.COINS, coins), false);
  for (const skill of [h.core.Skill.CRAFTING, h.core.Skill.FARMING, h.core.Skill.FIREMAKING]) f.player.getSkillManager().setCurrentLevel(skill, 60, false);
  h.ticks(f, 2);
  if (variant) h.QuestRuntime.startTranscript(h.PM.createApi("EnlightenedJourneyStaleTest"), f.player, AUGUSTE, PAGE, variant);
  else await h.talk(f, h.spawn(f, AUGUSTE, auguste));
  return f;
}

/** Continues the line on screen, or picks the menu's next option; false when nothing is up within a scene's longest wait. */
async function goOn(f, picks) {
  for (let i = 0; i < 30 && !h.shown(f); i++) h.tick(f);
  const line = h.shown(f);
  if (!line) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else if (picks.length) await h.choose(f, picks.shift());
  else return false;
  return true;
}

const saved = (f) => ({
  stage: h.stage(f), flags: f.player.getAttribute(FLAGS), returned: f.player.getAttribute(RETURN_CHECK), preference: f.player.getAttribute(PREFERENCE),
  stored: f.player.getAttribute(STORED)?.logs, points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE),
});
const carried = (f) => f.player.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()].join("x"));

for (const [talk, [setup, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, it gives, moves on and opens nothing`, async () => {
    let depth = 0;
    for (let more = true; more; depth++) {
      for (const [name, { run, away }] of Object.entries(EXITS)) await each(async (t) => {
        const f = await open(t, setup), left = [...picks];
        for (let i = 0; i < depth; i++) if (!await goOn(f, left)) { more = false; return; }
        for (let i = 0; i < 30 && !h.shown(f); i++) h.tick(f);
        const line = h.shown(f), held = f.player.getMovementQueue().isMovementBlocked();
        if (!line || (line.who === "menu" && !left.length)) { more = false; return; }
        if (held && !away) return; // a scene holds these clicks: enlightened-journey-scene-interrupts
        const what = `${name} at "${line.text}"`, group = f.player.getPacketSender().getChatboxGroupId();
        const was = saved(f), said = f.said.length, opened = [];
        if (name === "a worn item") f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(I.LEATHER_COWL, 1));
        const full = carried(f);
        await run(f);
        const pack = name === "a worn item" ? carried(f) : full; // the cowl taken off
        const sender = f.player.getPacketSender(), openMain = sender.sendInterface.bind(sender);
        sender.sendInterface = (id) => { opened.push(id); return openMain(id); };
        // The client's answer to the box it had on screen.
        await send(f, line.who === "menu"
          ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(left[0]) + 1 }
          : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : group === 11 ? 4 : 5), childIndex: -1 });
        if (name !== "death") assert.deepEqual(carried(f), pack, what);
        for (let i = 0; i < (away ? 14 : 4); i++) h.tick(f);
        assert.deepEqual(saved(f), was, what);
        if (name !== "death") assert.deepEqual(carried(f), pack, what);
        assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
        assert.deepEqual(opened, [], `${what}: an interface`);
        if (away) assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
      });
    }
    assert.ok(depth > 1, `${depth} lines`);
  });

  test(`${talk}: a logout at any line leaves everything as it was`, async () => {
    for (let depth = 0, more = true; more; depth++) {
      for (const [name, before] of Object.entries(LOGOUTS)) await each(async (t) => {
        const f = await open(t, setup), left = [...picks];
        for (let i = 0; i < depth; i++) if (!await goOn(f, left)) { more = false; return; }
        for (let i = 0; i < 30 && !h.shown(f); i++) h.tick(f);
        const line = h.shown(f);
        if (!line || (line.who === "menu" && !left.length)) { more = false; return; }
        const what = `${name} at "${line.text}"`, was = saved(f), pack = carried(f), said = f.said.length;
        before(f);
        logout(f);
        assert.equal(f.player.getPrivateArea(), null, `${what}: saved in the copy`);
        h.ticks(f, 14);
        assert.deepEqual(saved(f), was, what);
        if (before !== INTERRUPTIONS.death) assert.deepEqual(carried(f), pack, what);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
      });
    }
  });
}

test("a balloon lit just before a teleport, a death or a move does not burn where they went", async () => {
  for (const [name, interrupt] of Object.entries({ ...INTERRUPTIONS, nothing: () => {} })) for (let ticks = 0; ticks < 2; ticks++) await each(async (t) => {
    const f = h.actor(t, { stage: 200, at: BESIDE, done: [], items: [I.TINDERBOX, I.ORIGAMI_BALLOON], attributes: { "account:onboarded": true } });
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 60, false);
    const slot = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
    h.ticks(f, 2);
    const sender = f.player.getPacketSender(), project = sender.sendProjectile.bind(sender);
    let burned = 0;
    sender.sendProjectile = (...args) => { burned++; return project(...args); };
    await send(f, { type: "inventory_use_on", widgetId: 149 << 16, slot: slot(I.TINDERBOX), itemId: I.TINDERBOX, target: { kind: "inventory", slot: slot(I.ORIGAMI_BALLOON), itemId: I.ORIGAMI_BALLOON } });
    h.tick(f);
    assert.equal(f.player.getInventory().getAmount(I.ORIGAMI_BALLOON), 0, "lit");
    h.ticks(f, ticks);
    interrupt(f);
    h.ticks(f, 8);
    assert.equal(burned, name === "nothing" ? 1 : 0, `${name}, ${ticks} ticks on`);
  });
});
