// Run after `yarn build`: node --test tests/troll-romance-chat.test.cjs
// Troll Romance's chat animations as live sends them. The two lines the player only thinks have a still
// head (-1) in all five rsprox.com recordings (6a2e12566b9e46298af1fce846130f3c ticks 3183 and 3202); the
// "No." to Dunstan is in two (that one, ticks 3452-3462, and 8fa6a7185b82467daaa48024ce01b99b, 1497-1507).
// Real packets, dialogue, plugins, cache and map; what is checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");

const PLAYER_HEAD = (217 << 16) | 2;
const NPC_HEAD = (231 << 16) | 2;
/** Every animation a recorded head can have here, to read the sent one back from its packet. */
const ANIMATIONS = [-1, 554, 567, 568, 569, 588, 589, 590, 591, 610, 611, 612, 614];

before(async () => {
  h.key = "troll_romance";
  await h.setup([[2828, 10104], [2919, 3574]]);
});
after(() => h.teardown());

/** Plays a talk and returns [line, head animation] for each line shown. */
async function heads(t, { stage, npc, tile, picks }) {
  const f = h.actor(t, { stage, at: [tile[0], tile[1] - 1, tile[2]], done: ["death_plateau", "troll_stronghold"] });
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  let last = null;
  session.sendClientPacket = (packet) => {
    for (const uid of [PLAYER_HEAD, NPC_HEAD]) {
      const sent = ANIMATIONS.find((id) => encodeWidgetSetAnimation(uid, id).equals(Buffer.from(packet)));
      if (sent !== undefined) last = sent;
    }
    return send(packet);
  };
  const shown = [];
  const push = f.said.push.bind(f.said);
  f.said.push = (line) => { if (line.who !== "menu") shown.push([line.text, last]); return push(line); };
  await h.converse(f, () => h.talk(f, h.spawn(f, npc, tile)), picks);
  return new Map(shown);
}

test("the player's two thoughts about Aga have a still head, and the lines around them keep theirs", async (t) => {
  const said = await heads(t, {
    stage: 5, npc: h.core.NpcIdentifiers.AGA, tile: [2828, 10104, 1],
    picks: ["So... how's your... um... love life?", "Errr... I've got to go."],
  });
  assert.equal(said.get("(I can't believe I am asking a troll about her love life!!)"), -1);
  assert.equal(said.get("So... how's your... um... love life?"), 588);
  assert.equal(said.get("It grow somewhere in these mountains."), 567);
  assert.equal(said.get("(Maybe trolls DO have a romantic streak!)"), -1);
  assert.equal(said.get("And Arrg said he would get you the flower?"), 588);
});

test("saying No. to Dunstan has live's chat animations", async (t) => {
  const said = await heads(t, {
    stage: 15, npc: h.core.NpcIdentifiers.DUNSTAN, tile: [2919, 3574, 0],
    picks: ["Talk about a quest.", "I need a sled!!", "No."],
  });
  assert.equal(said.get("Haha, very funny! Aren't you a bit old for rolling around in the snow?"), 568);
  assert.equal(said.get("No."), 567);
  assert.equal(said.get("Hahahaha."), 567);
  assert.equal(said.get("No, I actually still like rolling around in the snow."), 588);
  assert.equal(said.get("Well, I guess some of us never grow up!"), 567);
  assert.equal(said.get("I need the sled to get to a certain location in the mountains."), 589);
});
