// Real cache, players, plugins, clicks and transcript playback. No client rendering.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");

const MAISA = { id: 6164, at: [2258, 4317, 0], stage: 50, answer: "Draynor Village." };
const OSMAN = { id: 6165, at: [3286, 3180, 0], stage: 60, answer: "I want to talk to you about Sophanem." };
const WEDGE = "It could drive a wedge between the Menaphite cities.";
const done = ["ictlharins_little_helper", "prince_ali_rescue"];
const errors = [];
const log = console.error;
let core;

before(async () => {
  console.error = (...args) => {
    if (/hook failed|TypeError|ReferenceError|task failed/i.test(args.join(" "))) errors.push(args.join(" "));
    log(...args);
  };
  h.key = "contact";
  await h.setup([MAISA.at, OSMAN.at, [3281, 2772], [3315, 2796], [2116, 4365], [2765, 5131],
    [2297, 4298], [3222, 3218], [3212, 3424]], { definitions: true });
  core = h.core;
  h.tick = h.worldTick;
});
after(() => {
  h.teardown();
  console.error = log;
  assert.deepEqual(errors, []);
});

const sender = (f) => f.player.getPacketSender();
const group = (f) => sender(f).getChatboxGroupId();
const send = (f, packet) => f.connection.dispatch([packet]);
const walk = (f, dx) => ({ type: "move", worldX: f.player.getLocation().getX() + dx,
  worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false });
const widget = (widgetId) => ({ type: "widget_action", widgetId, groupId: widgetId >>> 16,
  childId: widgetId & 65535, slot: -1, buttonNum: 1, opId: 1 });

function actor(t, agent, distance = agent === MAISA ? 5 : 1) {
  const [x, y] = agent.at;
  const f = h.actor(t, { at: [x + distance, y, 0], stage: agent.stage, done,
    items: [594, 8007, 563, 554, 556, 556, 556], attributes: { "account:onboarded": true } });
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  f.agent = h.spawn(f, agent.id, agent.at);
  h.ticks(f, 3);
  return f;
}

async function menu(f, agent, picks = []) {
  await h.converse(f, () => h.talk(f, f.agent), picks);
  assert.equal(group(f), 219);
  assert.ok(h.shown(f).text.includes(picks.length ? (agent === MAISA ? "Leela." : WEDGE) : agent.answer));
}

function other(f) {
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Another talk.")));
}

const exits = {
  "far away": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  "same tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
  "one step": (f) => f.player.moveTo(f.player.getLocation().transform(1, 0, 0)),
  "walk packet": (f) => send(f, walk(f, 1)),
  "forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 6,
    new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0))),
  death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  spell: (f) => send(f, widget(core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId)),
  tablet: (f) => send(f, { type: "inventory_action", itemId: 8007, slot: 1, widgetId: 149 << 16, option: "Break" }),
  Escape: (f) => send(f, { type: "interface_close" }),
  run: (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  emote: (f) => send(f, { type: "emote", index: 0, loop: false }),
  bank: (f) => f.player.getBank(0).open(),
  modal: (f) => sender(f).sendSubInterface((161 << 16) | 16, 94, 0),
  creation: (f) => sender(f).sendCreationMenu(new CreationMenu("Make?", [1985], { execute() {} })),
  prompt: (f) => { f.player.setEnteredAmountAction({ execute() {} }); sender(f).sendEnterAmountPrompt("Amount?"); },
  replacement: other,
};

function reply(f, answer) {
  if (group(f) === 219) {
    const childIndex = h.MultiChatboxPrompt.getPending(f.player).options.indexOf(answer) + 1;
    assert.ok(childIndex);
    return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex };
  }
  assert.ok([217, 231].includes(group(f)));
  return { type: "dialogue_continue", widgetId: (group(f) << 16) | 5, childIndex: -1 };
}

async function beforeAgreement(f, agent) {
  await menu(f, agent, [agent.answer]);
  await h.choose(f, agent === MAISA ? "Leela." : WEDGE);
  const last = agent === MAISA ? "Yes. No more secret messages" : "Menaphos wouldn't be happy";
  for (let i = 0; i < 6 && !h.shown(f)?.text.startsWith(last); i++) {
    assert.equal(h.stage(f), agent.stage, h.shown(f)?.text);
    await h.continueLine(f);
  }
  assert.ok(h.shown(f)?.text.startsWith(last));
  assert.equal(h.stage(f), agent.stage);
}

