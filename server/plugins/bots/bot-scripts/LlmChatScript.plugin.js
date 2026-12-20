"use strict";

// Bot script: answer what players nearby say, with a model. It reads public chat as a client shows it, asks the model for one line
// (sdk.llm.ask, with the lines handed in as data) and says it. The model comes from its plan's grant (the row's
// `brain`); with no grant, no provider or a spent budget the bot stands and says nothing. A player can do all of it: read chat, type.

const llmChat = {
  id: "llm_chat",
  name: "Chat with a model",
  description: "Stands where it is and answers what players nearby say in public chat, one short line at a time, through the model its plan grants. Silent without one.",
  style: "run",
  params: {
    persona: { type: "string", label: "Who it is (blank: the plan's persona)", default: "" },
    pause: { type: "number", label: "Seconds between looks at the chat", default: 3, min: 1, max: 60 },
  },
  // Standing and listening is what it is for: never a stall.
  progress: () => true,
  async run(ctx) {
    const S = ctx.sdk;
    if (!S.llm) {
      ctx.log?.("llm_chat: this run has no sdk.llm (a draft, or not a saved script); standing by");
      for (;;) await S.client.actions.waitForTicks(100);
    }
    const me = String(S.client.read.getPlayer()?.name ?? "").toLowerCase();
    let seen = Math.max(0, ...S.client.read.getChat({ types: ["public"], limit: 1 }).map((line) => line.serial));
    const ticks = Math.max(1, Math.round((ctx.params.pause * 1000) / 600));
    for (;;) {
      await S.client.actions.waitForTicks(ticks);
      const heard = S.client.read.getChat({ types: ["public"], limit: 10 }).filter((line) => line.serial > seen && line.from && String(line.from).toLowerCase() !== me);
      if (!heard.length) continue;
      seen = heard[heard.length - 1].serial; // answered or not, these lines are used up: a failed ask does not retry them forever
      const answer = await S.llm.ask("Players near you just said this. Reply in character with one short chat line, or with nothing to stay silent.", {
        context: heard.map((line) => ({ from: String(line.from).slice(0, 12), said: String(line.text).slice(0, 120) })),
        ...(ctx.params.persona ? { persona: ctx.params.persona } : {}),
      });
      if (answer.status !== "ok") {
        ctx.log?.(`llm_chat: ${answer.status}${answer.error ? `: ${answer.error}` : ""}`);
        continue;
      }
      // What a player can type in the chatbox: printable Latin-1, no emoji. Then no leading colon, tag, quote or space, so the
      // clean-up cannot uncover a "::" command the model hid behind an emoji or a quote (the server strips < > before it looks).
      const line = answer.text.replace(/[^\x20-\x7e\xa0-\xff]/g, "").replace(/["'\s]+$/g, "").replace(/^[\s:<>"']+/, "").slice(0, 80);
      if (line) S.client.write.say(line);
    }
  },
};

function registerScript(event) {
  event.register(llmChat);
}

module.exports = {
  name: "LlmChatScript",
  description: "Bot script: answers nearby public chat through the model its plan grants.",
  script: llmChat,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
