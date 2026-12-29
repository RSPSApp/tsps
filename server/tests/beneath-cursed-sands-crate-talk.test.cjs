// Run after `yarn build`: node --test tests/beneath-cursed-sands-crate-talk.test.cjs
// Beneath Cursed Sands: at stage 88 the High Priest's crate talk starts even when the crate is not carried; his
// transcript's own "If the player does not have the crate:" branch answers ("Oh... I was meant to bring you
// something, but it seems I've forgotten it. I'll be right back.") and neither stage nor inventory moves.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PRIEST_TILE = [3281, 2772, 0];
let core, C;

before(async () => {
  h.key = "beneath_cursed_sands";
  await h.setup([[3281, 2772]]);
  core = h.core;
  C = require("../plugins/quests/beneathcursedsands/Common.BeneathCursedSands");
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
after(() => h.teardown());

function actor(t, { stage, items = [], spawn }) {
  const f = h.actor(t, {
    stage, items, at: [PRIEST_TILE[0], PRIEST_TILE[1] + 1, PRIEST_TILE[2]],
    done: ["contact", "ictlharins_little_helper"],
  });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.AGILITY, core.Skill.CRAFTING, core.Skill.FIREMAKING]) {
    skills.setMaxLevels(skill, 75);
    skills.setCurrentLevel(skill, 75, false);
  }
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  if (spawn) f.npc = h.spawn(f, spawn, PRIEST_TILE);
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);

/** Continues lines until one starting with `text` is shown, answering menus from `picks`. */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who !== "menu" && line.text.replace(/<\/?col[^>]*>/g, "").replace(/ {2,}/g, " ").startsWith(text)) return line;
    if (line.who === "menu" && line.text.split("|").some((option) => option.startsWith(text))) return line;
    if (line.who === "menu") {
      assert.ok(queue.length, `menu "${line.text}" before "${text}"`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-4))}`);
}
/** Continues everything to the end (a scene's waits included). */
async function finish(f, picks = [], idleTicks = 8) {
  const queue = [...picks];
  for (let i = 0, idle = 0; i < 1500 && idle < idleTicks; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") { if (!queue.length) return; await h.choose(f, queue.shift()); } else await h.continueLine(f);
  }
}

test("the High Priest's crate talk starts at 88 without the crate: the player says they forgot it", async (t) => {
  const f = actor(t, { stage: C.STAGE.CRATE, spawn: C.NPC.TOWN_PRIEST });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f)?.text, "Hello again.", "the hand-in talk starts: " + JSON.stringify(f.messages.slice(-3)));
  await until(f, "Oh... I was meant to bring you something, but it seems I've forgotten it. I'll be right back.");
  await finish(f);
  assert.equal(h.stage(f), C.STAGE.CRATE, "still 88: no crate was handed in");
  assert.equal(count(f, C.ITEM.CRATE), 0);
});