async function inventoryTab(f) {
  const shown = h.shown(f);
  assert.ok(shown);
  await send(f, widget((161 << 16) | 62));
  h.tick(f);
  assert.deepEqual(h.shown(f), shown);
}

for (const [name, agent] of Object.entries({ Maisa: MAISA, Osman: OSMAN })) {
  for (const path of ["line", "menu", "second menu"]) {
    test(`${name} ${path} survives the Inventory tab`, async (t) => {
      const f = actor(t, agent);
      if (path === "line") await h.talk(f, f.agent);
      else await menu(f, agent, path === "menu" ? [] : [agent.answer]);
      const answer = path === "second menu" ? (agent === MAISA ? "Leela." : WEDGE) : agent.answer;
      const packet = reply(f, answer);
      const previous = h.shown(f);
      await inventoryTab(f);
      await send(f, packet);
      h.tick(f);
      assert.ok(h.shown(f));
      assert.notDeepEqual(h.shown(f), previous);
      if (path !== "line") assert.equal(h.shown(f).text, answer);
    });

    for (const [how, leave] of Object.entries(exits)) {
      test(`${name} ${path} interrupted by ${how}`, async (t) => {
        const f = actor(t, agent);
        if (path === "line") await h.talk(f, f.agent);
        else await menu(f, agent, path === "menu" ? [] : [agent.answer]);
        const packet = reply(f, path === "second menu" ? (agent === MAISA ? "Leela." : WEDGE) : agent.answer);
        await leave(f);
        if (["spell", "tablet", "walk packet", "forced move"].includes(how)) h.tick(f);
        if (how === "spell" || how === "tablet") assert.ok(f.player.isTeleportingReturn(), how);
        if (how === "forced move") assert.ok(f.player.getForceMovement());
        await send(f, packet);
        h.ticks(f, 2);
        assert.equal(h.stage(f), agent.stage);
        if (how === "bank") assert.equal(f.player.getInterfaceId(), 12);
        if (how === "modal") assert.ok(sender(f).isSubInterfaceOpen(94));
        if (how === "creation") assert.ok(sender(f).isSubInterfaceOpen(270));
        if (how === "prompt") assert.ok(sender(f).hasInputPrompt());
        if (how === "replacement") assert.equal(h.shown(f)?.text, "Another talk.");
        else assert.equal(h.shown(f), null, how);
      });
    }
  }

  test(`${name} can still agree after the Inventory tab`, async (t) => {
    const f = actor(t, agent);
    await beforeAgreement(f, agent);
    await inventoryTab(f);
    await h.continueLine(f);
    assert.ok(h.shown(f)?.text.startsWith(agent === MAISA ? "Alright. I'll go to Al Kharid" : "Hmm... Alright, you have my curiosity."));
    assert.equal(h.stage(f), agent.stage + 10);
  });

  for (const packet of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "sample" }]) {
    test(`${name} ignores stale Continue after a same-tick ${packet.type} answer`, async (t) => {
      const f = actor(t, agent);
      await beforeAgreement(f, agent);
      const stale = reply(f);
      const answers = [];
      const action = { execute(value) { answers.push(value); } };
      if (packet.type === "dialogue_amount") {
        f.player.setEnteredAmountAction(action);
        sender(f).sendEnterAmountPrompt("Amount?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender(f).sendEnterInputPrompt("Name?");
      }
      await f.connection.dispatch([packet, stale]);
      f.connection.processTurnPackets(); // Answer before the next talk watcher tick.
      h.ticks(f, 4);
      assert.deepEqual(answers, [packet.amount ?? packet.value]);
      assert.equal(h.stage(f), agent.stage);
      assert.equal(h.shown(f), null);
      await beforeAgreement(f, agent);
      await h.continueLine(f);
      assert.equal(h.stage(f), agent.stage + 10);
    });
  }

  test(`${name} answers from two, three and five tiles and over another chatbox`, async (t) => {
    for (const distance of [2, 3, 5]) {
      const f = actor(t, agent, distance);
      other(f);
      await send(f, { type: "npc_option", index: f.agent.getIndex(), clickType: 1 });
      h.ticks(f, 12);
      assert.equal(h.shown(f)?.who, name);
      await h.continueLine(f);
      assert.ok(h.shown(f));
    }
  });

  test(`${name} speaks while another player leaves and after a called-off shutdown`, async (t) => {
    const f = actor(t, agent), otherPlayer = actor(t, agent);
    await menu(f, agent);
    await menu(otherPlayer, agent);
    otherPlayer.player.moveTo(new core.Location(3222, 3218, 0));
    h.ticks(otherPlayer, 2);
    assert.equal(h.shown(otherPlayer), null);
    h.PM.emitServerShutdown({});
    await h.choose(f, agent.answer);
    assert.equal(h.shown(f)?.text, agent.answer);
  });
}


