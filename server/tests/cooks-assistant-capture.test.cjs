// From server/: node --test tests/cooks-assistant-capture.test.cjs (after yarn build).
// Cook's Assistant against live OSRS. RSProx recording 1718 (revision 227, a Leagues V world), ticks
// 7068-7098: the quest started and finished in one conversation with all three ingredients carried, and the
// completion scroll closed.
// fixtures/captures/cooks-assistant-1718.json holds the recorded clicks and what the server sent; this
// plays the same clicks through the native packet path on the same ticks and diffs the two.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { recorder, normalise, diff, describe } = require("./capture-diff.cjs");
const capture = require("./fixtures/captures/cooks-assistant-1718.json");

const MILK = 1927, FLOUR = 1933, EGG = 1944, COOK = 4626;
const QUEST_VARP = 29, QP_VARP = 101;
const LEAGUES_XP = 5; // Leagues V multiplied XP by 5 before relics; the scroll still says 300.
const CHATBOX_TRANSPARENCY = 4608; // the recorder's chatbox was transparent: the quest links are 0ab0ff
// A click that reached the proxy this close to a tick's flush was too late for that tick's input. The cut-off moves
// with how long the server's tick took. This stretch puts it between 194 ms (the scroll's close at t25, answered at
// t26) and 288 ms (read that tick); the menu answer at t4 (8 ms) was read the tick after too. Elsewhere in 1718, CLOSE_MODAL
// clicks up to 228 ms before the flush were answered the tick after and from 233 ms the same tick; in rsprox 75, up to
// 151 ms and from 143 ms.
const LATE_MS = 230;
const SkillManager = require("../dist/game/content/skill/SkillManager").SkillManager;
const { Skill } = require("../dist/game/model/Skill");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
// Varp 904 packs qp_max (1782), tog_countdown (5099), quests_completed_count (6347) and poll_vote_status (18126):
// live sends the varp, this server the varbits. Counts and points are compared as changes (accounts differ).
const QP_TOTAL_VARP = 904, PACKED = [1782, 5099, 6347, 18126];
const asLive = () => ({
  deltaVarps: [QP_VARP],
  deltaVarbits: PACKED,
  // Script 600 lays out a chat line; 58 (the menu) is read into the options box. Live's others are left out: 4721 is
  // the special attack bar and 5474 carries map tiles (Leagues UI); 2379 (sent with every chat box), 2524, 4517, 4518
  // and 5224 are not identified yet.
  scripts: [600],
  wrap: (text) => ChatTextLayout.wrap(text),
  varbitsOf: {
    [QP_TOTAL_VARP]: PACKED.map((id) => {
      const bit = CacheDefinitions.getVarbit(id);
      assert.equal(bit.baseVar, QP_TOTAL_VARP, `varbit ${id}`);
      return { id, lo: bit.startBit, hi: bit.endBit };
    }),
  },
});

before(async () => {
  h.key = "cooks_assistant";
  await h.setup([[3209, 3215]]);
});
after(() => h.teardown());

/** The native client packet for a recorded click, decoded as the server decodes a real one. */
function packet(action) {
  if (action.type === "close_modal") return decodeClientPackets(Buffer.from([55]))[0];
  const sub = action.sub < 0 ? 0xffff : action.sub;
  const frame = Buffer.alloc(7);
  frame[0] = 62; // RESUME_PAUSEBUTTON
  frame[1] = sub >>> 8;
  frame[2] = (sub + 128) & 255;
  frame.writeInt32BE((action.widget[0] << 16) | action.widget[1], 3);
  return decodeClientPackets(frame)[0];
}

