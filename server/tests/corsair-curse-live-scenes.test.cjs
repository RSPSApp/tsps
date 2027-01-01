// Run after `yarn build`: node --test tests/corsair-curse-live-scenes.test.cjs
// The Corsair Curse's scenes as the normal-world recordings of rsprox.com have them (docs/quests/the-corsair-curse/README.md):
// who sees the player, when the music stops and comes back, when the side tabs and minimap return, the fire's timing and
// the splash of the dug-up doll. Real players, sessions, packets and maps.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { MODES, ownSong } = require("./helpers/own-song.cjs");
const { decodeClientPackets, encodePlaySong } = require("../dist/net/protocol/ClientProtocol");

h.key = "the_corsair_curse";
const PAGE = "The Corsair Curse", UNSEEN = 716, SILENCE = 147, CUTSCENE_STATUS = 542, MINIMAP_STATE = 6719, FADE_SCRIPT = 948;
const CONFESSED = 6, INVESTIGATING = 3, STARTED = 1, KILL_ORDER = 8;
const COLIN = 7968, GNOCCI = 7973, ITHOI = 7961, TOCK = 7956;
let api;
before(async () => {
  await h.setup([[2528, 2840], [2504, 2840], [2556, 2858], [2528, 2816], [2918, 3231], [3030, 3272], [2578, 2837]], { definitions: true });
  api = h.PM.createApi("CorsairCurseLiveScenesTest");
});
after(() => h.teardown());

/** The variant's steps from the line starting `prefix` on, wherever it is nested. */
const from = (prefix) => (steps) => {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (String(step.player ?? step.text ?? "").startsWith(prefix)) return steps.slice(i);
    for (const nested of [step.steps, ...(step.options ?? []).map((option) => option.steps)]) {
      const found = Array.isArray(nested) ? from(prefix)(nested) : null;
      if (found) return found;
    }
  }
  return null;
};
const say = (f, npcId, variant, prefix) => h.QuestRuntime.startTranscript(api, f.player, npcId, PAGE, variant, prefix && from(prefix));

const SCENES = {
  colin: { at: [2557, 2858, 1], start: (f) => say(f, COLIN, "colin-s-curse-talking-to-colin", "I was using Ithoi's telescope"), jingles: [244, 103, 165, 265], end: "Perhaps you can find" },
  gnocci: { at: [2546, 2862, 1], start: (f) => say(f, GNOCCI, "gnocci-s-curse-talking-to-gnocci", "I was fishing..."), jingles: [244, 244, 243, 265], end: "I buried Her" },
  telescope: { at: [2528, 2836, 1], attributes: { "quest.the_corsair_curse.cabinboy": 1 }, start: (f) => { say(f, ITHOI, "colin-s-curse-using-ithoi-s-telescope"); f.player.getDialogueManager().advance(); }, jingles: [244, 138], end: "That doesn't look" },
  fire: { at: [2532, 2837, 0], stage: CONFESSED, attributes: { "corsair-curse:proof-plan": true }, items: [590], start: (f) => {
    const location = new h.core.Location(2530, 2837, 0), object = h.core.MapObjects.get(31724, location);
    h.PM.emitItemOnObject({ player: f.player, itemId: 590, objectId: 31724, object, location, handled: false });
  }, jingles: [], end: "Well, I guess" },
  ship: { at: [3030, 3272, 0], stage: STARTED, start: (f) => say(f, TOCK, "the-cursed-crew-talking-to-captain-tock", "Now, I've a ship moored west of Rimmington."), jingles: [], end: "Now, I've a ship" },
};

/** An actor where the scene starts, standing still long enough for the area's song to have begun. */
function actor(t, name) {
  const scene = SCENES[name];
  const f = h.actor(t, { at: scene.at, stage: scene.stage ?? INVESTIGATING, items: scene.items ?? [], attributes: scene.attributes ?? {}, done: [] });
  h.ticks(f, 3);
  f.songs = [];
  f.fades = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session), SONG = encodePlaySong(0)[0];
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) f.songs.push({ tick: f.tick, id: packet.readUInt16BE(packet.length - 10) });
    return send(packet, ...rest);
  };
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, id, type, options) => {
    for (const { scriptId, args } of options?.postScripts ?? []) if (scriptId === FADE_SCRIPT) f.fades.push({ tick: f.tick, args });
    return mount(uid, id, type, options);
  };
  return f;
}
const copied = (f) => f.player.getLocation().getX() > 6400;
const varbits = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).map(({ tick, args }) => [tick, args[1]]);

