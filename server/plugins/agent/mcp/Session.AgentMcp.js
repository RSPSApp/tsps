// Logging players in and out without a client.
module.exports = function registerSessionTools(ctx) {
  const { core, tool, z, player, find, send, status, sleepTicks } = ctx;
  const { World } = core;

  tool(
    "login",
    "Log a player in with no client attached, through the normal login (a new name creates the account with this password). They stay online until logout; drive them with the other tools. A new account's first-login screens (the Set display name screen, the character designer, Tutorial Island, the Ironman setup, an unstarted league tutorial, and optional account setup) are skipped unless onboarding is \"show\": they hold every world click until answered.",
    {
      username: z.string().min(1).max(12),
      password: z.string().min(1).max(64),
      onboarding: z.enum(["skip", "show"]).default("skip")
        .describe("skip: login name kept as the display name/default look/no Ironman setup; an unstarted Tutorial Island ends at the world spawn with no starter kit; skip only a league tutorial at initial stage 0 without rewards or unlocks; defer optional account setup; progressed tutorials and other UI remain; show: retain onboarding"),
      setup: z.union([z.record(z.any()), z.array(z.record(z.any()))]).optional()
        .describe("An account setup applied once logged in (the shared account setup format, as bot_plan op run's setup: an object or a list of them): location, skills, items, worn items, bank, quests, varbits, attributes ..."),
    },
    async ({ username, password, onboarding, setup }) => {
      const { player: p, error } = await core.connectHeadlessClient(username, password);
      if (!p) throw new Error(error);
      await sleepTicks(1);
      core.PluginManager.emitCustomEvent("agent-mcp:normal-player", { player: p });
      // "account:skip-onboarding" { player }: the first-login screens step aside (DisplayName, MakeOverMage, Tutorial Island, Ironman).
      if (onboarding === "skip") {
        const before = p.getLocation().clone();
        core.PluginManager.emitCustomEvent("account:skip-onboarding", { player: p });
        // Taken off Tutorial Island: the move is placed on the next tick, and a walk sent before it is dropped.
        if (!p.getLocation().equals(before)) await sleepTicks(1);
      }
      let applied;
      if (setup) {
        // The shared account setup (plugins/accounts/setup), the same one ::commands and sdk.admin.setup use:
        // no bot host or plan involved, this is a plain player.
        const { planSetup, applySetup, describeSetup } = require("../../accounts/setup/Setup.AccountSetup");
        const plans = (Array.isArray(setup) ? setup : [setup]).map((each) => planSetup(each, core));
        for (const plan of plans) applySetup(p, plan, core);
        applied = plans.map(describeSetup).join("; ");
        if ([].concat(setup).some((each) => each.location)) await sleepTicks(1);
      }
      // What to tell the person: they can watch and steer this player from their own client, once it is free.
      const watch = `Tell the person: "${p.getUsername()}" / password "${password}". To watch or steer it in your own client, `
        + "logout it first (one login per account), then they log in and you keep driving the same name without login.";
      return { username: p.getUsername(), ...(applied ? { applied } : {}), ...status(find(p.getUsername())), watch };
    }
  );

  tool(
    "logout",
    "Log a player out as if they clicked the logout button; returns the refusal message if they can't leave yet.",
    { player },
    async ({ player: username }) => {
      send(find(username), { type: "logout" });
      await sleepTicks(2);
      const p = World.getPlayerByName(username);
      return p ? { loggedOut: false, ...status(p) } : { loggedOut: true };
    }
  );

  tool(
    "disconnect",
    "Drop a player's connection without logging out, as a closed tab or lost connection does. A player hit in the last 10 seconds stays in the world (and can still be attacked) until combat ends or 60 seconds pass.",
    { player },
    async ({ player: username }) => {
      find(username).getSession().getChannel().close();
      await sleepTicks(2);
      const p = World.getPlayerByName(username);
      return p ? { inWorld: true, ...status(p) } : { inWorld: false };
    }
  );
};