// Travel between objectives and the lethal hit are fixtures. One click per talk,
// including each guard warning. Never talk a second time to recover a lost line.
test("Contact! from the High Priest to the reward with no retries", async (t) => {
  const f = h.actor(t, { at: [3281, 2771, 0], items: [594, 590], done });
  const p = f.player;
  function go(x, y, z = 0) {
    p.moveTo(new core.Location(x, y, z));
    h.ticks(f, 3);
  }
  async function click(id, x, y) {
    await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
    h.ticks(f, 4);
  }
  async function talk(id, x, y) {
    const npc = h.spawn(f, id, [x, y, 0]);
    h.ticks(f, 2);
    await h.talk(f, npc);
  }
  async function run(goal, ...answers) {
    let idle = 0;
    for (let i = 0; i < 200 && idle < 35; i++) {
      const line = h.shown(f);
      if (!line?.text) {
        idle++;
        h.tick(f);
        continue;
      }
      idle = 0;
      if (line.who === "menu") await h.choose(f, answers.shift());
      else await h.continueLine(f);
    }
    assert.equal(h.stage(f), goal);
    assert.equal(answers.length, 0);
  }
  async function down() {
    go(3315, 2796);
    await click(20275, 3315, 2797);
    assert.equal(p.getLocation().getX(), 2765);
    go(2766, 5131);
    await click(20340, 2766, 5130);
    await run(h.stage(f));
    assert.equal(p.getLocation().getX(), 2166);
    go(2116, 4364, 2);
    await click(20287, 2116, 4365);
  }

  await talk(4206, 3281, 2772);
  await run(30, "Yes.", "Is there any way into Menaphos from below?");
  go(3305, 2800);
  await talk(3875, 3305, 2801);
  await run(40, "I'd better get down there.");
  await down();
  go(2284, 4314);
  await click(44597, 2284, 4315);
  const slot = p.getInventory().getSlotForItemId(10585);
  assert.ok(slot >= 0);
  await send(f, walk(f, 2));
  await h.dispatch(f, { type: "inventory_action", itemId: 10585, slot, widgetId: 149 << 16, option: "Read" });
  assert.equal(h.stage(f), 50);
  assert.equal(p.getInterfaceId(), 498);
  await h.dispatch(f, { type: "interface_close" });
  go(2263, 4317);
  await talk(6164, 2258, 4317);
  await run(60, MAISA.answer, "Leela.");
  go(3287, 3180);
  await talk(6165, 3286, 3180);
  await run(70, OSMAN.answer, WEDGE);
  go(3290, 2818);
  await talk(6166, 3289, 2818);
  await run(90);
  await down();
  await run(100);
  const boss = [...core.World.getNpcs()].find((npc) => npc?.getId() === 797 && npc.getOwner() === p);
  assert.ok(boss);
  boss.getCombat().addDamage(p, 100);
  boss.setHitpoints(0);
  boss.appendDeath();
  await run(120);
  go(3281, 2771);
  await talk(4206, 3281, 2772);
  await run(130);
  assert.equal(p.getInventory().getAmount(10586), 1);
});

test("wrong answers end without credit and a fresh talk starts the quiz again", async (t) => {
  for (const first of ["Port Sarim.", MAISA.answer]) {
    const f = actor(t, MAISA);
    await menu(f, MAISA, [first]);
    await h.converse(f, () => h.choose(f, "Hassan."));
    assert.equal(h.stage(f), 50);
    assert.equal(group(f), -1);
    await menu(f, MAISA);
  }
});

test("Osman can be asked again after the player gives up", async (t) => {
  const f = actor(t, OSMAN);
  await menu(f, OSMAN, [OSMAN.answer]);
  await h.converse(f, () => h.choose(f, "I don't know."));
  assert.equal(h.stage(f), 60);
  assert.equal(group(f), -1);
  await menu(f, OSMAN, [OSMAN.answer]);
  await h.converse(f, () => h.choose(f, WEDGE));
  assert.equal(h.stage(f), 70);
});