/** Plays the recording's clicks and returns both sides as events. */
async function replay(t) {
  const f = h.actor(t, { done: [], at: [3209, 3214, 0], items: [MILK, FLOUR, EGG] });
  const cook = h.spawn(f, COOK, [3209, 3215, 0]);
  f.player.getPacketSender().sendVarbit(CHATBOX_TRANSPARENCY, 1);
  const cooking = capture.source.levelsBefore[Skill.COOKING.getIndex()];
  const skills = f.player.getSkillManager();
  skills.setExperience(Skill.COOKING, SkillManager.getExperienceForLevel(cooking));
  skills.setMaxLevel(Skill.COOKING, cooking);
  skills.setCurrentLevel(Skill.COOKING, cooking, true);
  const rec = recorder(f.player, { now: () => f.tick, varps: [QUEST_VARP, QP_VARP], varbits: PACKED });
  const step = () => { h.tick(f); rec.settle(); };

  for (let i = 0; i < 10 && f.player.busy(); i++) step(); // a fresh login is busy for a tick
  await f.connection.dispatch([{ type: "npc_option", index: cook.getIndex(), clickType: 1 }]);
  const opened = () => rec.ops.find((op) => op.op === "opensub" && [231, 217, 219, 11, 193, 229].includes(op.group));
  for (let i = 0; i < 20 && !opened(); i++) step();
  assert.ok(opened(), "the Cook never opened a chat box");
  const anchor = opened().t;

  const clicks = capture.actions.filter((a) => a.t > 0).map((a) => ({ ...a, t: a.t + (a.msBeforeFlush < LATE_MS ? 1 : 0) }));
  const last = Math.max(...capture.ops.map((op) => op.t)) + 2;
  for (let tick = 1; tick <= last; tick++) {
    const batch = clicks.filter((a) => a.t === tick).map(packet);
    if (batch.length) await f.connection.dispatch(batch);
    step();
  }
  const ours = rec.ops.map((op) => ({ ...op, t: op.t - anchor })).filter((op) => op.t >= 0);
  const live = normalise(capture.ops, { ...asLive(), varpsBefore: capture.source.varpsBefore, xpScale: LEAGUES_XP });
  const mine = normalise(ours, { ...asLive(), varpsBefore: rec.before.varps, varbitsBefore: rec.before.varbits });
  const differences = diff(live, mine);
  // CAPTURE_DIFF_DUMP=<file> writes both sides out, for reading a failure.
  if (process.env.CAPTURE_DIFF_DUMP) {
    const scripts = (ops) => ops.filter((op) => op.op === "script").reduce((n, op) => ({ ...n, [op.id]: (n[op.id] ?? 0) + 1 }), {});
    require("node:fs").writeFileSync(process.env.CAPTURE_DIFF_DUMP, JSON.stringify({
      differences, live, ours: mine, scripts: { live: scripts(capture.ops), ours: scripts(ours) },
    }, null, 1));
  }
  return { f, live, mine, differences };
}

test("the recording's own events are what the docs say live does", () => {
  const live = normalise(capture.ops, { varpsBefore: capture.source.varpsBefore, deltaVarps: [QP_VARP], xpScale: LEAGUES_XP });
  const varps = live.filter((e) => e.kind === "varp" && e.id === QUEST_VARP).map((e) => [e.t, e.value]);
  assert.deepEqual(varps, [[11, 1], [23, 2]]);
  assert.deepEqual(live.filter((e) => e.kind === "inv").map((e) => [e.t, e.obj, e.delta]), [[18, MILK, -1], [18, FLOUR, -1], [18, EGG, -1]]);
  assert.deepEqual(live.find((e) => e.kind === "scroll"), { t: 23, kind: "scroll", title: "You have completed Cook's Assistant!", item: 1891, lines: ["1 Quest Point", "300 Cooking XP"] });
  assert.deepEqual(live.filter((e) => e.kind === "xp"), [{ t: 23, kind: "xp", stat: 7, delta: 300 }]);
  // The scroll stays open until the player closes it (CLOSE_MODAL at t25, read at t26).
  assert.deepEqual(live.filter((e) => e.kind === "modal").map((e) => [e.t, e.group, e.open]), [[23, 153, true], [26, 153, false]]);
});

// Differences from live that are understood. Each one is a line here with why; anything else fails the test,
// and so does one of these going away (update the list).
const KNOWN = [
  // t13: 20 continue clicks on 217:5 (the space bar held, with its EVENT_KEYBOARD packets between them); the first
  // continued, the rest were stale. Live reads only so many client packets a tick and carries the rest over: the stale
  // ones used up t14 too, and the click that continued 231:5 at t14 was read at t15. This server reads every packet
  // the tick it comes in, so it continued at t14. One burst does not pin the limit down: 7 to 10 a tick if only the
  // clicks count, 13 to 18 if the keyboard packets count too.
  { type: "tick", event: /^player:Not exactly\./, live: 15, ours: 14 },
  { type: "tick", event: /^message:\{player\}\|Not exactly\./, live: 15, ours: 14 },
  { type: "tick", event: /^script:600$/, live: 15, ours: 14 },
  // The completion scroll opens a tick after the quest completes: showCompletedScroll (QuestRuntime.js) waits so the
  // dialogue's interface removal cannot wipe it. Live closes the chatbox and opens the scroll in the same tick (#8279).
  // Its close is compared too: a scroll wiped on the tick it opens fails the test.
  { type: "tick", event: /^scroll$/, live: 23, ours: 24 },
  { type: "tick", event: /^modal:153:open$/, live: 23, ours: 24 },
];
const known = (d) => KNOWN.find((k) => k.type === d.type && k.event.test(d.event) && k.live === d.live && k.ours === d.ours);

test("Cook's Assistant plays as recording 1718 shows, click for click", async (t) => {
  const { live, differences } = await replay(t);
  assert.ok(live.length >= 40, `only ${live.length} events to compare`);
  assert.deepEqual(differences.filter((d) => !known(d)).map(describe), [], "differences from live not in KNOWN");
  assert.deepEqual(KNOWN.filter((k) => !differences.some((d) => k === known(d))).map((k) => String(k.event)), [], "KNOWN lists a difference that is gone");
});
