// Run after `yarn build`: node --test tests/death-plateau-scroll.test.cjs
// Death Plateau's completion scroll as live sends it: rsprox.com 3fcb0403010546d3b54fd899e04a13cc tick 3867,
// 8fd9be94da2142159ab9018bb7c331c7 tick 25427, 105a3ef2f012432689795ce221c7ac21 tick 11406,
// dd5606754e6e443e95fc6a6ff5bd0e10 tick 6412 and 617bcca175814499a883d0959ff2959c tick 3592. Real packets, dialogue,
// plugins, cache and map; what is checked is the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const DENULTH = [2898, 3529, 0];
const SCROLL = 153;
const uid = (child) => (SCROLL << 16) | child;
const MODEL = uid(5), FIRST_REWARD = 9;
let I;

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2898, 3528]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

test("Denulth's last line opens the scroll with live's words, claws and jingle", async (t) => {
  const f = h.actor(t, { stage: 78, items: [I.SECRET_WAY_MAP, I.COMBINATION], at: [2898, 3528, 0], done: [] });
  const session = f.player.getSession();
  const packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const sent = (packet) => packets.filter((entry) => entry.equals(packet)).length;
  /** The packets that carry `text`, each naming the component it goes to. */
  const carries = (text, component) => {
    const id = Buffer.alloc(4);
    id.writeUInt32BE(component);
    return packets.filter((entry) => entry.includes(Buffer.from(text)) && entry.includes(id)).length;
  };

  const denulth = h.spawn(f, h.core.NpcIdentifiers.DENULTH, DENULTH);
  const attack = f.player.getSkillManager().getExperience(h.core.Skill.ATTACK);
  const lines = await h.converse(f, () => h.talk(f, denulth));
  assert.equal(lines.at(-1), "Denulth: You are now an honorary member of the Imperial Guard!");
  assert.equal(h.stage(f), 80);
  assert.equal(f.player.getInterfaceId(), SCROLL, "the scroll is up");
  assert.equal(sent(encodeWidgetSetItem(MODEL, I.STEEL_CLAWS, 400)), 1, "the steel claws at zoom 400");
  assert.equal(sent(encodeWidgetSetPosition(MODEL, 78, 128)), 1, "placed at 78,128");
  ["1 Quest Point", "3,000 Attack XP", "Some Steel Claws", "Ability to make Claws"].forEach((text, index) => {
    assert.equal(carries(text, uid(FIRST_REWARD + index)), 1, `${text} on reward line ${index + 1}`);
  });
  assert.equal(sent(encodePlayJingle(152, 6325)), 1, "jingle 152");
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.ATTACK) - attack, 3000);
  assert.equal(f.player.getInventory().getAmount(I.STEEL_CLAWS), 1);
});