/** Plays the scene out, continuing each line; `each` sees every tick. Ends with the line after the scene up, continuable. */
async function play(f, name, each = () => {}) {
  const began = f.tick;
  SCENES[name].start(f);
  let inside = false;
  for (let i = 0; i < 250; i++) {
    const line = h.shown(f);
    inside ||= f.player.getNpcTransformationId() === UNSEEN || copied(f);
    if (inside && !copied(f) && line?.text.startsWith(SCENES[name].end) && varbits(f, CUTSCENE_STATUS).at(-1)?.[1] === 0) return began;
    await (line && i % 2 ? h.continueLine(f) : h.tick(f));
    each(f.tick - began);
  }
  assert.fail(`${name} never ended; said ${JSON.stringify(f.said.slice(-3))}`);
}
/** Continues until the chat is gone. */
async function finishChat(f) {
  for (let i = 0; i < 40 && (h.shown(f) || f.player.getPacketSender().getChatboxGroupId() >= 0); i++) {
    if (h.shown(f)?.who === "menu") f.player.getPacketSender().sendInterfaceRemoval();
    await (h.shown(f) ? h.continueLine(f) : h.tick(f));
  }
  h.ticks(f, 2);
}

test("Tock's ship, Colin's and Gnocci's stories hide the player; they show for their own line only, and the telescope never hides them", async (t) => {
  for (const name of ["ship", "colin", "gnocci"]) {
    const f = actor(t, name), seen = [];
    await play(f, name, () => {
      const away = copied(f) || f.player.getLocation().getX() === 2918;
      if (away) seen.push([f.player.getNpcTransformationId() === UNSEEN, h.shown(f)?.text ?? null]);
    });
    assert.ok(seen.length > 10, name);
    const shown = [...new Set(seen.filter(([hidden]) => !hidden).map(([, text]) => text).filter(Boolean))];
    assert.deepEqual(shown, name === "gnocci" ? ["'obby-lobby' - what?"] : [], name);
    assert.ok(seen[0][0] && seen.at(-1)[0], `${name}: hidden from the first tick to the last`);
    assert.equal(f.player.getNpcTransformationId(), -1, `${name}: themselves again after it`);
  }
  const f = actor(t, "telescope");
  await play(f, "telescope", () => assert.notEqual(f.player.getNpcTransformationId(), UNSEEN));
});

test("the fire hides the player in Ithoi's hut and shows them below it", async (t) => {
  const f = actor(t, "fire"), hidden = [];
  await play(f, "fire", (tick) => { if (f.player.getNpcTransformationId() === UNSEEN) hidden.push([tick, f.player.getLocation().getZ()]); });
  assert.deepEqual(hidden.map(([tick]) => tick), [4, 5, 6, 7, 8, 9, 10, 11]);
  assert.ok(hidden.every(([, z]) => z === 1));
});

test("the driftwood's box opens a tick before the tinderbox is struck, and the line comes 24 ticks after it", async (t) => {
  const f = actor(t, "fire"), began = f.tick;
  SCENES.fire.start(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229);
  assert.deepEqual(f.animations, [], "no animation with the box");
  h.ticks(f, 29);
  assert.deepEqual(f.animations.map(({ tick, id }) => [tick - began, id]), [[1, 733], [3, -1]]);
  assert.deepEqual(varbits(f, 6071).filter(([, value]) => value === 49 || value === 50).map(([tick, value]) => [tick - began, value]).filter(([, v], i, all) => i === all.findIndex(([, w]) => w === v)), [[3, 49], [24, 50]]);
});

test("the side tabs, minimap and camera come back with the last fade in, a tick after the real map", async (t) => {
  for (const name of Object.keys(SCENES)) {
    const f = actor(t, name);
    let back = null, away = false;
    await play(f, name, () => {
      const out = copied(f) || f.player.getLocation().getX() === 2918;
      if (away && !out) back ??= f.tick;
      away ||= out;
    });
    const fadeIn = f.fades.findLast(({ args }) => args.join() === "0,0,0,255,50").tick;
    assert.equal(fadeIn, back + 1, `${name}: the fade in`);
    for (const id of [CUTSCENE_STATUS, MINIMAP_STATE]) {
      const cleared = varbits(f, id).filter(([tick, value]) => value === 0 && tick >= back);
      assert.deepEqual(cleared.map(([tick]) => tick), [fadeIn], `${name}: varbit ${id}`);
    }
  }
});

