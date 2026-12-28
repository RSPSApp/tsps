/**
 * Shades of Mort'ton: who is afflicted and who is cured, for Razmire, Ulsquire and the other villagers.
 *
 * Recorded (local 1003264, 1002826, 1002237; rsprox 227/01846), of Razmire and Ulsquire:
 * - A dose of serum 207 cures him for that player, 201 ticks long (t160-t361, t400-t601, t922-t1123), and he starts
 *   talking at once. The end waits while a box or menu is open (t726-t930). Logging out ends it too (1002826 t10995).
 * - There is one of him for everybody: he looks as the last player to talk to him left him. A player who hasn't cured him
 *   gets nonsense and leaves him afflicted, whatever he looked like (t717, t917, t1201); one who has turns him back (t757).
 * - Varp 340 keeps both, per player: cured now (bit 3, bit 1) and ever cured (bit 2, bit 0), sent in that order.
 * - Serum 208 cures him for good: his thanks, and as they are continued the dose goes, bit 6 or 5 is set and he pays
 *   (t1207-t1212, t1241-t1245). Each of them pays: 180 to 213 coins in ten recorded payments; the Wiki has 180-220.
 *
 * The other villagers (rsprox 231/03088 t3515-t3520): the dose goes and they are cured, a line of thanks, and as it is
 * continued a box with the reward. The rewards' odds are the Wiki's (Mort'ton local).
 *
 * Ours: a villager also pays when his thanks are cut short. How long Razmire or Ulsquire keeps looking cured with nobody talking to him, and how long a villager stays cured, are not known.
 * Before the player has made a serum of their own he complains it isn't fresh (Wiki) and is afflicted again. Serum 207 on
 * one already cured for good gets the Wiki's answer to more serum 208, and is kept.
 */
const CURED_TICKS = 201;
const LOOKS_CURED_TICKS = 300;
const VILLAGER_CURED_TICKS = 100;
const POUR_SOUND = 1772; // oil_pour
const BABBLE_EXPRESSION = 571; // chatshock1
const OWED_ATTRIBUTE = "shades-of-mortton:villager-owes"; // saved: the dose is spent
const WORDS = ["ughugh", "knows'is", "nots", "pirsl", "wot's", "zurgle", "gurghl", "mee's", "seysyi", "sfriess", "says"];

