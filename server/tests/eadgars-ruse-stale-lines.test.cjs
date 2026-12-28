// Run after `yarn build`: node --test tests/eadgars-ruse-stale-lines.test.cjs
//
// Every talk of Eadgar's Ruse, and Eadgar's own, left at every line, box and menu: moved far away or one tile, teleporting
// by spell or tablet, dying or logging out, and then the line continued or the option picked. Nothing may follow, move on
// or change hands. A walk, Escape, the run orb, an emote, a prayer and a worn item close the chat, and a continue after
// them does nothing either; a side tab leaves the talk as it is. Real packets, every plugin, the real transcripts.
// Ours: no public recording continues such a line.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, id, open, goOn, pack, dropped } = require("./helpers/eadgars-ruse.cjs");
const { LUMBRIDGE, INTERRUPTIONS, at, near, each, logout, send, clicks, widget } = require("./helpers/enlightened-journey-interrupts.cjs");

before(setup);
after(h.teardown);

const SUPPLIES = "quest.eadgars_ruse.supplies", PETE = "quest.eadgars_ruse.pete";
const ALL = ["LOGS", ...Array(5).fill("RAW_CHICKEN"), ...Array(10).fill("GRAIN"), "DIRTY_ROBE"];
const WHY = "Why do you live so close to the trolls?", OFFER = "What do you have to offer?", NO = "No thanks, Eadgar.";
const STEW = "I'd like some mountain goat stew, please.";
/** Talk -> how it starts, and the menus' picks. */
const TALKS = {
  "the start": [{ stage: 0, npc: "SANFEW" }, ["Have you any more work for me, to help reclaim the circle?", "Yes."]],
  "the start, refused": [{ stage: 0, npc: "SANFEW" }, ["Have you any more work for me, to help reclaim the circle?", "No."]],
  "the start, no work asked": [{ stage: 0, npc: "SANFEW" }, ["Actually, I don't need to speak to you."]],
  "the start with a boosted level": [{ stage: 0, npc: "SANFEW", herblore: 30, boosted: 31 }, ["Have you any more work for me, to help reclaim the circle?", "Yes."]],
  "the start below level 31": [{ stage: 0, npc: "SANFEW", herblore: 30 }, ["Have you any more work for me, to help reclaim the circle?"]],
  "Sanfew asked again": [{ stage: 10, npc: "SANFEW" }, ["What was I meant to be doing again?"]],
  "Eadgar before the quest": [{ stage: 0, npc: "EADGAR", items: ["LOGS"] }, [OFFER, STEW]],
  "Eadgar asked for goutweed": [{ stage: 10, npc: "EADGAR" }, ["I need to find some goutweed."]],
  "Eadgar before the cook": [{ stage: 15, npc: "EADGAR" }, [WHY]],
  "the cook": [{ stage: 15, npc: "BURNTMEAT" }, []],
  "the cook again": [{ stage: 30, npc: "BURNTMEAT" }, []],
  "the plan": [{ stage: 25, npc: "EADGAR" }, [NO]],
  "no parrot yet": [{ stage: 30, npc: "EADGAR" }, ["Where's the zoo?", NO]],
  "Parroty Pete, when": [{ stage: 30, npc: "PARROTY_PETE" }, ["When did you add it?"]],
  "Parroty Pete, what": [{ stage: 30, npc: "PARROTY_PETE" }, ["What do you feed them?"]],
  "the hatch": [{ stage: 30, on: "hatch", items: ["ALCO_CHUNKS"] }, []],
  "the parrot shown": [{ stage: 30, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [NO]],
  "the parrot, what now": [{ stage: 50, npc: "EADGAR", items: ["DRUNK_PARROT"] }, ["How are we going to make it look like a human?", "More", NO]],
  "the parrot lost": [{ stage: 50, npc: "EADGAR" }, ["More", NO]],
  "the rack too soon": [{ stage: 60, on: "rack" }, []],
  "the rack with nothing": [{ stage: 30, on: "rack" }, []],
  "Sanfew about the robes": [{ stage: 60, npc: "SANFEW" }, []],
  "Tegid, for Sanfew": [{ stage: 60, npc: "TEGID" }, ["Sanfew won't be happy..."]],
  "Tegid, for his trees": [{ stage: 60, npc: "TEGID" }, ["You'll give me those robes right now..."]],
  "everything handed in": [{ stage: 60, npc: "EADGAR", items: ALL }, [NO]],
  "a few supplies": [{ stage: 70, npc: "EADGAR", items: ["LOGS", "GRAIN"] }, [NO]],
  "the potion's recipe": [{ stage: 80, npc: "EADGAR" }, [NO]],
  "the potion": [{ stage: 80, npc: "EADGAR", items: ["TROLL_POTION"] }, []],
  "the parrot not fetched": [{ stage: 85, npc: "EADGAR" }, [NO]],
  "the parrot fetched": [{ stage: 85, on: "rack" }, []],
  "the fake man": [{ stage: 86, npc: "EADGAR", items: ["DRUNK_PARROT"] }, [NO]],
  "the fake man without the parrot": [{ stage: 86, npc: "EADGAR" }, [NO]],
  "the fake man lost": [{ stage: 87, npc: "EADGAR" }, [NO]],
  "the fake man given": [{ stage: 87, npc: "BURNTMEAT", items: ["FAKE_MAN"] }, ["So, where can I get some goutweed?"]],
  "the cook's stew": [{ stage: 90, npc: "BURNTMEAT" }, ["I'll be going now."]],
  "the plan worked": [{ stage: 100, npc: "EADGAR" }, [NO]],
  "the goutweed": [{ stage: 100, npc: "SANFEW", items: ["GOUTWEED"] }, []],
  "after the quest, more goutweed": [{ stage: 110, npc: "SANFEW", items: ["GOUTWEED"] }, ["I have some more goutweed for you."]],
  "after the quest, his stew": [{ stage: 110, npc: "EADGAR", items: ["LOGS"] }, [OFFER, STEW]],
};

const packet = (name) => (f) => send(f, clicks(f)[name]);
const nudge = (f) => { const [x, y] = at(f); f.player.moveTo(new h.core.Location(x + 1, y, f.player.getLocation().getZ())); };
/** Exit -> what does it, and where the player is after it. */
const EXITS = {
  ...Object.fromEntries(Object.entries(INTERRUPTIONS).map(([name, run]) => [name, { run, away: true }])),
  "a move of one tile": { run: nudge },
  "a walk": { run: packet("a walk") },
  Escape: { run: packet("Escape") },
  "the run orb": { run: packet("the run orb") },
  "an emote": { run: packet("an emote") },
  "a prayer": { run: packet("a prayer") },
  "a worn item": { run: packet("a worn item"), worn: true },
};
/** A move away at every line, and three of the others in turn; EADGAR_EVERY_EXIT=1 tries them all at each. */
function exitsAt(depth) {
  const all = Object.entries(EXITS);
  if (process.env.EADGAR_EVERY_EXIT) return all;
  const others = all.filter(([name]) => name !== "move");
  return [["move", EXITS.move], ...[0, 1, 2].map((i) => others[(depth * 3 + i) % others.length])];
}
const LOGOUTS = { "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport };

async function begin(t, { boosted, ...start }) {
  if (!boosted) return open(t, { attributes: { [SUPPLIES]: start.stage >= 80 ? 343 : 0 }, ...start });
  const spot = require("./helpers/eadgars-ruse.cjs");
  const f = spot.player(t, { ...start, at: spot.PLACES.SANFEW[0] });
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HERBLORE, boosted, false);
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.SANFEW, spot.PLACES.SANFEW[1]));
  return f;
}