// Read the stage and dialogue text from frames written to the player's channel.
function listen(f) {
  const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");
  const session = f.player.getSession();
  session.flushPackets();
  const wire = [];
  session.channel.send = (data) => {
    const buffer = Buffer.from(data);
    for (let at = 0; at < buffer.length;) {
      const opcode = buffer[at++];
      let size = SERVER_PACKET_LENGTHS[opcode];
      assert.notEqual(size, undefined);
      if (size === -1) size = buffer[at++];
      else if (size === -2) { size = buffer.readUInt16BE(at); at += 2; }
      const p = buffer.subarray(at, at += size);
      if ((opcode === 40 || opcode === 41) && p.readUInt16BE() === 964) {
        wire.push((opcode === 40 ? p[2] : p.readInt32BE(2)) & 255);
      }
      if (opcode === 132) wire.push(["jingle", p.readUInt16BE(), (p[2] << 16) | (p[4] << 8) | p[3]]);
      if (opcode === 42 && p.readUInt16BE() === 3274) wire.push(p.readInt32BE(2));
      if (opcode === 105 && [217, 231].includes(p.readUInt16BE()) && p.readUInt16BE(2) === 6) {
        wire.push(p.subarray(4).toString("latin1").split("\0")[0].replace(/<br>/g, " ").replace(/\s+/g, " "));
      }
    }
    return true;
  };
  return () => { session.flushPackets(); return wire.splice(0); };
}

function agreementTests(name, agent, words, tick) {
  test(`${name} waits for the agreement line at t${tick}`, async (t) => {
    const f = actor(t, agent);
    await beforeAgreement(f, agent);
    const read = listen(f);
    await h.continueLine(f);
    const packets = read();
    assert.equal(h.stage(f), agent.stage + 10);
    assert.ok(packets.includes(agent.stage + 10), JSON.stringify(packets));
    assert.ok(packets.some((value) => typeof value === "string" && value.startsWith(words)), JSON.stringify(packets));
  });

  test(`${name} interrupted before t${tick} can resume without a relog`, async (t) => {
    const f = actor(t, agent);
    await beforeAgreement(f, agent);
    const stale = reply(f);
    f.player.moveTo(f.player.getLocation().clone());
    await send(f, stale);
    h.ticks(f, 2);
    assert.equal(h.stage(f), agent.stage);
    assert.equal(h.shown(f), null);
    await beforeAgreement(f, agent);
    await h.continueLine(f);
    assert.equal(h.stage(f), agent.stage + 10);
  });
}

agreementTests("Maisa", MAISA, "Alright. I'll go to Al Kharid", 1600);
agreementTests("Osman", OSMAN, "Hmm... Alright, you have my curiosity.", 1762);

const PRIEST = { id: 4206, at: [3281, 2772, 0], stage: 0 };

async function offer(f) {
  await h.converse(f, () => h.talk(f, f.agent));
  assert.equal(group(f), 219);
}

test("High Priest greets a returning player and starts Contact! with Yes", async (t) => {
  const f = actor(t, PRIEST);
  await h.talk(f, f.agent);
  assert.equal(h.shown(f)?.text, "Good day.");
  await h.converse(f, () => {});
  assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player), { title: "Start the Contact! quest?", options: ["Yes.", "No."] });
  assert.equal(h.stage(f), 0);
  assert.equal(sender(f).getVarbit(12393), 1);
  await inventoryTab(f);
  const read = listen(f);
  await h.choose(f, "Yes.");
  assert.ok(read().includes(10));
  assert.equal(h.stage(f), 10);
  assert.equal(sender(f).getVarbit(3286), 1);
  assert.equal(h.shown(f)?.text, "Of course!");
  assert.ok(f.messages.some(({ text }) => /started a new quest.*Contact!/.test(text)));
});

test("High Priest decline and missing Prince Ali Rescue leave Contact! unstarted", async (t) => {
  const f = actor(t, PRIEST);
  await offer(f);
  await h.converse(f, () => h.choose(f, "No."));
  assert.equal(h.stage(f), 0);
  h.quest("prince_ali_rescue").setStage(f.player, 0);
  await h.converse(f, () => h.talk(f, f.agent));
  assert.equal(group(f), -1);
  assert.equal(h.stage(f), 0);
  assert.ok(f.said.some(({ text }) => text.includes("offer is appreciated")));
});