function createCure(api, { stage, setMulti, STAGE_READ_DIARY, STAGE_MADE_SERUM, attributes }) {
  const { Item, ItemIdentifiers: I, NpcIdentifiers: N, CountdownTask, DialogueChainBuilder, NpcDialogue, TaskManager } = api.core;
  const { giveReward } = require("../QuestRuntime");

  const RAZMIRE = {
    name: "Razmire Keelgan", afflictedName: "Afflicted(Razmire)", cured: N.RAZMIRE_KEELGAN, afflicted: N.AFFLICTED_RAZMIRE_,
    met: attributes.metRazmire, now: attributes.curedRazmire, perm: attributes.permRazmire,
    stale: "The serum works...but it's not too fresh, make some yourself and then it might work for longer.",
    pays: (coins) => `Razmire gives you ${coins} gold coins`, // no full stop on live
  };
  const ULSQUIRE = {
    name: "Ulsquire Shauncy", afflictedName: "Afflicted(Ulsquire)", cured: N.ULSQUIRE_SHAUNCY, afflicted: N.AFFLICTED_ULSQUIRE_,
    met: attributes.metUlsquire, now: attributes.curedUlsquire, perm: attributes.permUlsquire,
    stale: "The serum it works...but it's not too fresh, make some yourself and then it might work for longer.",
    pays: (coins) => `Ulsquire gives you ${coins} gold coins.`,
  };
  const PEOPLE = [RAZMIRE, ULSQUIRE];
  const personOf = (npcId) => PEOPLE.find((person) => person.cured === npcId || person.afflicted === npcId);
  const VILLAGERS = new Map([
    [N.AFFLICTED, N.MORTTON_LOCAL], [N.AFFLICTED_2, N.MORTTON_LOCAL_2], [N.AFFLICTED_3, N.MORTTON_LOCAL_3], [N.AFFLICTED_4, N.MORTTON_LOCAL_4],
  ]);

  /** Dose -> what is left of the vial. */
  const chain = (ids) => ids.map((id, i) => [id, ids[i + 1] ?? I.VIAL]);
  const SERUM_207 = new Map(chain([I.SERUM_207_4_, I.SERUM_207_3_, I.SERUM_207_2_, I.SERUM_207_1_]));
  const SERUM_208 = new Map(chain([I.SERUM_208_4_, I.SERUM_208_3_, I.SERUM_208_2_, I.SERUM_208_1_]));

  /** [weight, item, least, most, what the box calls it]. Wiki: of 256 for serum 207 and of 128 for serum 208. */
  const REWARDS_207 = [
    [59, I.COINS, 10, 20, "some coins"], [26, I.SWAMP_PASTE, 1, 20, "some swamp paste"],
    [20, I.OLIVE_OIL_1_, 1, 3, "some olive oil"], [15, I.OLIVE_OIL_2_, 1, 3, "some olive oil"],
    [8, I.OLIVE_OIL_3_, 1, 1, "some olive oil"], [11, I.OLIVE_OIL_4_, 1, 1, "some olive oil"],
    [30, I.VIAL_OF_WATER, 1, 3, "some vials of water"], [40, I.LOGS, 1, 5, "some logs"],
    [34, I.GRIMY_TARROMIN, 1, 3, "some tarromin"], [3, I.HAMMER, 1, 1, "a hammer"], [10, I.VIAL, 1, 3, "some vials"],
  ];
  const REWARDS_208 = [
    [30, I.COINS, 30, 40, "some coins"], [16, I.GRIMY_TARROMIN, 2, 5, "some tarromin"],
    [14, I.LIMESTONE_BRICK, 1, 5, "some limestone bricks"], [14, I.SWAMP_PASTE, 10, 35, "some swamp paste"],
    [10, I.OLIVE_OIL_1_, 2, 5, "some olive oil"], [7, I.OLIVE_OIL_2_, 2, 5, "some olive oil"],
    [4, I.OLIVE_OIL_3_, 1, 3, "some olive oil"], [5, I.OLIVE_OIL_4_, 1, 3, "some olive oil"], [5, I.LOGS, 1, 5, "some logs"],
    [4, I.BRONZE_KEY_RED, 1, 1, "a key"], [3, I.BRONZE_KEY_CRIMSON, 1, 1, "a key"], [3, I.BRONZE_KEY_BROWN, 1, 1, "a key"],
    [4, I.OAK_LOGS, 1, 5, "some oak logs"], [2, I.LEAN_SNAIL, 1, 3, "some snails"],
    [3, I.THIN_SNAIL, 1, 3, "some snails"], // the Wiki has only "uncommon": what the other weights leave of 128
    [1, I.FAT_SNAIL, 1, 3, "some snails"], [2, I.WILLOW_LOGS, 1, 5, "some willow logs"], [1, I.MAPLE_LOGS, 1, 5, "some maple logs"],
  ];

  const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
  function rollReward(rewards) {
    let left = Math.random() * rewards.reduce((sum, [weight]) => sum + weight, 0);
    return rewards.find(([weight]) => (left -= weight) < 0) ?? rewards[0];
  }

  // ---------------------------------------------------------------------------
  // What he looks like, to everyone
  // ---------------------------------------------------------------------------

  const looks = new WeakMap();

  /** The NPC as `formId` for `ticks`, unless something newer changes it first. */
  function lookLike(npc, formId, ticks) {
    if (!npc?.setNpcTransformationId) return;
    const token = {};
    looks.set(npc, token);
    npc.setNpcTransformationId(formId);
    TaskManager.submit(new CountdownTask(null, ticks, () => {
      if (looks.get(npc) === token) lookAfflicted(npc);
    }));
  }

  function lookAfflicted(npc) {
    if (!npc?.setNpcTransformationId) return;
    looks.delete(npc);
    npc.setNpcTransformationId(-1);
  }

  const lookCured = (npc, person) => lookLike(npc, person.cured, LOOKS_CURED_TICKS);

  // ---------------------------------------------------------------------------
  // What he is to one player
  // ---------------------------------------------------------------------------

  const isCured = (player, person) => player.getAttribute(person.perm) === true || Boolean(player.getAttribute(person.now));

  /** True the first time this player cures him. */
  function cureForNow(player, person) {
    const first = !player.getAttribute(person.met);
    const token = {};
    player.setAttribute(person.now, token);
    setMulti(player);
    if (first) {
      player.setAttribute(person.met, "cured");
      setMulti(player);
    }
    endLater(player, person, token, CURED_TICKS);
    return first;
  }

  function endLater(player, person, token, ticks) {
    TaskManager.submit(new CountdownTask(null, ticks, () => {
      if (player.getAttribute(person.now) !== token) return;
      if (player.hasBlockingInterface?.() === true) return endLater(player, person, token, 1);
      player.setAttribute(person.now, null);
      setMulti(player);
    }));
  }

  /** A new session: only a permanent cure is left. A villager still owes after a crash; a logout has settled it. */
  function login(player) {
    for (const person of PEOPLE) player.setAttribute(person.now, null);
    const paid = settle(player);
    if (paid) player.sendMessage(paid.text);
  }

  function babble(player, npc, person) {
    lookAfflicted(npc);
    const words = Array.from({ length: between(1, 6) }, () => WORDS[between(0, WORDS.length - 1)]);
    const line = (index, text) => new NpcDialogue(index, person.afflicted, text, person.afflictedName, BABBLE_EXPRESSION);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(line(0, `${words.join(" ")} `))
      .add(line(1, "<col=0000ff>~ This person doesn't make any sense at all. ~")));
  }

  // ---------------------------------------------------------------------------
  // Serum
  // ---------------------------------------------------------------------------

  /** One dose out of the vial in `usedSlot`, or, moved while he talked, out of one like it. */
  function takeDose(player, doses, itemId, usedSlot) {
    const inventory = player.getInventory();
    const slot = inventory.forSlot(usedSlot)?.getId?.() === itemId ? usedSlot : inventory.getSlotForItemId(itemId);
    if (slot < 0) return false;
    inventory.setItem(slot, new Item(doses.get(itemId), 1));
    inventory.refreshItems();
    return true;
  }

  const pour = (player) => player.getPacketSender().sendSound(POUR_SOUND, 1, 0);

  /** `talk`: the conversations (Talk.ShadesOfMortton.js). */
  function useSerum(event, talk) {
    const { player, npcId, itemId, slot, target: npc } = event;
    const permanent = SERUM_208.has(itemId);
    const doses = permanent ? SERUM_208 : SERUM_207;
    if (!doses.has(itemId)) return;
    const person = personOf(npcId);
    if (!person && (!VILLAGERS.has(npcId) || stage(player) < STAGE_READ_DIARY)) return;
    event.handled = true;
    if (!person) return cureVillager(event, talk, doses, permanent);
    if (player.getAttribute(person.perm) === true) {
      lookCured(npc, person);
      talk.alreadyPermanent(player, npc, person);
      return;
    }
    if (permanent) {
      lookCured(npc, person);
      pour(player);
      talk.thankForPermanent(player, npc, person, () => {
        if (player.getAttribute(person.perm) === true || !takeDose(player, doses, itemId, slot)) return null;
        player.setAttribute(person.perm, true);
        setMulti(player);
        const coins = between(180, 220);
        giveReward(player, I.COINS, coins);
        return person.pays(coins);
      });
      return;
    }
    if (!takeDose(player, doses, itemId, slot)) return;
    pour(player);
    if (stage(player) < STAGE_MADE_SERUM) {
      lookCured(npc, person);
      talk.notFresh(player, npc, person, () => babble(player, npc, person));
      return;
    }
    lookCured(npc, person);
    talk.talk(player, npc, person, { first: cureForNow(player, person) });
  }

  function cureVillager({ player, npcId, itemId, slot, target: npc }, talk, doses, permanent) {
    if (!takeDose(player, doses, itemId, slot)) return;
    npc?.getCombat?.()?.reset?.();
    lookLike(npc, VILLAGERS.get(npcId), VILLAGER_CURED_TICKS);
    settle(player); // an earlier villager's, if his thanks were cut short
    const owed = { permanent };
    player.setAttribute(OWED_ATTRIBUTE, owed);
    talk.villagerThanks(player, npc, VILLAGERS.get(npcId), permanent, () => (owedTo(player, owed) ? settle(player) : null));
    payWhenClosed(player, owed);
  }

  const owedTo = (player, owed) => player.getAttribute(OWED_ATTRIBUTE) === owed;

  /** Gives what a cured villager still owes: { item, text } for its box, or null. */
  function settle(player) {
    const owed = player.getAttribute(OWED_ATTRIBUTE);
    if (!owed) return null;
    player.setAttribute(OWED_ATTRIBUTE, null);
    const [, item, least, most, called] = rollReward(owed.permanent ? REWARDS_208 : REWARDS_207);
    giveReward(player, item, between(least, most));
    return { item, text: `The local gives you ${called}.` };
  }

  /** The dose is spent, so thanks cut short (an attack, a step, another click) still pay, with the box's words in chat. */
  function payWhenClosed(player, owed) {
    TaskManager.submit(new CountdownTask(null, 1, () => {
      if (!owedTo(player, owed)) return;
      if (player.getDialogueManager().isActive()) return payWhenClosed(player, owed);
      player.sendMessage(settle(player).text);
    }));
  }

  return { PEOPLE, RAZMIRE, ULSQUIRE, babble, isCured, login, logout: settle, lookCured, personOf, useSerum };
}

module.exports = { OWED_ATTRIBUTE, createCure };
