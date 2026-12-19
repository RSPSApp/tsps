// Shared by tests/legends-quest-talk-caves.test.cjs and tests/legends-quest-talk-gujuo.test.cjs (run after
// `yarn build`). The quest's conversations through the real packet path (quest-capture-harness), with the Talk
// units registered here until the quest's entry file registers them itself.
const fs = require("node:fs");
const path = require("node:path");
const h = require("./quest-capture-harness.cjs");
const { createCommon, STAGE, NPC, ITEM, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const TalkCaves = require("../plugins/quests/legendsquest/TalkCaves.LegendsQuest");

const PROFILE = "Quests/LegendsQuest";
const REGIONS = [[2863, 2928], [2784, 2925], [2845, 2917], [2792, 9328], [2379, 4712], [2391, 4690]];
const L = { h, STAGE, NPC, ITEM, ATTR, TalkCaves, talk: null, common: null, core: null };

/** Drops every hook a plugin profile registered, so the older Legends' Quest plugin cannot answer the clicks. */
function dropProfile(PM, profile) {
  const keep = (hook) => !(hook && typeof hook === "object" && hook.profileName === profile);
  for (const name of Object.getOwnPropertyNames(PM)) {
    const value = PM[name];
    if (Array.isArray(value)) PM[name] = value.filter(keep);
    else if (value instanceof Map) {
      for (const [key, hooks] of value) if (Array.isArray(hooks)) value.set(key, hooks.filter(keep));
    }
  }
}

L.setup = async function setup() {
  h.key = "legends_quest";
  await h.setup(REGIONS);
  L.core = h.core;
  const entry = fs.readFileSync(path.resolve(__dirname, "../plugins/quests/quests/LegendsQuest.Quest.js"), "utf8");
  if (!/TalkCaves\.LegendsQuest/.test(entry)) {
    dropProfile(h.PM, PROFILE);
    const api = h.PM.createApi("Quests", PROFILE);
    const common = createCommon(api);
    common.setQuest(h.quest());
    // Condition hooks carry no profile: this unit's go first, ahead of the older plugin's answers.
    const conditions = h.PM.npcDialogueConditionHooks;
    const before = conditions.length;
    TalkCaves.register(api, common);
    conditions.unshift(...conditions.splice(before));
  }
  L.talk = TalkCaves.register.last;
  L.common = L.talk.common;
};

/** Replaces (or adds) another unit's offer for one test, recording its calls. */
L.spy = function spy(t, unit, name, impl) {
  const units = L.common.units;
  const before = units[unit];
  const calls = [];
  units[unit] = { ...before, [name]: (...args) => { calls.push(args); return impl?.(...args); } };
  t.after(() => { if (before === undefined) delete units[unit]; else units[unit] = before; });
  return calls;
};
/** Takes another unit's offer away for one test, so this unit's own fallback runs. */
L.without = function without(t, unit, name) {
  const units = L.common.units;
  const before = units[unit];
  if (!before?.[name]) return;
  const { [name]: _, ...rest } = before;
  units[unit] = rest;
  t.after(() => { units[unit] = before; });
};

L.actor = function actor(t, { stage = 0, at, items = [], attributes = {}, prayer = 50, free } = {}) {
  const f = h.actor(t, { stage, at, items: [], attributes, done: [] });
  const { core } = h;
  const skills = f.player.getSkillManager();
  for (const [skill, value] of [[core.Skill.PRAYER, prayer], [core.Skill.HITPOINTS, 70], [core.Skill.ATTACK, 60], [core.Skill.STRENGTH, 58], [core.Skill.DEFENCE, 58]]) {
    skills.setMaxLevels(skill, value);
    skills.setCurrentLevel(skill, value, false);
  }
  for (const entry of items) {
    const [id, amount] = Array.isArray(entry) ? entry : [entry, 1];
    f.player.getInventory().add(new core.Item(id, amount), false);
  }
  if (free !== undefined) while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().add(new core.Item(1511, 1), false);
  f.says = [];
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, who: "player", text }); return force(text, ...rest); };
  f.hits = [];
  const queue = f.player.getCombat().getHitQueue();
  const pend = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (hits, ...rest) => {
    for (const hit of hits) f.hits.push({ tick: f.tick, amount: hit.getDamage() });
    return pend(hits, ...rest);
  };
  t.after(() => L.common.despawn(f.player));
  return f;
};
/** A world NPC for one test, with its overheads, animations and transformations recorded on the actor. */
L.npc = function npc(f, id, tile) {
  const spawned = h.spawn(f, id, tile);
  f.npcAnims ??= [];
  f.forms ??= [];
  const force = spawned.forceChat.bind(spawned);
  spawned.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, who: id, text }); return force(text, ...rest); };
  const animate = spawned.performAnimation.bind(spawned);
  spawned.performAnimation = (animation, ...rest) => { f.npcAnims.push({ tick: f.tick, id: animation.getId() }); return animate(animation, ...rest); };
  const transform = spawned.setNpcTransformationId.bind(spawned);
  spawned.setNpcTransformationId = (form) => { f.forms.push({ tick: f.tick, form }); return transform(form); };
  return spawned;
};
L.count = (f, id) => f.player.getInventory().getAmount(id);
L.messages = (f) => f.messages.map((message) => message.text).filter((text) => !/^You have unlocked a new music track/.test(text));
L.stage = (f) => h.stage(f);
L.box = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  const kind = current?.constructor?.name;
  const items = [current?.firstItemId ?? current?.itemId ?? current?.getItemId?.(), current?.secondItemId].filter((id) => id !== undefined && id !== null);
  return { kind, items, text: h.shown(f)?.text };
};
L.expression = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  return current?.expression ?? current?.getExpression?.();
};
L.useOn = async function useOn(f, itemId, npc) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: h.core.Inventory.INTERFACE_ID << 16 }]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
};
/** Continues and answers until `text` is the line (or box) shown. */
L.until = async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 300; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who !== "menu" && line.text.startsWith(text)) return line;
    if (line.who === "menu") {
      if (!queue.length) throw new Error(`menu "${line.text}" before "${text}"`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  throw new Error(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-4))}`);
};
/** Plays a conversation to its end (scenes with the chatbox closed included); returns the "who: text" lines. */
L.converse = async function converse(f, start, picks = [], idleTicks = 25) {
  const from = f.said.length;
  const queue = [...picks];
  await start();
  for (let idle = 0, i = 0; i < 400 && idle < idleTicks; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return f.said.slice(from).map((s) => (s.who === "menu" ? `MENU: ${s.text}` : `${s.who}: ${s.text}`));
};
L.menu = (f) => { const line = h.shown(f); return line?.who === "menu" ? line.text.split("|") : null; };

module.exports = L;