function journal(f) {
  const [, layer] = h.QuestRuntime.journalWidgets(h.quest(), f.player);
  return layer.staticChildren.map((line) => line.text).join(" ");
}

test("Contact journal after Escape at stage 10 directs me back to the High Priest", async (t) => {
  const f = actor(t, PRIEST);
  await offer(f);
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f)?.text, "Of course!");
  await exits.Escape(f);
  assert.equal(h.stage(f), 10);
  const page = journal(f);
  assert.match(page, /continue speaking with the .*High Priest/);
  assert.doesNotMatch(page, /saw the Menaphites fire|ways into the city/);
});

test("Contact journal at stage 20 describes the ambush after the bridge return", async (t) => {
  const f = await fire(t);
  h.ticks(f, 15);
  assert.equal(h.stage(f), 20);
  assert.equal(f.player.getLocation().getX(), 3282);
  const page = journal(f);
  assert.match(page, /saw the Menaphites fire/);
  assert.match(page, /ask him about ways into the city/);
});

test("High Priest resumes the explanation at interrupted stage 10", async (t) => {
  const f = actor(t, { ...PRIEST, stage: 10 });
  await h.talk(f, f.agent);
  assert.match(h.shown(f)?.text, /^I'm very grateful/);
  await h.continueLine(f);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /^Indeed. Earlier today/);
  assert.equal(h.stage(f), 10);
});

for (const [name, leave] of Object.entries({ ...exits,
  "transient main": (f) => { f.player.setInterfaceId(94); f.player.setInterfaceId(-1); },
  "remounted options": (f) => sender(f).sendSubInterface((162 << 16) | 568, 219, 0),
})) {
  test("High Priest rejects stale Yes after " + name, async (t) => {
    const f = actor(t, PRIEST);
    await offer(f);
    const yes = reply(f, "Yes.");
    await leave(f);
    if (["spell", "tablet", "walk packet", "forced move"].includes(name)) h.tick(f);
    await send(f, yes);
    h.ticks(f, 2);
    assert.equal(h.stage(f), 0);
    assert.equal(sender(f).getVarbit(3286), 0);
    if (name === "remounted options") assert.ok(sender(f).isSubInterfaceOpen(219));
    if (name === "replacement") assert.equal(h.shown(f)?.text, "Another talk.");
  });
}

for (const packet of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "sample" }]) {
  test("High Priest retires Yes on instant " + packet.type, async (t) => {
    const f = actor(t, PRIEST);
    await offer(f);
    const yes = reply(f, "Yes.");
    const answers = [];
    const action = { execute(value) { answers.push(value); } };
    if (packet.amount) {
      f.player.setEnteredAmountAction(action);
      sender(f).sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender(f).sendEnterInputPrompt("Name?");
    }
    await f.connection.dispatch([packet, yes]);
    f.connection.processTurnPackets();
    h.ticks(f, 2);
    assert.deepEqual(answers, [packet.amount ?? packet.value]);
    assert.equal(h.stage(f), 0);
    await offer(f);
    await h.choose(f, "Yes.");
    assert.equal(h.stage(f), 10);
  });
}

async function bridge(t) {
  const f = actor(t, { ...PRIEST, stage: 10 });
  await h.talk(f, f.agent);
  for (let i = 0; i < 3; i++) await h.continueLine(f);
  assert.ok(sender(f).isSubInterfaceOpen(174), h.shown(f)?.text);
  return f;
}

async function fire(t) {
  const f = await bridge(t);
  const read = listen(f);
  for (let i = 0; i < 30 && h.shown(f)?.text !== "Fire!"; i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, "Fire!");
  f.wire = read();
  return f;
}

function freed(f) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(sender(f).getVarbit(542), 0);
  assert.equal(sender(f).isSubInterfaceOpen(174), false);
  assert.ok(!f.player.getAttribute("contact:scene-exit"));
  assert.equal(sender(f).getVarbit(12393), 0);
}

test("bridge jingle and stage, return and automatic talk on the recorded ticks", async (t) => {
  const f = await fire(t);
  assert.deepEqual(f.wire.find(Array.isArray), ["jingle", 88, 13500]);
  assert.ok(f.wire.includes("Step back or we will open fire!"));
  assert.equal(sender(f).getVarbit(12393), 1);
  h.ticks(f, 7);
  assert.equal(h.stage(f), 10);
  h.tick(f);
  assert.equal(h.stage(f), 20);
  h.ticks(f, 2);
  assert.equal(f.player.getLocation().getX(), 3282);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.match(h.shown(f)?.text, /^So they just started/);
  await exits.Escape(f);
  h.ticks(f, 3);
  freed(f);
});