test("in Area mode the music stops as Colin's, Gnocci's and the telescope's scenes start, and the area's starts again after their chat", async (t) => {
  for (const name of ["colin", "gnocci", "telescope"]) {
    const f = actor(t, name), began = f.tick, area = f.player.getSession().getCurrentMusicTrack();
    assert.ok(area >= 0 && area !== SILENCE, name);
    await play(f, name);
    assert.deepEqual(f.songs[0], { tick: began, id: SILENCE }, `${name}: silent with the fade out`);
    assert.ok(f.songs.every(({ id }) => id === SILENCE), `${name}: silent while its last line is up (${JSON.stringify(f.songs)})`);
    await finishChat(f);
    const last = f.songs.at(-1).id;
    assert.notEqual(last, SILENCE, `${name}: music again`);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), last, name);
  }
});

test("the ship's and the fire's scenes play no silence", async (t) => {
  for (const name of ["ship", "fire"]) {
    const f = actor(t, name);
    await play(f, name);
    await finishChat(f);
    assert.deepEqual(f.songs.filter(({ id }) => id === SILENCE), [], name);
  }
});

for (const mode of MODES) test(`the scenes leave the player's own song on in ${mode} mode`, async (t) => {
  for (const name of Object.keys(SCENES)) {
    const f = actor(t, name), check = ownSong(f.player, mode);
    await play(f, name);
    check(...SCENES[name].jingles);
  }
});

test("a scene cut short before or after its copy opens gives the player their look, tabs and music back", async (t) => {
  for (const name of ["colin", "gnocci"]) for (const wait of [1, 4]) {
    const f = actor(t, name);
    SCENES[name].start(f);
    h.ticks(f, wait);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 3);
    assert.equal(f.player.getNpcTransformationId(), -1, `${name} +${wait}`);
    assert.equal(f.player.getPacketSender().getVarbit(CUTSCENE_STATUS) ?? 0, 0, `${name} +${wait}`);
    assert.notEqual(f.songs.at(-1).id, SILENCE, `${name} +${wait}: ${JSON.stringify(f.songs)}`);
    assert.equal(f.player.getSession().getCurrentMusicTrack(), f.songs.at(-1).id);
  }
});

const EXITS = {
  Escape: (f) => f.connection.dispatch(decodeClientPackets(Buffer.from("37", "hex"))),
  "a window": (f) => { f.player.getPacketSender().sendInterfaceRemoval(); },
  "a move to where the scene began": (f) => { f.player.moveTo(new h.core.Location(...f.scene.at)); },
  "a teleport to the next tile": (f) => { f.player.moveTo(new h.core.Location(f.scene.at[0] + 1, f.scene.at[1], f.scene.at[2])); },
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a server stop called off, then Escape": async (f) => { h.PM.emitServerShutdown({}); h.ticks(f, 1); await EXITS.Escape(f); },
};
for (const mode of ["Area", ...MODES]) for (const [exit, leave] of Object.entries(EXITS)) {
  test(`${exit} at any of a silent scene's first ticks: the music goes on in ${mode} mode`, async (t) => {
    const wrong = [];
    for (const name of ["colin", "gnocci", "telescope"]) for (let wait = 0; wait <= 4; wait++) {
      const f = actor(t, name), session = f.player.getSession(), before = session.getCurrentMusicTrack();
      f.scene = SCENES[name];
      if (mode !== "Area") ownSong(f.player, mode);
      const own = mode === "Area" ? null : session.getCurrentMusicTrack();
      SCENES[name].start(f);
      h.ticks(f, wait);
      await leave(f);
      h.ticks(f, 14);
      // A box that stays up (the line of a scene not begun) holds the area's song; so does the one after a death.
      f.player.getPacketSender().sendInterfaceRemoval();
      h.ticks(f, 3);
      assert.equal(copied(f), false, `${name} +${wait}: out of the scene`);
      assert.ok(before >= 0 && before !== SILENCE);
      const last = f.songs.at(-1)?.id ?? before;
      if (own === null ? last === SILENCE || session.getCurrentMusicTrack() !== last
        : session.getCurrentMusicTrack() !== own || f.songs.some(({ id }) => id !== own)) wrong.push([name, wait, last]);
    }
    assert.deepEqual(wrong, [], "left without the area's song, or their own");
  });
}

test("a player who looked like something else before the scene does so again after it", async (t) => {
  const f = actor(t, "ship");
  f.player.setNpcTransformationId(2188);
  await play(f, "ship");
  assert.equal(f.player.getNpcTransformationId(), 2188);
});

test("a logout in Colin's story leaves no look behind", (t) => {
  const f = actor(t, "colin");
  SCENES.colin.start(f);
  h.ticks(f, 4);
  assert.equal(f.player.getNpcTransformationId(), UNSEEN);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getNpcTransformationId(), -1);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2557, 2858]);
});

