"use strict";

// Player script: a companion. It follows one player (`owner`), joins its owner's fights in a
// multi-combat area, eats when hurt, walks back to its owner when it falls behind (a teleport),
// and logs out once it has died or its owner has been gone a minute. `::bot recruit` logs one in
// beside you in a PvP kit (kitAccountSetup).

const { kitAccountSetup } = require("./pvp/PvpLoadoutPolicy.BotScripts");

const OWNER_GONE_TICKS = 100; // a minute
const CATCH_UP_TILES = 12;

const ownerOf = (sdk, params) => sdk.server.player(params.owner);

/** The NPC or player its owner fights (its target, else its attacker), when the bot may join in. */
function ownersFoe(sdk, params) {
  const S = sdk.server;
  const me = S.self();
  const owner = ownerOf(sdk, params);
  if (!params.assist || !owner || !S.inMulti(owner) || !S.inMulti(me)) return null;
  const foe = S.target(owner) ?? S.attacker(owner);
  if (!foe || S.name(foe) === S.name(me)) return null;
  const index = S.index(foe);
  if (S.isPlayer(foe)) return sdk.getNearbyPlayers().find((player) => player.index === index) ?? null;
  return sdk.getNearbyNpc(index);
}

const tasks = [
  {
    // Its death is seen as no hitpoints; once it is back on its feet it logs out.
    name: "died",
    when: ({ sdk, state }) => state.died || sdk.getPlayer().hitpoints <= 0,
    async run({ sdk, state }) {
      state.died = true;
      if (sdk.getPlayer().hitpoints > 0 && !sdk.getPlayer().inCombat) sdk.logout();
      await sdk.waitForTicks(2);
    },
  },
  {
    name: "owner gone",
    when: ({ sdk, params }) => !ownerOf(sdk, params),
    async run({ sdk, state, log }) {
      state.goneSince ??= sdk.tick();
      if (sdk.tick() - state.goneSince >= OWNER_GONE_TICKS) {
        log("Its owner has gone");
        return "stop";
      }
      await sdk.waitForTicks(5);
      return undefined;
    },
  },
  {
    name: "eat",
    when: ({ sdk, params }) => sdk.getPlayer().hitpoints * 100 < sdk.getPlayer().maxHitpoints * params.eatAt,
    async run({ sdk, actions }) {
      const food = sdk.getInventory().find((item) => (item.options ?? []).includes("Eat"));
      if (food) await actions.eatFood(food.name);
      else await sdk.waitForTicks(2);
    },
  },
  {
    name: "assist",
    when: ({ sdk, params }) => !!ownersFoe(sdk, params),
    async run({ sdk, actions, params }) {
      const foe = ownersFoe(sdk, params);
      if (foe && sdk.getPlayer().targetIndex !== foe.index) await actions.attack(foe);
      await sdk.waitForTicks(2);
    },
  },
  {
    name: "catch up",
    when: ({ sdk, params }) => {
      const owner = ownerOf(sdk, params);
      const at = owner && sdk.server.location(owner);
      const me = sdk.getPlayer();
      return !!at && (at.z !== me.z || Math.max(Math.abs(at.x - me.x), Math.abs(at.y - me.y)) > CATCH_UP_TILES);
    },
    async run({ sdk, actions, params }) {
      const at = sdk.server.location(ownerOf(sdk, params));
      await actions.walkTo(at.x, at.y, 2, { z: at.z, timeoutTicks: 100 });
    },
  },
  {
    name: "follow",
    when: () => true,
    async run({ sdk, params, state }) {
      state.goneSince = null;
      const owner = sdk.getNearbyPlayers().find((player) => player.name?.toLowerCase() === params.owner.toLowerCase());
      if (owner && sdk.server.name(sdk.server.following(sdk.server.self())) !== owner.name) sdk.sendInteractPlayer(owner.index, "Follow");
      await sdk.waitForTicks(3);
    },
  },
];

const followPlayer = {
  id: "follow_player",
  group: "world",
  name: "Follow a player",
  description: "A companion: follows its owner, joins its owner's fights in multi-combat, eats when hurt, and logs out once it dies or its owner has been gone a minute.",
  params: {
    owner: { type: "string", label: "The player it follows" },
    assist: { type: "boolean", label: "Join its owner's fights (multi-combat)", default: true },
    eatAt: { type: "number", label: "Eat below this percent of hitpoints", default: 50, min: 10, max: 90 },
    kit: { type: "string", label: "PvP kit it logs in with (a kit id; empty draws one; none for no kit)" },
  },
  // A deployed companion logs in with a PvP kit's levels and gear.
  setup: (params) => (params.kit === "none" ? {} : kitAccountSetup(params.kit || null)),
  progress: () => true,
  tasks,
};

module.exports = {
  name: "FollowPlayerScript",
  description: "Player script: a companion that follows a player and fights beside them.",
  script: followPlayer,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(followPlayer));
  },
};