for (const name of ["same tile", "one step", "death", "logout", "replacement", "bank", "creation", "prompt", "modal"]) {
  test("bridge delayed talk yields to " + name, async (t) => {
    const f = await fire(t);
    h.ticks(f, 10);
    await exits[name](f);
    h.ticks(f, 7);
    assert.equal(h.stage(f), 20);
    if (name === "replacement") assert.equal(h.shown(f)?.text, "Another talk.");
    else assert.equal(h.shown(f), null);
    if (name === "creation") assert.ok(sender(f).isSubInterfaceOpen(270));
    if (name === "bank") assert.equal(f.player.getInterfaceId(), 12);
    if (name === "prompt") assert.ok(sender(f).hasInputPrompt());
    assert.equal(sender(f).isSubInterfaceOpen(174), false);
  });
}

for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test("bridge lets go on " + type, async (t) => {
    const f = await bridge(t);
    core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType[type], false);
    h.ticks(f, 16);
    assert.equal(f.player.getLocation().getX(), 3222);
    assert.equal(h.stage(f), 10);
    freed(f);
  });
}

for (const name of ["shutdown", "disconnect", "logout"]) {
  for (const ticks of [0, 3, 10]) test("bridge " + name + " after " + ticks, async (t) => {
    const f = await bridge(t);
    h.ticks(f, ticks);
    if (name === "shutdown") h.PM.emitServerShutdown({ timestamp: Date.now() });
    if (name === "disconnect") h.PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername(), source: "removed" });
    if (name === "logout") {
      f.player.requestLogout();
      core.World.process();
      assert.equal(f.player.isRegistered(), false);
      assert.ok(f.player.getLocation().equals(new core.Location(3282, 2772, 0)));
    } else {
      h.ticks(f, 12);
    }
    assert.equal(h.stage(f), 10);
    assert.equal(f.player.getLocation().getX(), 3282);
    freed(f);
    if (name === "shutdown") {
      await h.talk(f, f.agent);
      assert.match(h.shown(f)?.text, /^I'm very grateful/);
    }
  });
}

for (const writer of ["bit", "packed", "movement"]) test("bridge preserves a newer " + writer + " hold", async (t) => {
  const f = await bridge(t);
  const p = f.player;
  if (writer === "movement") {
    const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
    runner.run({ player: p }, [{ wait: 6 }], { busyVarbit: false });
  } else if (writer === "bit") sender(f).sendVarbit(12393, 1);
  else sender(f).sendConfig(3077, sender(f).getVarp(3077));
  if (writer !== "movement") h.PM.emitServerShutdown({ timestamp: Date.now() });
  h.tick(f);
  if (writer === "movement") assert.ok(p.getMovementQueue().isMovementBlocked());
  else assert.equal(sender(f).getVarbit(12393), 1);
});

for (const name of ["replacement", "creation", "Rub"]) test("bridge completes volleys through " + name, async (t) => {
  const f = await fire(t);
  if (name === "Rub") {
    h.MultiChatboxPrompt.showPrompt("ring", f.player, "Teleport?", ["Here", () => {}, "There", () => {}]);
  } else await exits[name](f);
  h.ticks(f, 9);
  if (name === "creation") assert.ok(sender(f).isSubInterfaceOpen(270));
  if (name === "Rub") assert.equal(h.MultiChatboxPrompt.getPending(f.player)?.title, "Teleport?");
  h.ticks(f, 8);
  assert.equal(h.stage(f), 20);
  assert.equal(f.player.getLocation().getX(), 3282);
  if (name === "replacement") assert.equal(h.shown(f)?.text, "Another talk.");
  // Mobile.moveTo closes questions on placement. No automatic conversation follows.
  else assert.equal(h.shown(f), null);
  freed(f);
});

