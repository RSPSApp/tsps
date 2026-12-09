"use strict";
// The Script bots section: the bots of the ScriptBots framework (plugins/scriptbots), Living
// World accounts among them (the living_world script). Everything goes through /api/script-bots, which asks ScriptBots'
// control surface; the PlayerBots section (Bots) is separate and unchanged. Text from the API is
// only ever set as textContent.
window.LocalScriptBots = {
  mount(container, el, api, flash) {
    const REFRESH_MS = 5000;
    let data = null;
    let busy = false;
    let timer = null;
    let online = false;
    const form = { script: "", count: 1, x: 3222, y: 3218, z: 0, params: "" };

    async function call(action, args, done) {
      if (busy) return;
      busy = true;
      try {
        const response = await api("/api/script-bots/control", { action, ...args });
        if (!response.ok) flash("error", (response.body && response.body.error) || "HTTP " + response.status);
        else if (done) flash("info", typeof done === "function" ? done(response.body.result) : done);
      } catch (error) {
        flash("error", error.message);
      } finally {
        busy = false;
        await refresh();
      }
    }

    function deployForm() {
      const scripts = data.scripts || [];
      if (!form.script && scripts.length) form.script = scripts[0].id;
      const chosen = scripts.find(script => script.id === form.script);
      const number = (key, label, min, max) => el("label", null, [el("span", { text: label }), el("input", {
        type: "number", value: form[key], min, max, step: 1, required: true,
        oninput: event => { form[key] = Number(event.target.value); },
      })]);
      const paramsHelp = chosen && chosen.params ? Object.keys(chosen.params).join(", ") : "";
      return el("form", { className: "script-bots-deploy", onsubmit(event) {
        event.preventDefault();
        let params = {};
        if (form.params.trim()) {
          try { params = JSON.parse(form.params); } catch { flash("error", "Parameters must be a JSON object, e.g. {\"routine\":\"oak_trees\"}"); return; }
        }
        void call("deploy", { script: form.script, count: form.count, params, location: { x: form.x, y: form.y, z: form.z } },
          result => "Logged in " + result.spawned.length + ": " + result.spawned.join(", "));
      } }, [
        el("label", null, [el("span", { text: "Script" }), el("select", {
          onchange: event => { form.script = event.target.value; render(); },
        }, scripts.map(script => {
          const option = el("option", { value: script.id, text: script.name ? script.id + " · " + script.name : script.id });
          option.selected = script.id === form.script;
          return option;
        }))]),
        number("count", "Count", 1, 50), number("x", "X", 0, 16383), number("y", "Y", 0, 16383), number("z", "Plane", 0, 3),
        el("label", { className: "script-bots-params" }, [el("span", { text: "Parameters (JSON)" + (paramsHelp ? ": " + paramsHelp : "") }), el("input", {
          type: "text", value: form.params, placeholder: "{}", oninput: event => { form.params = event.target.value; },
        })]),
        el("button", { type: "submit", className: "primary", disabled: !online || !scripts.length, text: "Deploy" }),
      ]);
    }

    function botsTable() {
      const bots = data.bots || [];
      if (!bots.length) return el("p", { className: "host-player-empty", text: "No ScriptBots bots are logged in." });
      const head = ["Bot", "Script", "State", "Where", "Via", ""].map(text => el("th", { scope: "col", text }));
      const rows = bots.map(bot => el("tr", null, [
        el("td", { text: bot.name }),
        el("td", { text: bot.script.id + (bot.playing ? " · " + bot.playing.label : "") + (bot.script.params && Object.keys(bot.script.params).length ? " " + JSON.stringify(bot.script.params) : "") }),
        el("td", { text: bot.state + (bot.lastError ? " · " + bot.lastError : "") }),
        el("td", { className: "host-player-num", text: bot.at.x + ", " + bot.at.y + ", " + bot.at.z }),
        el("td", { text: bot.deployedVia || "" }),
        el("td", { className: "script-bots-actions" }, [
          el("button", { type: "button", disabled: !online, text: bot.takeover ? "Release" : "Hold",
            onclick: () => call(bot.takeover ? "release" : "hold", { username: bot.username }) }),
          el("button", { type: "button", disabled: !online, text: "Remove",
            onclick: () => call("remove", { username: bot.username }, "Removed " + bot.name) }),
        ]),
      ]));
      return el("table", { className: "host-player-table" }, [el("thead", null, [el("tr", null, head)]), el("tbody", null, rows)]);
    }

    function plansTable() {
      const plans = data.plans || [];
      if (!plans.length) return el("p", { className: "host-player-empty", text: "No deployment plans." });
      const head = ["Plan", "Rows", "State", ""].map(text => el("th", { scope: "col", text }));
      const rows = plans.map(plan => el("tr", null, [
        el("td", { text: plan.name }),
        el("td", { text: plan.rows.map(row => row.count + " " + row.script).join(", ") }),
        el("td", { text: plan.deployed ? "deployed (" + plan.deployed.bots.length + " bots)" : "idle" }),
        el("td", { className: "script-bots-actions" }, [
          el("button", { type: "button", disabled: !online || !!plan.deployed, text: "Deploy",
            onclick: () => call("plan-deploy", { id: plan.id, location: { x: form.x, y: form.y, z: form.z } }, result => plan.name + ": " + result.bots.length + " bots") }),
          el("button", { type: "button", disabled: !online || !plan.deployed, text: "Stop",
            onclick: () => call("plan-stop", { id: plan.id }, "Stopped " + plan.name) }),
          el("button", { type: "button", disabled: !online || !!plan.deployed, text: "Delete",
            onclick: () => call("plan-delete", { id: plan.id }, "Deleted " + plan.name) }),
        ]),
      ]));
      return el("table", { className: "host-player-table" }, [el("thead", null, [el("tr", null, head)]), el("tbody", null, rows)]);
    }

    function render() {
      if (!data) {
        container.replaceChildren(el("p", { className: "empty", text: "Loading…" }));
        return;
      }
      if (!data.available) {
        container.replaceChildren(el("p", { className: "host-player-empty", text: data.error || "The ScriptBots plugin is not running." }));
        return;
      }
      const bots = data.bots || [];
      container.replaceChildren(el("div", { className: "script-bots" }, [
        el("p", { className: "script-bots-note", text: "Bots of the ScriptBots framework: each runs one bot script and plays only through client clicks. Bots (legacy) is the PlayerBots framework." }),
        el("h2", { text: "Deploy" }), deployForm(),
        el("div", { className: "script-bots-heading" }, [
          el("h2", { text: "Logged in (" + bots.length + ")" }),
          el("button", { type: "button", disabled: !online || !bots.length, text: "Remove all",
            onclick: () => call("removeall", {}, result => "Removed " + result.removed.length) }),
        ]),
        botsTable(),
        el("h2", { text: "Deployment plans" }), plansTable(),
      ]));
    }

    async function refresh() {
      try {
        const response = await api("/api/script-bots");
        data = response.ok ? response.body : { available: false, error: (response.body && response.body.error) || "HTTP " + response.status };
      } catch (error) {
        data = { available: false, error: error.message };
      }
      // A redraw while typing in the form would lose focus: only when nothing in it is focused.
      if (!container.contains(document.activeElement) || document.activeElement === document.body) render();
    }

    render();
    return {
      // Called on every status poll too: only a change restarts the refresh.
      show(visible, serverOnline) {
        const changed = online !== !!serverOnline;
        online = !!serverOnline;
        if (visible && timer && !changed) return;
        clearInterval(timer);
        timer = null;
        if (!visible) return;
        void refresh();
        timer = setInterval(() => { void refresh(); }, REFRESH_MS);
      },
      refresh,
    };
  },
};