/** To a line, a box or a menu that many steps into the talk; null when the talk is shorter. */
async function reach(f, picks, depth) {
  const left = [...picks];
  for (let i = 0; ; i++) {
    const line = h.shown(f);
    if (!line || (line.who === "menu" && !left.length)) return null;
    const pick = line.who === "menu" ? line.text.split("|").indexOf(left[0]) + 1 : 1;
    assert.ok(pick > 0, `"${left[0]}" in ${line.text}`);
    if (i === depth) return { line, pick };
    if (line.who === "menu") left.shift();
    await goOn(f, pick);
  }
}

const saved = (f) => ({
  stage: h.stage(f), supplies: f.player.getAttribute(SUPPLIES) ?? 0, pete: f.player.getAttribute(PETE) ?? 0,
  points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE) ?? 0,
  herblore: f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE),
});
const parrots = (f) => ["DRUNK_PARROT", "FAKE_MAN", "DIRTY_ROBE", "BURNT_MEAT"].map((name) => dropped(f, name).length);

/** What the client answers to the chat it still shows. */
const answer = (group, pick) => (group === 219
  ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick }
  : { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 });

for (const [talk, [start, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, it gives, moves on and opens nothing`, async () => {
    let depth = 0;
    for (let more = true; more; depth++) {
      for (const [name, { run, away, worn }] of exitsAt(depth)) await each(async (t) => {
        const f = await begin(t, start);
        const there = await reach(f, picks, depth);
        if (!there) { more = false; return; }
        const what = `${name} at "${there.line.text}"`, group = f.player.getPacketSender().getChatboxGroupId();
        if (worn) f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(id("LEATHER_COWL"), 1));
        const was = saved(f), ground = parrots(f), full = pack(f), said = f.said.length;
        await run(f);
        const carried = worn ? pack(f) : full; // the cowl taken off
        await send(f, answer(group, there.pick));
        for (let i = 0; i < (away ? 14 : 4); i++) h.tick(f);
        assert.deepEqual(saved(f), was, what);
        if (name !== "death") assert.deepEqual([pack(f), parrots(f)], [carried, ground], what);
        assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== there.line.text), [], what);
        if (away) assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
      });
    }
    assert.ok(depth > 1, `${depth} lines`);
  });

  test(`${talk}: a logout at any line leaves everything as it was, and a side tab does not end it`, async () => {
    for (let depth = 0, more = true; more; depth++) {
      const logouts = Object.entries(LOGOUTS);
      for (const [name, before] of process.env.EADGAR_EVERY_EXIT ? logouts : [logouts[depth % logouts.length]]) await each(async (t) => {
        const f = await begin(t, start);
        const there = await reach(f, picks, depth);
        if (!there) { more = false; return; }
        const what = `${name} at "${there.line.text}"`, was = saved(f), full = pack(f), said = f.said.length;
        before(f);
        logout(f);
        h.ticks(f, 14);
        assert.deepEqual(saved(f), was, what);
        if (before !== INTERRUPTIONS.death) assert.deepEqual(pack(f), full, what);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== there.line.text), [], what);
      });
      await each(async (t) => {
        const f = await begin(t, start);
        const there = await reach(f, picks, depth);
        if (!there) return;
        await send(f, widget(161, 62));
        h.tick(f);
        assert.deepEqual(h.shown(f)?.text, there.line.text, "a side tab");
      });
    }
  });
}