test("a called-off shutdown leaves each volley and return tick playable", async (t) => {
  for (let wait = 0; wait <= 15; wait++) {
    await t.test("Fire plus " + wait, async (t) => {
      const f = await fire(t);
      h.ticks(f, wait);
      h.PM.emitServerShutdown({ timestamp: Date.now() });
      h.ticks(f, 16);
      assert.equal(h.stage(f), wait < 8 ? 10 : 20);
      assert.equal(f.player.getLocation().getX(), 3282);
      freed(f);
      await h.talk(f, f.agent);
      assert.match(h.shown(f)?.text, wait < 8 ? /^I'm very grateful/ : /^So they just started/);
    });
  }
});

test("a movement-only obstacle retires the start prompt even after landing", async (t) => {
  const f = actor(t, PRIEST);
  await offer(f);
  const yes = reply(f, "Yes.");
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  runner.run({ player: f.player }, [{ wait: 4 }], { busyVarbit: false });
  h.tick(f);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
  h.ticks(f, 6);
  await send(f, yes);
  h.tick(f);
  assert.equal(h.stage(f), 0);
  freed(f);
});

async function recovery(f) {
  await h.converse(f, () => h.talk(f, f.agent));
  await h.choose(f, OSMAN.answer);
  for (let i = 0; i < 10 && group(f) !== 219 && !h.shown(f)?.text.includes("That reminds me"); i++) {
    await h.continueLine(f);
  }
}

const stores = {
  bank: p => p.getBank(0).adds(10581, 1),
  ground: p => core.ItemOnGroundManager.registerLocation(p, new core.Item(10581, 1), p.getLocation().clone()),
  grave: p => p.setAttribute("gravestones:grave", { x: 3286, y: 3180, z: 0, duration: 1000, items: [{ id: 10581, amount: 1 }] }),
  office: p => p.setAttribute("gravestones:office", [{ id: 10581, amount: 1 }]),
};
for (const [store, put] of Object.entries(stores)) {
  for (const when of ["before", "during"]) {
    test("Osman's free Keris checks " + store + " " + when + " the offer", async t => {
      const f = actor(t, { ...OSMAN, stage: 130 });
      if (when === "before") put(f.player);
      await recovery(f);
      if (when === "before") {
        assert.match(h.shown(f).text, /any more of those daggers/);
      } else {
        assert.match(h.shown(f).text, /That reminds me/);
        put(f.player);
        await h.continueLine(f);
        assert.equal(f.player.getInventory().getAmount(10581), 0);
        assert.equal(group(f), -1);
      }
    });
  }
}

for (const way of ["leaving", "force", "block", "obstacle", "amount", "dialogue_continue", "widget_action", "full", "none"]) {
  test("Osman's free Keris handout with " + way, async t => {
    const f = actor(t, { ...OSMAN, stage: 130 }), p = f.player;
    await recovery(f);
    assert.match(h.shown(f).text, /That reminds me/);
    const packet = reply(f);
    const answers = [];
    if (way === "leaving") p.setRemovingNow();
    if (way === "force") {
      p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0));
      p.setForceMovement(null);
    }
    if (way === "block") {
      p.getMovementQueue().setBlockMovement(true);
      p.getMovementQueue().setBlockMovement(false);
    }
    if (way === "obstacle") {
      const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
      runner.run({ player: p }, [{ wait: 4 }], { busyVarbit: false });
      assert.ok(runner.isBusy(p));
      h.ticks(f, 6);
      assert.ok(!runner.isBusy(p));
    }
    if (way === "full") p.getInventory().adds(594, p.getInventory().getFreeSlots());
    if (way === "amount") {
      p.setEnteredAmountAction({ execute(value) { answers.push(value); } });
      sender(f).sendEnterAmountPrompt("Amount?");
      await f.connection.dispatch([{ type: "dialogue_amount", amount: 7 }, packet]);
    } else {
      await send(f, way === "widget_action" ? widget(packet.widgetId) : packet);
    }
    const replaced = way === "dialogue_continue" || way === "widget_action";
    if (replaced) {
      p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, OSMAN.id, "Another talk.")));
      assert.equal(group(f), packet.widgetId >>> 16);
    }
    f.connection.processTurnPackets();
    if (way === "amount") assert.deepEqual(answers, [7]);
    if (way === "none") {
      assert.equal(p.getInventory().getAmount(10581), 1);
      assert.match(h.shown(f).text, /Thanks/);
      return;
    }
    assert.equal(p.getInventory().getAmount(10581), 0);
    if (replaced) assert.equal(h.shown(f)?.text, "Another talk.");
    else assert.equal(group(f), -1);
    if (way === "leaving") return;
    if (replaced) await h.continueLine(f);
    if (way === "full") p.getInventory().deletes(new core.Item(594, 1));
    h.ticks(f, 2);
    await recovery(f);
    assert.match(h.shown(f).text, /That reminds me/);
    await h.continueLine(f);
    assert.equal(p.getInventory().getAmount(10581), 1);
  });
}

