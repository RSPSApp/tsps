// Regulus Cento's talk after the first trip, at Varrock and at Fortis. Run after a build:
// node --test tests/regulus-cento-talk.test.cjs. Real clicks on him and on his menus, with every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COTS = "children_of_the_sun";
const VARROCK = { npc: 13370, npcAt: [3281, 3413, 0], at: [3281, 3412, 0], landing: [3280, 3412, 0], asks: "Nilsal, adventurer. Do you wish to travel to Fortis?" };
const FORTIS = { npc: 12885, npcAt: [1701, 3142, 0], at: [1701, 3141, 0], landing: [1700, 3141, 0], asks: "Nilsal, adventurer. Do you wish to return to Varrock?" };
const LAND_TICKS = 4;
const YES = "Yes please.", NO = "No thanks.", DEPARTING = "Then we will depart at once.";
let varbit;

before(async () => {
  await h.setup([VARROCK.at, FORTIS.at], { definitions: true });
  varbit = (name) => h.core.CacheDefinitions.getVarbitId(name);
});
after(() => h.teardown());

const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const flag = (f, name) => f.player.getPacketSender().getVarbit(varbit(name));

function visitor(t, end, { firstTravel = 4, visited = 1, quests = {}, attributes = {} } = {}) {
  const f = h.actor(t, { at: end.at, attributes });
  h.quest(COTS).setStage(f.player, h.quest(COTS).completionValue ?? 24);
  for (const [key, stage] of Object.entries(quests)) h.quest(key).setStage(f.player, stage);
  f.player.getPacketSender().sendVarbit(varbit("vmq2_first_travel"), firstTravel);
  f.player.getPacketSender().sendVarbit(varbit("varlamore_visited"), visited);
  f.regulus = h.spawn(f, end.npc, end.npcAt);
  return f;
}

/** Talks to him and answers his menu; every line is clicked through but the one saying they leave. */
async function answer(f, choice) {
  await h.talk(f, f.regulus);
  const lines = [];
  for (let i = 0; i < 20; i++) {
    const shown = h.shown(f);
    if (!shown) break;
    lines.push(shown.text);
    if (shown.text === DEPARTING) break;
    if (shown.who === "menu") await h.choose(f, choice);
    else await h.continueLine(f);
  }
  return lines;
}

for (const [name, from, to] of [["Varrock to Fortis", VARROCK, FORTIS], ["Fortis back to Varrock", FORTIS, VARROCK]]) {
  test(`${name}: "Yes please." flies from the click past his last line, on the recorded ticks`, async (t) => {
    const f = visitor(t, from);
    assert.deepEqual(await answer(f, YES), [from.asks, `${YES}|${NO}`, YES, DEPARTING]);
    h.ticks(f, 6);
    assert.deepEqual(where(f), from.at, "nobody leaves while the line is up");
    await h.continueLine(f); // the click's tick: 169 in 243/923508
    assert.equal(h.shown(f), null);
    const start = f.tick;
    const landed = [];
    for (let i = 0; i < 8; i++) {
      if (where(f).join() === to.landing.join()) landed.push(f.tick - start);
      h.tick(f);
    }
    assert.equal(landed[0], LAND_TICKS, "lands four ticks after the click");
    assert.deepEqual(where(f), to.landing);
    assert.equal(flag(f, "minimap_state"), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(flag(f, "quetzal_last_destination"), 0, "Renu's last destination is not his to set");
  });

  test(`${name}: "No thanks." is answered "Very well." and nobody leaves`, async (t) => {
    const f = visitor(t, from);
    assert.deepEqual(await answer(f, NO), [from.asks, `${YES}|${NO}`, NO, "Very well."]);
    h.ticks(f, 8);
    assert.deepEqual(where(f), from.at);
  });
}

test("the quests' own menus with the same question fly to Varrock too", async (t) => {
  for (const [key, stage] of [["twilights_promise", 34], ["twilights_promise", 36], ["ethically_acquired_antiquities", 8]]) {
    const f = visitor(t, FORTIS, { quests: { [key]: stage } });
    const lines = await answer(f, YES);
    assert.equal(lines[1].split("|").length > 2, true, `${key} ${stage}: ${lines[1]}`);
    assert.equal(lines.at(-1), DEPARTING);
    await h.continueLine(f);
    h.ticks(f, 8);
    assert.deepEqual(where(f), VARROCK.landing, `${key} ${stage}`);
  }
});

test("the first trip still goes by its own talk, once", async (t) => {
  const f = visitor(t, VARROCK, { firstTravel: 2, visited: 0 });
  await answer(f, "Let's do it!");
  h.ticks(f, 8);
  assert.deepEqual(where(f), FORTIS.landing);
  assert.equal(flag(f, "varlamore_visited"), 1);
});

test("his menu in Fortis: the quests' questions while they are asked, and none about the Teomat once that quest is over", async (t) => {
  const TEOMAT = "I was told to ask you about getting to the Teomat.", SUSPICIOUS = "Have you seen anybody suspicious around?";
  const RENU = "I'd like to change Renu's appearance.";
  for (const [quests, expected] of [
    [{}, [YES, NO]], // 234/3275 tick 7598
    [{ twilights_promise: 34 }, [YES, TEOMAT, NO]], // 243/923329 tick 2251
    [{ twilights_promise: 38 }, [YES, TEOMAT, RENU, NO]],
    [{ twilights_promise: 50 }, [YES, RENU, NO]],
    [{ twilights_promise: 50, ethically_acquired_antiquities: 8 }, [YES, SUSPICIOUS, RENU, NO]], // 243/923508 tick 409
  ]) {
    const f = visitor(t, FORTIS, { quests });
    if (expected.includes(RENU)) f.player.getPacketSender().sendVarbit(varbit("quetzal_base_appearance"), 1); // Renu is theirs
    await h.talk(f, f.regulus);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, expected.join("|"));
  }
});