test("the player's eyes follow the dug-up doll, which goes with a splash on the water's edge", (t) => {
  const f = h.actor(t, { at: [2503, 2839, 0], stage: INVESTIGATING, attributes: { "quest.the_corsair_curse.cook": 1 }, done: [] });
  say(f, 7970, "gnocci-s-curse-digging-for-her");
  const began = f.tick;
  api.emitCustomEvent("npc-dialogue:choice", { player: f.player, npcId: 7970, option: "Search for the possessed doll and face the consequences.", end: false });
  const faced = [], face = f.player.setPositionToFace.bind(f.player);
  f.player.setPositionToFace = (at) => { if (at) faced.push([f.tick - began, at.getX(), at.getY()]); return face(at); };
  h.ticks(f, 12);
  const ticks = faced.map(([tick]) => tick);
  assert.deepEqual(ticks, [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(faced[0].slice(1), [2505, 2839]);
  const sent = (name) => f.calls.filter((call) => call.name === name);
  assert.deepEqual(sent("sendGraphic").map(({ tick, args: [graphic, at] }) => [tick - began, graphic.getId(), at.getX(), at.getY()]), [[11, 68, 2509, 2838]]);
  assert.deepEqual(sent("sendSoundEffect").filter(({ args }) => args[0] === 2496).map(({ tick }) => tick - began), [11]);
});

test("Ithoi's spells fly to cycle 90 from the next tile and 91 from four away, and hit three ticks after the cast", (t) => {
  const f = h.actor(t, { at: [2532, 2833, 0], stage: KILL_ORDER, done: [] });
  api.emitCustomEvent("ladders:climb", { player: f.player, objectId: 31735, object: h.core.MapObjects.get(31735, new h.core.Location(2531, 2833, 0)), handled: false });
  h.ticks(f, 1);
  const ithoi = [...h.core.World.getNpcs(), ...h.core.World.getAddNPCQueue()].find((npc) => npc?.getId?.() === 7964 && npc.getOwner?.() === f.player);
  assert.ok(ithoi);
  const { MagicCombatMethod } = h.core, method = h.core.CombatFactory.getMethod(ithoi);
  assert.ok(method instanceof MagicCombatMethod);
  const at = f.player.getLocation(), ends = [];
  for (let i = 0; i < 60; i++) for (const tiles of [4, 1]) {
    const spot = new h.core.Location(ithoi.getLocation().getX(), ithoi.getLocation().getY() - tiles, ithoi.getLocation().getZ());
    f.player.setLocation(spot);
    method.start(ithoi, f.player);
    const spell = ithoi.getCombat().getSelectedSpell();
    ends.push([tiles, spell.castProjectile(ithoi, f.player).getSpeed?.() ?? spell.castProjectile(ithoi, f.player).speed]);
    assert.equal(MagicCombatMethod.hitDelay(ithoi, f.player, spell), 3);
  }
  f.player.setLocation(at);
  assert.deepEqual([...new Set(ends.map(String))].sort(), ["1,90", "4,91"]);
});

test("the voyage plays jingle 171 for its recorded length over silence, and the cove's song starts as the box closes", async (t) => {
  const { encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");
  const f = h.actor(t, { at: [2909, 3230, 1], stage: INVESTIGATING, done: [] });
  h.ticks(f, 3);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session), music = [];
  const SONG = encodePlaySong(0)[0], JINGLE = encodePlayJingle(171, 4671);
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === SONG) music.push([f.tick, "song", packet.readUInt16BE(packet.length - 10)]);
    if (packet[0] === JINGLE[0]) music.push([f.tick, "jingle", Buffer.from(packet).equals(JINGLE)]);
    return send(packet, ...rest);
  };
  h.QuestRuntime.startTranscript(api, f.player, TOCK, "Cabin Boy Colin", "after-the-corsair-curse-rimmington",
    (steps) => steps.find((step) => step.type === "choice").options[0].steps.filter((step) => step.type === "message"));
  const group = () => f.player.getPacketSender().getChatboxGroupId();
  for (let i = 0; i < 5 && !music.length; i++) h.tick(f);
  const box = music[0][0];
  assert.deepEqual(music, [[box, "song", SILENCE], [box, "jingle", true]]);
  let closed = null;
  for (let i = 0; i < 8; i++) { h.tick(f); if (closed === null && group() < 0) closed = f.tick; }
  assert.ok(f.player.getLocation().getX() < 2600, "at the cove");
  assert.equal(music.length, 3, JSON.stringify(music));
  assert.equal(music[2][0], closed, `as the box closes (${JSON.stringify(music)})`);
  assert.notEqual(music[2][2], SILENCE);
});