const SPY = { id: 6166, at: [3289, 2818, 0], stage: 70 };
test("Osman's meeting stays busy through the spy copy and the yawn outside", async t => {
  const f = actor(t, SPY);
  await h.talk(f, f.agent);
  for (let i = 0; i < 120 && !h.shown(f)?.text.includes("gone for hours"); i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.stage(f), 90);
  assert.match(h.shown(f).text, /gone for hours/);
  assert.equal(sender(f).getVarbit(12393), 1);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(sender(f).getVarbit(12393), 0);
});

// What the client writes: IF_BUTTON1 or 2 with no slot and no item, and a Continue with no child.
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const wire = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex.replace(/ /g, ""), "hex")));
const WINDOWS = {
  "All Settings": [134, "17 00740020 ffff ffff"],
  "equipment stats": [84, "17 01830001 ffff ffff"],
  "items kept on death": [4, "17 01830005 ffff ffff"],
  "the XP drops setup": [137, "19 00a00006 ffff ffff"],
};
const CONTINUES = { 217: "3e ff7f 00d90005", 229: "3e ff7f 00e50004", 231: "3e ff7f 00e70005" };
const next = async f => { if (CONTINUES[group(f)]) await wire(f, CONTINUES[group(f)]); h.tick(f); };

for (const [name, [id, click]] of Object.entries(WINDOWS)) {
  for (const when of ["on the way", "over the first line", "over the last line"]) {
    test(`Osman's outside meeting plays with ${name} opened ${when}`, async t => {
      const f = actor(t, SPY);
      const open = async () => { await wire(f, click); f.connection.processTurnPackets(); assert.equal(f.player.getInterfaceId(), id); };
      await send(f, { type: "npc_option", index: f.agent.getIndex(), clickType: 1 });
      if (when === "on the way") await open();
      for (let i = 0; i < 10 && group(f) < 0; i++) h.tick(f);
      if (when === "over the first line") await open();
      for (let i = 0; i < 120 && !h.shown(f)?.text?.includes("gone for hours"); i++) {
        if (when === "over the last line" && h.shown(f)?.text === "Fair enough.") await open();
        await next(f);
      }
      assert.equal(h.stage(f), 90);
      assert.match(h.shown(f).text, /gone for hours/);
      await next(f);
      await wire(f, "37"); // Escape: the window's own busy goes with it
      h.ticks(f, 2);
      freed(f);
    });
  }

  for (const when of ["menu", "offer"]) {
    test(`Osman hands over the free Keris with ${name} opened over the ${when}`, async t => {
      const f = actor(t, { ...OSMAN, stage: 130 });
      const open = async () => { await wire(f, click); f.connection.processTurnPackets(); assert.equal(f.player.getInterfaceId(), id); };
      await h.converse(f, () => h.talk(f, f.agent));
      if (when === "menu") await open();
      await h.choose(f, OSMAN.answer);
      for (let i = 0; i < 10 && !h.shown(f)?.text.includes("That reminds me"); i++) await next(f);
      assert.match(h.shown(f).text, /That reminds me/);
      if (when === "offer") await open();
      await next(f);
      assert.equal(f.player.getInventory().getAmount(10581), 1);
    });
  }
}

test("a completed force move retires the outside Osman line before a same-turn Continue", async t => {
  const f = actor(t, SPY), p = f.player;
  await h.talk(f, f.agent);
  const packet = reply(f);
  p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0));
  p.setForceMovement(null);
  await send(f, packet);
  f.connection.processTurnPackets();
  assert.equal(group(f), -1);
  assert.equal(h.stage(f), 70);
});

test("a foreign spy overlay survives from the meeting through the yawn", async t => {
  const f = actor(t, SPY);
  await h.talk(f, f.agent);
  const slot = (161 << 16) | 1;
  const other = sender(f).mountSubInterface(slot, 174, 1);
  for (let i = 0; i < 120 && !h.shown(f)?.text.includes("gone for hours"); i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
    assert.ok(sender(f).getSubInterfaceAt(slot) === other);
  }
  assert.equal(h.stage(f), 90);
  assert.match(h.shown(f).text, /gone for hours/);
});