test("a visitor who left his welcome half heard gets it again", async (t) => {
  const f = visitor(t, FORTIS, { firstTravel: 3 });
  const lines = await answer(f, YES);
  assert.equal(lines[0], "Well, here we are! Welcome to Fortis!");
  h.ticks(f, 2);
  assert.equal(flag(f, "vmq2_first_travel"), 4);
  await h.talk(f, f.regulus);
  assert.equal(h.shown(f)?.text, FORTIS.asks);
});

test("what stops his Travel option stops the talk's trip in the same way", async (t) => {
  const refused = {
    "Children of the Sun not done": (f) => h.quest(COTS).setStage(f.player, 0),
    "a league with Misthalin locked": (f) => {
      const league = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
      f.player.setProfile("league");
      f.player.setAttribute("league:type", 6);
      f.player.setAttribute(league.AREAS_ATTRIBUTE, [league.areaByName("Varlamore").id]);
    },
  };
  for (const [name, block] of Object.entries(refused)) {
    const outcome = {};
    for (const route of ["Travel", "talk"]) {
      const f = visitor(t, FORTIS);
      if (route === "talk") await answer(f, YES);
      block(f);
      f.messages.length = 0;
      if (route === "talk") await h.continueLine(f);
      else await h.talk(f, f.regulus, f.regulus.getCurrentDefinition(f.player).getActions().indexOf("Travel") + 1);
      h.ticks(f, 8);
      outcome[route] = { at: where(f), messages: f.messages.map(({ text }) => text).filter((text) => !text.includes("music track")) };
      assert.notDeepEqual(where(f), VARROCK.landing, `${name}, ${route}`);
    }
    assert.equal(outcome.talk.messages.length > 0, true, name);
    assert.deepEqual(outcome.talk, outcome.Travel, name);
  }
});

test("a stunned or held player stays, as with his Travel option, and flies once free; a frozen one flies", async (t) => {
  const { TimerKey } = h.core;
  const holds = {
    stunned: { on: (f) => f.player.getTimers().registers(TimerKey.STUN, 50), off: (f) => f.player.getTimers().cancel(TimerKey.STUN), says: ["You're stunned!"] },
    "held by a scene": { on: (f) => f.player.getMovementQueue().setBlockMovement(true), off: (f) => f.player.getMovementQueue().setBlockMovement(false), says: [] },
    frozen: { on: (f) => f.player.getTimers().registers(TimerKey.FREEZE, 50), flies: true, says: [] },
  };
  for (const [end, to] of [[VARROCK, FORTIS], [FORTIS, VARROCK]]) {
    for (const [name, hold] of Object.entries(holds)) {
      for (const route of ["Travel", "talk"]) {
        const f = visitor(t, end);
        const travel = () => h.talk(f, f.regulus, f.regulus.getCurrentDefinition(f.player).getActions().indexOf("Travel") + 1);
        if (route === "talk") await answer(f, YES);
        hold.on(f);
        f.messages.length = 0;
        await (route === "talk" ? h.continueLine(f) : travel());
        h.ticks(f, 8);
        const said = f.messages.map(({ text }) => text).filter((text) => !text.includes("music track"));
        assert.deepEqual(where(f), hold.flies ? to.landing : end.at, `${name}, ${route}`);
        assert.deepEqual(said, hold.says, `${name}, ${route}`);
        if (hold.flies || route === "Travel") continue;
        hold.off(f);
        await travel();
        h.ticks(f, 8);
        assert.deepEqual(where(f), to.landing, `${name}, freed`);
      }
    }
  }
});

test("a player moved away while his last line is up stays there", async (t) => {
  for (const [end, away] of [[VARROCK, [3281, 3406, 0]], [VARROCK, FORTIS.at], [VARROCK, [3281, 3412, 1]], [FORTIS, [1701, 3136, 0]]]) {
    const f = visitor(t, end);
    await answer(f, YES);
    f.player.moveTo(new h.core.Location(...away));
    h.ticks(f, 2);
    await h.continueLine(f);
    for (let i = 0; i < 8; i++) { h.tick(f); assert.deepEqual(where(f), away); }
    assert.equal(flag(f, "minimap_state"), 0);
  }
});

test("his stepping aside while his last line is up doesn't stop the trip, a corner tile included", async (t) => {
  for (const [end, to] of [[VARROCK, FORTIS], [FORTIS, VARROCK]]) {
    const [x, y, z] = end.npcAt;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const f = visitor(t, end);
      await answer(f, YES);
      f.regulus.moveTo(new h.core.Location(x + dx, y + dy, z));
      h.tick(f);
      await h.continueLine(f);
      h.ticks(f, 12);
      assert.deepEqual(where(f), to.landing, `${end.npc} aside by ${dx},${dy}`);
      assert.equal(f.messages.some(({ text }) => text === "I can't reach that!"), false);
    }
  }
});

test("dying while his last line is up ends the trip", async (t) => {
  const f = visitor(t, VARROCK);
  await answer(f, YES);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  await h.continueLine(f);
  for (let i = 0; i < 12; i++) { h.tick(f); assert.notDeepEqual(where(f), FORTIS.landing); }
});
