/**
 * The Fremennik Trials: chat heads of the player's short lines that other pages share, or that the player says
 * with another head to someone else. plugins/quests/data/chathead-animations.json is keyed by the words alone, so
 * these are set here, by who is spoken to. Ticks are rsprox.com recordings' (docs/quests/fremennik-trials/README.md).
 */
module.exports = function attachFremennikTrialsPlayerHeads(api, ctx) {
  const { NPC, PAGE } = ctx;
  const CHATQUIZ1 = 554, CHATHAP1 = 567, CHATNEU1 = 588;

  const HEADS = [
    // 1ceb8397 t1751-1774, b1a6e22d t1912-1937
    [NPC.MANNI, { "Hello there!": CHATHAP1, "Great!": CHATHAP1, "And what's that?": CHATQUIZ1 }],
    // b1a6e22d t3115, 0a959fc5 t992
    [NPC.SIGMUND, { "Hello there!": CHATNEU1 }],
    // b1a6e22d t738, t1278
    [NPC.LALLI, { "Not just yet...": CHATNEU1, "Hello there.": CHATNEU1 }],
    // b1a6e22d t2227
    [new Set([NPC.POISON_SALESMAN]), { "I see...": CHATNEU1 }],
    // b4d3a501 t4946, c79d4cad t11697
    [NPC.OLAF, { "Anything else?": CHATQUIZ1 }],
  ];

  function playerHead(event) {
    if (event.playing && event.playing.page !== PAGE) return;
    const spoken = event.step?.player;
    const head = HEADS.find(([npcs]) => npcs.has(event.npcId))?.[1][spoken];
    if (head !== undefined) event.expression = head;
  }

  ctx.line(playerHead);
};
