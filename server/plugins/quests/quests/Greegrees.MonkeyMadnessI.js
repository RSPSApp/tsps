/** Zooknock's paid tunnel exchanges. Wiki MM1/Quick guide and Transcript:Monkey Madness I.
 * Each item leaves the pack with its "You hand Zooknock ..." box and is held as a credit, as live takes it
 * (capture local 1003132). The spell spends the credits and its box shows the greegree, which enters the pack when the
 * talk is over: as his last line closes (rsprox.com c083e0bca0444119b7e065a14d8b64d3 ticks 7149 and 7223), or for the
 * first one on the landing after the cutscene (the same recording's tick 7065, 317dacf489ae4a2db13f59e894d3a491's 6673).
 * Ours: until then the offer owes it (`owed`, saved), and a player who left before that, however, or whose pack is full
 * gets it at the end of the next talk, which picks up at the box.
 * Initial scene progress survives interruption/login. Each new repeat exchange needs a confirmed request;
 * reopening an unfinished offer resumes that same request without a second charge.
 * "Bear with me human" starts Zooknock's casting (Spell.MonkeyMadnessI), for the first greegree and later ones alike.
 * Generated transcripts remain read-only.
 */
module.exports = function greegreeExchanges(api, { spell, stageOf, garkorAsked,
  talismanGiven, remainsGiven, startTranscript, chapterThree }) {
  const { ItemIdentifiers: I, NpcIdentifiers: N } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const STATE_ATTRIBUTE = "monkey-madness-i:greegree-exchange";
  const PAGE = "Monkey Madness I";
  const AFTER_BOTH = "chapter-2-creating-the-monkey-gree-gree-after-using-both-items-on-zooknock";
  const TALISMAN_FIRST = "chapter-2-creating-the-monkey-gree-gree-using-the-monkey-talisman-on-zooknock-first";
  const REMAINS_FIRST = "chapter-2-creating-the-monkey-gree-gree-using-the-monkey-remains-on-zooknock-first";
  const SPELL_LINE_START = "Bear with me human: I must now cast";
  const LAST_LINE_START = "Furthermore, you will not be able to attack";
  const HAND_BACK_STEP = "-wRWky", CUTSCENE_STEP = "hOYpYN";
  const INITIAL_STAGE = 7, CHAPTERS_STAGE = 8;
  const products = new Map([
    [I.MONKEY_BONES, I.KARAMJAN_MONKEY_GREEGREE],
    [I.MONKEY_CORPSE, I.KARAMJAN_MONKEY_GREEGREE],
    [I.SMALL_NINJA_MONKEY_BONES, I.NINJA_MONKEY_GREEGREE],
    [I.MEDIUM_NINJA_MONKEY_BONES, I.NINJA_MONKEY_GREEGREE_2],
    [I.GORILLA_BONES, I.GORILLA_GREEGREE],
    [I.BEARDED_GORILLA_BONES, I.BEARDED_GORILLA_GREEGREE],
    [I.SMALL_ZOMBIE_MONKEY_BONES, I.ZOMBIE_MONKEY_GREEGREE],
    [I.LARGE_ZOMBIE_MONKEY_BONES, I.ZOMBIE_MONKEY_GREEGREE_2],
    [I.MONKEY_SKULL, I.ANCIENT_GORILLA_GREEGREE],
  ]);
  api.persistAttribute(STATE_ATTRIBUTE, 0);

  function owns({ player, npcId }) {
    if (npcId !== N.ZOOKNOCK_3 || stageOf(player) < INITIAL_STAGE) return false;
    const request = { player, npcId, owned: false };
    api.emitCustomEvent("monkey-madness-ii:zooknock-ownership", request);
    return !request.owned;
  }
  /** Also his: the greegree he still owes, once Monkey Madness II has moved him to the Stronghold. */
  function ownsTalk(event) {
    return owns(event) || (event.npcId === N.ZOOKNOCK_4 && state(event.player)?.owed === true);
  }
  function state(player) {
    const value = player.getAttribute(STATE_ATTRIBUTE);
    if (value && typeof value === "object") return value;
    // Old saves recorded consumed initial handovers, but not their exact ordinary
    // remains id. Preserve these as credits, never mint/refund guessed items.
    if (stageOf(player) === INITIAL_STAGE
      && (player.getAttribute(talismanGiven) === true || player.getAttribute(remainsGiven) === true)) {
      const old = { initial: true, talisman: player.getAttribute(talismanGiven) === true,
        remains: player.getAttribute(remainsGiven) === true ? I.MONKEY_BONES : 0,
        talismanCredit: player.getAttribute(talismanGiven) === true,
        remainsCredit: player.getAttribute(remainsGiven) === true };
      save(player, old);
      player.setAttribute(talismanGiven, false);
      player.setAttribute(remainsGiven, false);
      return old;
    }
    return null;
  }
  /** What Zooknock holds towards the next greegree, for the journal: only read, so an old save is not moved over here. */
  function given(player) {
    const offer = player.getAttribute(STATE_ATTRIBUTE) || {};
    return {
      talisman: offer.talismanCredit === true || player.getAttribute(talismanGiven) === true,
      remains: offer.remainsCredit === true || player.getAttribute(remainsGiven) === true,
    };
  }
  function save(player, value) { player.setAttribute(STATE_ATTRIBUTE, value || 0); }
  function ready(player, offer) {
    const inv = player.getInventory();
    return offer?.talisman && products.has(offer.remains)
      && (offer.talismanCredit || inv.getAmount(I.MONKEY_TALISMAN) > 0)
      && (offer.remainsCredit || inv.getAmount(offer.remains) > 0);
  }
  /** The "You hand Zooknock ..." box that opens a one-item page. */
  function handBox(variant) {
    const step = loadTranscripts(api)?.[PAGE]?.variants?.[variant]?.[0];
    return step?.type === "message" ? [step] : [];
  }
  function play(event, variant, select) {
    return startTranscript(api, event.player, event.npcId, PAGE, variant, select, event.npc ?? event.target);
  }
  /** The talk's steps for this offer: from the box once the spell is cast, and only the first one has the cutscene that opens chapter 3. */
  function stepsFor(offer, steps) {
    const at = (id) => steps.findIndex((step) => step.id === id);
    return steps.slice(offer.committed ? at(HAND_BACK_STEP) : 0, offer.initial ? steps.length : at(CUTSCENE_STEP));
  }
  function completeScene(event) {
    const offer = state(event.player);
    return play(event, AFTER_BOTH, steps => stepsFor(offer, steps));
  }
  function talk(event) {
    if (!ownsTalk(event)) return false;
    const offer = state(event.player);
    if (offer?.committed || ready(event.player, offer)) {
      event.handled = true;
      completeScene(event);
      return true;
    }
    return false;
  }
  function item(event) {
    if (!owns(event)) return false;
    const { player, itemId } = event;
    const definition = api.core.ItemDefinition.forId(itemId);
    if (definition?.isNoted() && products.has(definition.getNoteId())) {
      event.handled = true;
      player.sendMessage("Zooknock needs unnoted monkey remains.");
      return true;
    }
    const isMaterial = products.has(itemId) || itemId === I.MONKEY_TALISMAN;
    if (!isMaterial) return false;
    event.handled = true;
    let offer = state(player);
    if (offer?.committed) { completeScene(event); return true; }
    if (stageOf(player) === INITIAL_STAGE && !garkorAsked(player)) {
      player.sendMessage("Zooknock is busy working on his tunnel.");
      return true;
    }
    if (!offer && stageOf(player) >= CHAPTERS_STAGE) {
      player.sendMessage("Ask Zooknock to make another monkey talisman first.");
      return true;
    }
    offer = { ...(offer ?? { initial: true }) };
    if (offer.initial && products.has(itemId) && products.get(itemId) !== I.KARAMJAN_MONKEY_GREEGREE) {
      player.sendMessage("For your first greegree, bring ordinary monkey bones or a monkey corpse.");
      return true;
    }
    if (player.getInventory().getAmount(itemId) < 1) return true;
    if (itemId === I.MONKEY_TALISMAN) offer.talisman = true;
    else if (!offer.remainsCredit) offer.remains = itemId;
    save(player, offer);
    const first = itemId === I.MONKEY_TALISMAN ? TALISMAN_FIRST : REMAINS_FIRST;
    if (!ready(player, offer)) {
      play(event, first);
      return true;
    }
    // The second item is handed over with its own box too, before his praise and the spell (capture local 1003132,
    // tick 6541): the Wiki's both-items page opens at the praise.
    const handed = handBox(first);
    play(event, AFTER_BOTH, steps => [...handed, ...stepsFor(offer, steps)]);
    return true;
  }
  /** The handed-over items an offer still holds: they left the pack, so a new request keeps them. */
  function credits(offer) {
    if (!offer) return null;
    const kept = {};
    if (offer.talismanCredit) Object.assign(kept, { talisman: true, talismanCredit: true });
    if (offer.remainsCredit) Object.assign(kept, { remains: offer.remains, remainsCredit: true });
    return Object.keys(kept).length ? kept : null;
  }
  function choice(event) {
    if (!owns(event)) return;
    if (event.option === "Can you make another monkey talisman?" || event.option === "No") {
      const offer = state(event.player);
      if (!offer?.committed) save(event.player, offer && credits(offer) ? { ...credits(offer), initial: offer.initial } : null);
    }
  }
  function line(event) {
    if (!ownsTalk(event)) return;
    if (event.text.startsWith(LAST_LINE_START)) {
      const offer = state(event.player);
      if (offer?.owed && !offer.initial) event.after = () => handBack(event.player);
      return;
    }
    if (event.text.startsWith(SPELL_LINE_START)) {
      event.pauseTicks = spell.ticks;
      const earlier = event.after;
      event.after = () => {
        earlier?.();
        spell.begin(event.player, event.npc, makeGreegree);
      };
    }
    if (stageOf(event.player) < CHAPTERS_STAGE) return;
    if (event.text === "Very well. Bring me the required materials again and I will prepare for you another one.") {
      event.after = () => { if (owns(event)) save(event.player, { ...(credits(state(event.player)) ?? {}), initial: false }); };
    }
  }
  function action(event) {
    const { player, stepId } = event;
    if (!["RiFs2s", "uDWMj-", HAND_BACK_STEP, CUTSCENE_STEP].includes(stepId) || !ownsTalk(event)) return false;
    event.handled = true;
    const offer = state(player);
    const items = stepId === HAND_BACK_STEP ? spell.justGiven(player) : null;
    if (items) { event.box = { items }; return true; }
    if (!offer) { event.end = true; return true; }
    if (stepId === "RiFs2s" || stepId === "uDWMj-") {
      // Each item leaves the pack as it is handed over, with its box (capture local 1003132, ticks 6525 and 6541):
      // from then on it is a credit the spell uses.
      const talisman = stepId === "RiFs2s";
      const itemId = talisman ? I.MONKEY_TALISMAN : offer.remains;
      const credit = talisman ? "talismanCredit" : "remainsCredit";
      if (!offer.committed && !offer[credit] && player.getInventory().getAmount(itemId) > 0) {
        player.getInventory().deleteNumber(itemId, 1);
        save(player, { ...offer, [credit]: true });
      }
      event.box = { items: [itemId] };
      return true;
    }
    if (stepId === CUTSCENE_STEP) {
      // Cut off by a logout it plays again: the exchange stays committed until the curtain falls.
      chapterThree(event, () => handBack(player));
      return true;
    }
    if (offer.committed) { // the talk is picked up again, without charging or granting twice
      event.box = { items: [products.get(offer.remains)] };
      return true;
    }
    player.sendMessage(ready(player, offer) ? "You need a free inventory slot for the greegree."
      : "You need the offered monkey remains and a monkey talisman in your inventory.");
    event.end = true;
    return true;
  }
  /**
   * The spell for an offer whose two items are there: spends them and returns the greegree its box shows, or null.
   * A player who is logging out keeps the offer as it was, and sees the spell at the next talk.
   */
  function makeGreegree(player, leaving) {
    const offer = state(player);
    if (leaving || offer?.committed || !ready(player, offer)) return null;
    const inv = player.getInventory();
    const slotsFreed = Number(!offer.talismanCredit) + Number(!offer.remainsCredit);
    if (inv.getFreeSlots() + slotsFreed < 1) return null;
    // Synchronous, checked transaction: both inputs are present (or previously
    // consumed legacy credits), and their removal guarantees room for one output.
    if (!offer.talismanCredit) inv.deleteNumber(I.MONKEY_TALISMAN, 1);
    if (!offer.remainsCredit) inv.deleteNumber(offer.remains, 1);
    save(player, { ...offer, committed: true, owed: true });
    return [products.get(offer.remains)];
  }
  /** The end of the talk: the owed greegree enters the pack and the offer is over. Without the room it stays owed. */
  function handBack(player) {
    const offer = state(player);
    // A save from before `owed` has its greegree already: only the first one's scene was left to play.
    if (offer?.owed) {
      const full = player.getInventory().getFreeSlots() < 1;
      if (full || player.getHitpoints() <= 0) {
        if (full) player.sendMessage("You need a free inventory slot for the greegree.");
        save(player, { ...offer, initial: false });
        return;
      }
      player.getInventory().adds(products.get(offer.remains), 1);
    }
    save(player, null);
  }
  return { owns, talk, item, choice, line, action, given };
};
