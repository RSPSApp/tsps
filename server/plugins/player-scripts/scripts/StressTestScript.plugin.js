"use strict";

// Player script: load for the player-update code. A bot in a PvP kit that now and then steps about
// near where it logged in, says something and plays an emote; nothing else. The server's
// `--stressTest[=count]` flag logs `count` of them in at the Grand Exchange (PlayerScripts.plugin).

const { kitAccountSetup } = require("./pvp/PvpLoadoutPolicy.PlayerScripts");

const LINES = [
  "Anyone want to fight?", "Good luck!", "Nice gear.", "Selling loot!", "Buying supplies.",
  "What are you training?", "Anyone doing Castle Wars?", "That was close.", "Need food.", "Back in a minute.",
];
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

const stressTest = {
  id: "stress_test",
  name: "Stress test",
  description: "Load-tests player updates: steps about near where it logged in, chats and emotes now and then.",
  params: {
    radius: { type: "number", label: "How far it wanders from where it logged in", default: 12, min: 1, max: 50 },
  },
  setup: () => kitAccountSetup(null),
  progress: () => true,
  onStart(ctx) {
    const at = ctx.sdk.getPlayer();
    const now = ctx.sdk.tick();
    ctx.stress = { home: { x: at.x, y: at.y }, chatAt: now + between(14, 40), emoteAt: now + between(20, 60) };
  },
  tick(ctx) {
    const { sdk, params } = ctx;
    const { home } = ctx.stress;
    const now = sdk.tick();
    if (Math.random() < 0.03) {
      const me = sdk.getPlayer();
      const step = (from, centre) => Math.max(centre - params.radius, Math.min(centre + params.radius, from + between(-1, 1)));
      sdk.sendWalk(step(me.x, home.x), step(me.y, home.y), false);
    }
    if (now >= ctx.stress.chatAt) {
      sdk.say(LINES[between(0, LINES.length - 1)]);
      ctx.stress.chatAt = now + between(14, 40);
    }
    if (now >= ctx.stress.emoteAt) {
      sdk.sendEmote(between(0, 9));
      ctx.stress.emoteAt = now + between(20, 60);
    }
  },
};

module.exports = {
  name: "StressTestScript",
  description: "Player script: bots that load-test player updates.",
  script: stressTest,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(stressTest));
  },
};
