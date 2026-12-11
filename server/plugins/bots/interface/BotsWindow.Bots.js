"use strict";

// ::bots: the bots window (layout: Layout.BotsWindow.Bots.js). Three tabs: two searchable lists in
// sections (your favourites first, then kinds) with an inspector on the right, and Running:
//
//   Bot scripts   every bot script. Pick one, set who runs it (new bots where you stand and how many,
//                 you, or another player by name) and its parameters, then Run (an automatic plan,
//                 sdk.plan.run: it shows in Running while it lasts), Stop (every bot of that script
//                 and your own run), Star (to the top of the list), To plan (save the script, count and
//                 parameters as a plan of your own). New bots can wait for a Trigger instead of logging
//                 in at once: the run then waits and its bots come when the trigger fires (Ask first
//                 asks the waiting player).
//   Bot plans     every plan (sdk.plan): minigames, the Living World, each script's default setup, your
//                 own. Set a plan's variables and, under them, each row: its count and every parameter
//                 of its script (a "$variable" one edits that variable), who runs it (new bots, you,
//                 players by name) and its Trigger (the plan's own by default; Now logs the bots in
//                 at once), then Run: a copy of the plan (castle-wars_1) starts, waiting for its trigger
//                 or running. Run again for another copy. Stop stops every copy of the plan. Star,
//                 Save (what you changed into the plan), Save as (a copy, or a new plan from the bots in
//                 the game), Rename, Delete.
//   Running       every copy that runs, waiting ones too (a plan with a trigger runs, with no bots, until
//                 the trigger fires): Stop one, or Stop all (press twice).
//
// Favourites are the player's own (a saved player attribute, no file). Search narrows both lists (name, id, description) as you type in the box (the client's search socket). The window only asks the bots plugin's control
// surface (Control.Bots actions); everything it shows is text or a pre-built variant shown or
// hidden. Each player's state lives in a WeakMap, every click is checked against the open window, and
// a typed answer is only taken for the prompt that asked it.

const { randomUUID } = require("node:crypto");
const L = require("./Layout.BotsWindow.Bots");
const { createFavourites } = require("../Favourites.Bots");

const { GROUP_ID, MAIN_MODAL_UID, FRAME_SCRIPT, COMPONENT: K, TAB, TABS, ROW, FIELD, PAGE_BUTTONS, FONT, uid, fit } = L;

const INTERFACE = L.buildInterface();
const sessions = new WeakMap();
const MAX_NEW_BOTS = 50;
const MODAL_BACKGROUND_SCRIPT = 917;
const EXPANDED_MODAL = -3;
const BUTTONS_SLOTS = Object.freeze(L.BUTTONS.map((_, slot) => slot));
const TARGETS = Object.freeze(["New bots", "Me", "A player"]);

const valueText = (value) => {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(",") : "-";
  if (typeof value === "object" && "x" in value) return `${value.x} ${value.y}`;
  return String(value);
};

/** Registers the window; `control(action, args)` runs a bots control action. Returns open(player). */
function registerBotsWindow(api, control, deps = {}) {
  if (typeof api.registerCustomInterface !== "function") return null;
  api.registerCustomInterface(INTERFACE);
  const ctx = { api, control, favourites: deps.favourites ?? createFavourites() };
  const handlers = makeHandlers(ctx);
  api.onInterfaceActionButton(K.TAB_LABEL.map(uid), handlers.clickTab);
  api.onCustomEvent?.("player:widget-action", handlers.searchRequest);
  api.onInterfaceActionButton(K.ROW_BAND.map(uid), handlers.clickRow);
  api.onInterfaceActionButton(K.FIELD_BAND.map(uid), handlers.clickField);
  api.onInterfaceActionButton(Object.values(K.BUTTON_LABEL).flat(2).map(uid), handlers.clickButton);
  api.onPlayerLogout?.(({ player }) => sessions.delete(player));
  return handlers.open;
}

const GROUPS = [
  ["skilling", "SKILLING"], ["combat", "COMBAT"], ["quests", "QUESTS"],
  ["minigames", "MINIGAMES"], ["world", "WORLD LIFE"], ["tools", "TOOLS"],
];

/** A script's kind: its own `group`, else minigames for minigame scripts, else tools. */
const groupOf = (script) => (GROUPS.some(([id]) => id === script.group) ? script.group : script.minigame ? "minigames" : "tools");

/** Whether every word of `query` is in one of `parts` (an empty query matches everything). */
function matches(query, ...parts) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const hay = parts.map((part) => String(part ?? "").toLowerCase().replace(/_/g, " ")).join(" ");
  return words.every((word) => hay.includes(word.replace(/_/g, " ")));
}

/** Rows under header rows (which cannot be selected); empty sections are left out. */
function sectioned(sections) {
  const rows = [];
  for (const [title, items] of sections) {
    if (!items.length) continue;
    rows.push({ key: `#${title}`, label: title, header: true });
    rows.push(...items);
  }
  return rows;
}

/** The scripts in sections: FAVOURITES first, then each kind; `running` counts bots per script id. */
function scriptRows({ scripts, favourites = new Set(), running = new Map(), query = "" }) {
  const own = scripts.filter((script) => matches(query, script.name, script.id, script.description, script.group))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((script) => ({
      key: script.id, label: script.name, script, star: favourites.has(script.id),
      detail: running.get(script.id) ? `${running.get(script.id)} running` : "",
    }));
  return sectioned([
    ["FAVOURITES", own.filter((row) => row.star)],
    ...GROUPS.map(([id, title]) => [title, own.filter((row) => !row.star && groupOf(row.script) === id)]),
  ]);
}

/**
 * The plans in sections: FAVOURITES, MINIGAMES, LIVING WORLD, SCRIPT DEFAULTS, MY PLANS, the rest. A plan is
 * a template: it can be run again and again, each run a copy of its own (see runningRows).
 */
function planRows({ plans, favourites = new Set(), query = "" }) {
  const found = plans.filter((plan) => matches(query, plan.name, plan.id, plan.description));
  // A single script's automatic plan is its one run: it shows under Running only.
  const own = found.filter((plan) => !plan.auto).map((plan) => {
    const count = plan.rows.reduce((sum, entry) => sum + (typeof entry.count === "number" ? entry.count : entry.players?.length ?? 0), 0);
    const copies = plan.instances?.length ?? 0;
    return { key: plan.id, label: plan.name, plan, star: favourites.has(plan.id), detail: copies ? `${copies} running` : plan.trigger ? "trigger" : `${count} bots` };
  });
  const rest = own.filter((row) => !row.star);
  const kinds = [
    ["MINIGAMES", (row) => !!row.plan.trigger],
    ["LIVING WORLD", (row) => row.key.startsWith("living")],
    ["SCRIPT DEFAULTS", (row) => row.key.startsWith("default-")],
    ["MY PLANS", (row) => row.plan.source === "saved"],
  ];
  const sections = [["FAVOURITES", own.filter((row) => row.star)]];
  const placed = new Set();
  for (const [title, test] of kinds) {
    const items = rest.filter((row) => !placed.has(row.key) && test(row));
    items.forEach((row) => placed.add(row.key));
    sections.push([title, items]);
  }
  sections.push(["PLANS", rest.filter((row) => !placed.has(row.key))]);
  return sectioned(sections);
}

/** Every run of every plan (castle-wars_1, a script's automatic plan...), the ones waiting for a trigger first. */
function runningRows({ plans, query = "" }) {
  const runs = plans.flatMap((plan) => (plan.instances ?? []).map((instance) => ({
    key: `~${instance.name}`, label: instance.name, plan, instance,
    detail: instance.trigger && !instance.bots.length && !instance.players.length ? "waiting" : `${instance.bots.length + instance.players.length} running`,
  }))).filter((row) => matches(query, row.label, row.plan.name, row.instance.trigger?.id));
  return sectioned([
    ["WAITING FOR A TRIGGER", runs.filter((row) => row.instance.trigger)],
    ["RUNNING", runs.filter((row) => !row.instance.trigger)],
  ]);
}

function makeHandlers(ctx) {
  const { control, favourites } = ctx;
  const sessionOf = (player) => (player.getInterfaceId?.() === GROUP_ID ? sessions.get(player) ?? null : null);
  const send = (player, component, value) => player.getPacketSender().sendString(String(value ?? ""), uid(component));
  const show = (player, component, visible) => player.getPacketSender().sendInterfaceDisplayState(uid(component), !visible);
  const me = (player) => player.getUsername();
  const here = (player) => {
    const at = player.getLocation();
    return { x: at.getX(), y: at.getY(), z: at.getZ() };
  };
  const selectedRow = (state) => state.rows.find((entry) => entry.key === state.selected[state.tab]) ?? null;

  const scriptOf = (id) => control("scripts").find((script) => script.id === id) ?? null;
  const scriptTriggers = (script) => control("script-triggers", { script });
  const defaultAsk = (script, trigger) => scriptTriggers(script).find((entry) => entry.id === trigger)?.ask === true;
  const triggerIds = () => control("triggers").map((entry) => entry.id);
  /** The trigger a plan run uses: the draft's choice, else the plan's own, else none (now): { id | null, ask }. */
  function triggerOf(draft, plan) {
    const id = draft.trigger === undefined ? plan.trigger?.id ?? null : draft.trigger;
    if (!id) return { id: null, ask: false };
    return { id, ask: draft.ask ?? (plan.trigger?.id === id && plan.trigger.ask === true) };
  }

  /** A plan's rows with the row counts and script parameters changed in the draft, or null when none is. */
  function rowsOf(plan, draft) {
    const counts = draft.rowCounts ?? {};
    const params = draft.rowParams ?? {};
    if (!Object.keys(counts).length && !Object.keys(params).length) return null;
    return plan.rows.map((row, index) => {
      const { deployed: _d, ...clean } = row;
      return { ...clean, ...(counts[index] !== undefined ? { count: counts[index] } : {}), params: { ...(row.params ?? {}), ...(params[index] ?? {}) } };
    });
  }

  /** The number the next deploy of `plan` gets (castle-wars_2 when castle-wars_1 runs). */
  const nextCopy = (plan) => {
    const taken = new Set((plan.instances ?? []).map((instance) => instance.name));
    let n = 1;
    while (taken.has(`${plan.id}_${n}`)) n++;
    return n;
  };

  const subjectOf = (state, row) => (state.tab === TAB.PLANS ? { id: `plan:${row.key}` } : row.script);

  function draftOf(state, subject) {
    let draft = state.drafts.get(subject.id);
    if (!draft) {
      draft = { target: 0, count: 1, player: "", params: {} };
      state.drafts.set(subject.id, draft);
    }
    return draft;
  }

  /** The running bots of each script id, for the list's "N running". */
  function runningScripts() {
    const counts = new Map();
    for (const bot of control("list")) counts.set(bot.script.id, (counts.get(bot.script.id) ?? 0) + 1);
    return counts;
  }

  // ---------------------------------------------------------------------------------------
  // Pages: each builds the list rows, the selected row's fields and the footer.
  // ---------------------------------------------------------------------------------------

  const pages = {
    [TAB.SCRIPTS]: {
      head: "Bot scripts",
      rows: (player, state) => scriptRows({ scripts: control("scripts"), favourites: favourites.of(player, "scripts"), running: runningScripts(), query: state.search[TAB.SCRIPTS] }),
      inspect(state, row) {
        if (!row) return { title: "No script selected", subtitle: "Pick a script on the left to set it up and deploy it", fields: [] };
        const draft = draftOf(state, row.script);
        const fields = [{ kind: "target", label: "Run on", value: TARGETS[draft.target] }];
        if (draft.target === 0) fields.push({ kind: "count", label: "How many", value: draft.count });
        if (draft.target === 2) fields.push({ kind: "player", label: "Player", value: draft.player || "(type a name)" });
        for (const [key, spec] of Object.entries(row.script.params ?? {})) {
          fields.push({ kind: "param", key, spec, label: spec.label ?? key, value: draft.params[key] ?? spec.default });
        }
        // New bots can wait for a trigger instead of logging in at once.
        if (draft.target === 0) {
          fields.push({ kind: "strigger", label: "Trigger", value: draft.trigger ?? "Now" });
          if (draft.trigger) fields.push({ kind: "sask", label: "Ask first", value: (draft.ask ?? defaultAsk(row.script.id, draft.trigger)) ? "Yes" : "No" });
        }
        return { title: row.script.name, subtitle: row.script.description, fields };
      },
      buttons(state, row) {
        if (!row) return [null, null, null, null, null, null, null];
        return [0, 0, row.star ? 1 : 0, 0, null, null, null];
      },
    },
    [TAB.PLANS]: {
      head: "Bot plans",
      rows(player, state) {
        const rows = planRows({ plans: control("plans"), favourites: favourites.of(player, "plans"), query: state.search[TAB.PLANS] });
        return [{ key: "#new", label: "+ New plan", detail: "", fresh: true }, ...rows];
      },
      inspect(state, row, player) {
        if (!row) return { title: "No plan selected", subtitle: "Pick a plan on the left, or the first row to save the bots in the game", fields: [] };
        if (row.fresh) {
          const bots = control("list").length;
          return { title: "New plan", subtitle: bots ? `Save as makes a plan of the ${bots} bots in the game now (one row per script and place)` : "No bots in the game to save yet", fields: [] };
        }
        const draft = draftOf(state, { id: `plan:${row.plan.id}` });
        const variables = Object.entries(row.plan.variables ?? {}).map(([key, spec]) => ({ kind: "param", key, spec, label: spec.label ?? key, value: draft.params[key] ?? spec.default }));
        // What a run would log in, with the variables and row changes as set here: nothing starts until Run.
        const onPlayers = draft.target !== 0;
        const names = draft.target === 1 ? [me(player)] : draft.player.split(",").map((name) => name.trim()).filter(Boolean);
        const chosen = onPlayers ? { id: null, ask: false } : triggerOf(draft, row.plan);
        const changed = rowsOf(row.plan, draft);
        let preview;
        try {
          preview = control("plan-preview", {
            id: row.plan.id, location: here(player), variables: draft.params, rows: changed ?? undefined, players: onPlayers ? names : undefined,
            trigger: chosen.id ?? "now", ask: chosen.ask,
          });
        } catch (error) {
          preview = { rows: [], bots: 0, players: 0, problems: [error.message] };
        }
        // Each row: its script and count (or players), then every parameter its script takes, as the plan sets it.
        let rows = [];
        try {
          rows = control("plan-parameters", { id: row.plan.id, variables: draft.params, rows: changed ?? undefined }).flatMap((entry) => [
            {
              kind: "rowcount", row: entry.row, label: `${entry.row + 1}. ${entry.name}`,
              value: entry.players ? `${entry.players.length} players` : entry.countVariable ? `${entry.count} (${entry.countVariable})` : `${entry.count} bots`,
              variable: entry.countVariable, fixed: !!entry.players,
            },
            ...entry.params.map((param) => ({
              kind: "param", row: entry.row, key: param.key, variable: param.variable,
              spec: param.variable ? row.plan.variables?.[param.variable] ?? param : param,
              label: `  ${param.label}${param.variable ? ` ($${param.variable})` : ""}`, value: param.value,
            })),
          ]);
        } catch (error) {
          rows = [{ kind: "info", label: "Rows", value: error.message }];
        }
        const where = [{ kind: "target", label: "Run on", value: TARGETS[draft.target] }];
        if (draft.target === 2) where.push({ kind: "player", label: "Players", value: draft.player || "(names, comma apart)" });
        // The trigger is an argument of the run: the plan's own by default, Now for none (players never wait).
        const trigger = onPlayers ? [] : [
          { kind: "trigger", label: "Trigger", value: chosen.id ?? "Now" },
          ...(chosen.id ? [{ kind: "ask", label: "Ask first", value: chosen.ask ? "Yes" : "No" }] : []),
        ];
        const fields = [...where, ...trigger, ...variables, ...rows];
        const total = preview.players ? `${preview.bots} bots + ${preview.players} players` : `${preview.bots} bots`;
        const copies = row.plan.instances?.length ?? 0;
        const action = chosen.id ? `Run starts ${row.plan.id}_${nextCopy(row.plan)}, waiting for ${chosen.id}${chosen.ask ? " (asks first)" : ""}: up to ${total} then` : `Run logs in ${total} as ${row.plan.id}_${nextCopy(row.plan)}`;
        const subtitle = preview.problems.length ? `Would not run: ${preview.problems[0]}`
          : `${copies ? `${copies} running. ` : ""}${action}${row.plan.description ? `. ${row.plan.description}` : ""}`;
        return { title: row.plan.name, subtitle, fields };
      },
      buttons(state, row) {
        if (!row) return [null, null, null, null, null, null, null];
        if (row.fresh) return [null, null, null, null, 0, null, null];
        return [0, row.plan.instances?.length ? 0 : null, row.star ? 1 : 0, 0, 0, 0, 0];
      },
    },
    [TAB.RUNNING]: {
      head: "Running",
      rows: (player, state) => runningRows({ plans: control("plans"), query: state.search[TAB.RUNNING] }),
      inspect(state, row) {
        const runs = control("plans").reduce((sum, plan) => sum + (plan.instances?.length ?? 0), 0);
        if (!row) {
          return {
            title: runs ? `${runs} running` : "Nothing runs",
            subtitle: runs ? "Pick a run on the left to stop it, or Stop all" : "Run a plan or a script: every run, waiting ones too, is listed here",
            fields: [],
          };
        }
        const { instance, plan } = row;
        const values = Object.entries(instance.variables ?? {}).map(([key, value]) => ({ kind: "info", label: plan.variables?.[key]?.label ?? key, value }));
        const who = `${instance.bots.length} bots${instance.players.length ? ` + ${instance.players.length} players` : ""}`;
        const waits = instance.trigger ? `Waits for ${instance.trigger.id}${instance.trigger.ask ? " (asks first)" : ""}: ${who} in now, more as it fires.` : `${who} running.`;
        return {
          title: instance.name, subtitle: `A run of ${plan.name}. ${waits} Stop logs them out`,
          fields: [{ kind: "info", label: "Plan", value: plan.id }, { kind: "info", label: "Trigger", value: instance.trigger?.id ?? "Now" }, ...values],
        };
      },
      buttons(state, row) {
        const runs = control("plans").reduce((sum, plan) => sum + (plan.instances?.length ?? 0), 0);
        return [row ? 0 : null, runs ? (state.confirm === "stop-all" ? 1 : 0) : null, null, null, null, null, null];
      },
    },
  };

  // ---------------------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------------------

  function render(player, state) {
    const page = pages[state.tab];
    TABS.forEach((_, index) => {
      show(player, K.TAB_ACTIVE_BAND[index], index === state.tab);
      show(player, K.TAB_LABEL[index], index !== state.tab);
      show(player, K.TAB_LABEL_ACTIVE[index], index === state.tab);
    });
    let rows;
    try {
      rows = page.rows(player, state);
    } catch (error) {
      rows = [];
      state.status = error.message;
    }
    state.rows = rows.slice(0, ROW.slots);
    const selected = state.rows.find((row) => !row.header && row.key === state.selected[state.tab]) ?? null;
    if (!selected) state.selected[state.tab] = null;
    for (let slot = 0; slot < ROW.slots; slot++) {
      const row = state.rows[slot];
      const item = !!row && !row.header;
      show(player, K.ROW_BAND[slot], item);
      show(player, K.ROW_SELECTED[slot], item && row === selected);
      show(player, K.ROW_HEADER[slot], !!row?.header);
      show(player, K.ROW_STAR[slot], item && !!row.star);
      show(player, K.ROW_LABEL[slot], item);
      show(player, K.ROW_DETAIL[slot], item);
      if (!row) continue;
      if (row.header) send(player, K.ROW_HEADER[slot], row.label);
      else {
        send(player, K.ROW_LABEL[slot], fit(FONT.BODY, row.label, ROW.labelWidth));
        send(player, K.ROW_DETAIL[slot], fit(FONT.SMALL, row.detail, ROW.detailWidth - 4));
      }
    }
    send(player, K.LIST_HEIGHT, Math.max(L.LIST.view.height, state.rows.length * ROW.height));

    let view;
    try {
      view = page.inspect(state, selected, player);
    } catch (error) {
      view = { title: "Error", subtitle: error.message, fields: [] };
    }
    state.fields = view.fields.slice(0, FIELD.slots);
    send(player, K.TITLE, fit(FONT.BOLD, view.title, L.INSPECT.width));
    send(player, K.SUBTITLE, L.clampLines(FONT.BODY, view.subtitle ?? "", L.INSPECT.width, L.INSPECT.subtitle.lines));
    for (let slot = 0; slot < FIELD.slots; slot++) {
      const field = state.fields[slot];
      const box = !!field && field.kind === "param" && field.spec?.type === "boolean";
      show(player, K.FIELD_BAND[slot], !!field && field.kind !== "info");
      show(player, K.FIELD_LABEL[slot], !!field);
      show(player, K.FIELD_VALUE[slot], !!field && !box);
      show(player, K.FIELD_CHECK_OFF[slot], box && field.value !== true);
      show(player, K.FIELD_CHECK_ON[slot], box && field.value === true);
      if (!field) continue;
      send(player, K.FIELD_LABEL[slot], fit(FONT.BODY, field.label, FIELD.labelWidth));
      send(player, K.FIELD_VALUE[slot], fit(FONT.BODY, valueText(field.value), FIELD.valueWidth - 4));
    }
    send(player, K.INSPECT_HEIGHT, Math.max(L.INSPECT.view.height, state.fields.length * FIELD.height));

    const buttons = page.buttons(state, selected, player);
    // A button with nothing to say on this page is not drawn at all (no empty stone buttons).
    BUTTONS_SLOTS.forEach((slot) => K.BUTTON_PIECES[slot].forEach((piece) => show(player, piece, buttons[slot] !== null && buttons[slot] !== undefined && PAGE_BUTTONS[state.tab][slot]?.length > 0)));
    for (const [pageIndex, slots] of Object.entries(PAGE_BUTTONS)) {
      slots.forEach((variants, slot) => variants.forEach((_, variant) => {
        show(player, K.BUTTON_LABEL[pageIndex][slot][variant], Number(pageIndex) === state.tab && buttons[slot] === variant);
      }));
    }
    const more = rows.length > ROW.slots ? `Showing ${ROW.slots} of ${rows.length}: search to narrow it. ` : "";
    send(player, K.STATUS, fit(FONT.BODY, `${more}${state.status ?? ""}`, L.STATUS.width));
  }

  function open(player, tab = TAB.SCRIPTS) {
    const state = sessions.get(player) ?? {
      tab, selected: {}, drafts: new Map(), search: {}, rows: [], fields: [], prompt: null, confirm: null, status: "",
    };
    state.tab = tab;
    state.prompt = null;
    sessions.set(player, state);
    player.setInterfaceId(GROUP_ID);
    // The expanded main modal (script 917 [-1, -3]), then the frame, as the Bestiary does.
    player.getPacketSender().sendInterfaceScript?.(MODAL_BACKGROUND_SCRIPT, [-1, EXPANDED_MODAL]);
    player.getPacketSender().sendSubInterface(MAIN_MODAL_UID, GROUP_ID, 0, {
      postScripts: [{ scriptId: MODAL_BACKGROUND_SCRIPT, args: [-1, EXPANDED_MODAL] }, { scriptId: FRAME_SCRIPT, args: [uid(K.FRAME), "Bots"] }],
    });
    state.status = "";
    state.session = randomUUID();
    player.getPacketSender().sendString(state.session, uid(K.SEARCH_SESSION));
    syncSearch(player, state);
    render(player, state);
    return true;
  }

  /** Puts this tab's search text in the box (the client owns it while typing). */
  function syncSearch(player, state) {
    player.getPacketSender().sendString(state.search[state.tab] ?? "", uid(K.SEARCH_TEXT));
  }

  /** Asks for typed text; `answer(text)` runs only if this prompt is still the window's latest. */
  function ask(player, state, question, answer) {
    const token = {};
    state.prompt = token;
    player.setEnteredSyntaxAction({
      execute(text) {
        if (sessionOf(player) !== state || state.prompt !== token) return;
        state.prompt = null;
        try {
          answer(String(text ?? "").trim());
        } catch (error) {
          state.status = error.message;
        }
        render(player, state);
      },
    });
    player.getPacketSender().sendEnterInputPrompt(question);
  }

  // ---------------------------------------------------------------------------------------
  // Clicks
  // ---------------------------------------------------------------------------------------

  function clickTab({ player, buttonId }) {
    const state = sessionOf(player);
    if (!state) return false;
    const tab = K.TAB_LABEL.indexOf(buttonId & 0xffff);
    if (tab < 0) return false;
    state.tab = tab;
    state.prompt = null;
    state.confirm = null;
    state.status = "";
    syncSearch(player, state);
    render(player, state);
    return true;
  }

  /** The search box's text as the client reports it, once per change: the list narrows as you type. */
  function searchRequest(event) {
    const packet = event?.packet;
    if (packet?.groupId !== GROUP_ID || packet.childId !== K.SEARCH_REQUEST || packet.widgetId !== uid(K.SEARCH_REQUEST)) return;
    event.handled = true;
    const state = sessionOf(event.player);
    if (!state || packet.opId !== 1 || typeof packet.target !== "string" || packet.target.length > 300) return;
    let request;
    try { request = JSON.parse(packet.target); } catch { return; }
    if (request?.session !== state.session || typeof request.query !== "string" || request.query.length > 40 || /[^ -~]/.test(request.query)) return;
    if ((state.search[state.tab] ?? "") === request.query) return;
    state.search[state.tab] = request.query;
    state.confirm = null;
    state.status = "";
    render(event.player, state);
  }

  function clickRow({ player, buttonId }) {
    const state = sessionOf(player);
    if (!state) return false;
    const row = state.rows[K.ROW_BAND.indexOf(buttonId & 0xffff)];
    if (!row || row.header) return true;
    state.selected[state.tab] = row.key;
    state.prompt = null;
    state.confirm = null;
    state.status = "";
    render(player, state);
    return true;
  }

  /** The next value of a choice or yes/no parameter. */
  const cycle = (spec, value) => {
    if (spec.type === "boolean") return !(value === true);
    const choices = spec.choices ?? [];
    return choices[(choices.indexOf(value) + 1) % choices.length];
  };

  /** Sets a parameter on what the tab edits: a script draft, or a plan's row/variable draft. */
  function setParam(state, field, value) {
    const row = selectedRow(state);
    const draft = draftOf(state, subjectOf(state, row));
    if (field.row !== undefined && !field.variable) {
      // A row's own script parameter: changed for this deploy (Save keeps it in the plan).
      draft.rowParams ??= {};
      const changes = (draft.rowParams[field.row] ??= {});
      if (value === undefined) delete changes[field.key];
      else changes[field.key] = value;
      if (!Object.keys(changes).length) delete draft.rowParams[field.row];
      return;
    }
    const key = field.variable ?? field.key; // a row parameter set from a plan variable edits that variable
    if (value === undefined) delete draft.params[key];
    else draft.params[key] = value;
  }

  function clickField({ player, buttonId, opId, option }) {
    const state = sessionOf(player);
    if (!state) return false;
    const field = state.fields[K.FIELD_BAND.indexOf(buttonId & 0xffff)];
    if (!field) return true;
    const reset = opId === 2 || option === "Reset";
    const row = selectedRow(state);
    state.confirm = null;
    try {
      switch (field.kind) {
        case "param": {
          const { spec } = field;
          if (reset) setParam(state, field, undefined);
          else if (spec.type === "boolean" || spec.type === "choice") setParam(state, field, cycle(spec, field.value));
          else if (spec.type === "tile") {
            const at = player.getLocation();
            setParam(state, field, { x: at.getX(), y: at.getY(), z: at.getZ() });
            state.status = `${field.label.trim()}: where you stand`;
          } else {
            ask(player, state, `${field.label.trim()}${spec.min !== undefined ? ` (${spec.min}-${spec.max})` : ""}:`, (answer) => {
              const value = spec.type === "number" ? Number(answer) : spec.type === "list" ? answer.split(",").map((part) => part.trim()).filter(Boolean) : answer;
              if (spec.type === "number" && !Number.isFinite(value)) throw new Error(`${field.label.trim()} must be a number`);
              setParam(state, field, value);
            });
            return true;
          }
          break;
        }
        case "target": {
          const draft = draftOf(state, subjectOf(state, row));
          draft.target = reset ? 0 : (draft.target + 1) % TARGETS.length;
          break;
        }
        case "count":
          if (reset) draftOf(state, row.script).count = 1;
          else {
            ask(player, state, `How many bots (1-${MAX_NEW_BOTS}):`, (answer) => {
              const count = Number(answer);
              if (!Number.isInteger(count) || count < 1 || count > MAX_NEW_BOTS) throw new Error(`Enter a whole number from 1 to ${MAX_NEW_BOTS}`);
              Object.assign(draftOf(state, row.script), { count, countSet: true });
            });
            return true;
          }
          break;
        case "rowcount": {
          if (field.fixed) break;
          if (field.variable) {
            state.status = `Set the ${field.variable} variable above`;
            break;
          }
          const draft = draftOf(state, subjectOf(state, row));
          if (reset) {
            if (draft.rowCounts) delete draft.rowCounts[field.row];
            break;
          }
          ask(player, state, `How many for row ${field.row + 1} (0-100):`, (answer) => {
            const count = Number(answer);
            if (!Number.isInteger(count) || count < 0 || count > 100) throw new Error("Enter a whole number from 0 to 100");
            (draft.rowCounts ??= {})[field.row] = count;
          });
          return true;
        }
        case "strigger": {
          const draft = draftOf(state, row.script);
          const ids = [null, ...scriptTriggers(row.script.id).map((entry) => entry.id)];
          draft.trigger = reset ? null : ids[(ids.indexOf(draft.trigger ?? null) + 1) % ids.length];
          draft.ask = undefined;
          state.status = draft.trigger ? `Trigger: ${draft.trigger}. Run waits for it, then logs ${row.script.id} bots in` : "No trigger: Run logs the bots in at once";
          break;
        }
        case "sask": {
          const draft = draftOf(state, row.script);
          const now = draft.ask ?? defaultAsk(row.script.id, draft.trigger);
          draft.ask = reset ? undefined : !now;
          break;
        }
        case "trigger": {
          // The plan's own trigger by default, then Now (none) and every other trigger.
          const draft = draftOf(state, subjectOf(state, row));
          const options = [...new Set([row.plan.trigger?.id ?? null, null, ...triggerIds()])];
          const now = triggerOf(draft, row.plan).id;
          draft.trigger = reset ? undefined : options[(options.indexOf(now) + 1) % options.length];
          draft.ask = undefined;
          state.status = triggerOf(draft, row.plan).id ? `Trigger: ${triggerOf(draft, row.plan).id}. Run waits for it` : "No trigger: Run logs the bots in at once";
          break;
        }
        case "ask": {
          const draft = draftOf(state, subjectOf(state, row));
          draft.ask = reset ? undefined : !triggerOf(draft, row.plan).ask;
          break;
        }
        case "player":
          ask(player, state, state.tab === TAB.PLANS ? "Player names (comma apart):" : "Player name:", (answer) => { draftOf(state, subjectOf(state, row)).player = answer; });
          return true;
        default:
          break;
      }
    } catch (error) {
      state.status = error.message;
    }
    render(player, state);
    return true;
  }

  function clickButton({ player, buttonId }) {
    const state = sessionOf(player);
    if (!state) return false;
    const component = buttonId & 0xffff;
    let slot = -1;
    let variant = -1;
    (K.BUTTON_LABEL[state.tab] ?? []).forEach((variants, index) => {
      const found = variants.indexOf(component);
      if (found >= 0) {
        slot = index;
        variant = found;
      }
    });
    if (slot < 0) return true; // another tab's label: not on screen
    const row = selectedRow(state);
    state.prompt = null;
    try {
      state.status = [pressScript, pressPlan, pressRunning][state.tab](player, state, slot, variant, row) ?? state.status;
    } catch (error) {
      state.status = error.message;
    }
    render(player, state);
    return true;
  }

  /** "name" as a plan id that is free: lower-case words, a letter first; "-2", "-3"... when taken. */
  function freshPlanId(name) {
    const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
    if (!/^[a-z]/.test(base)) throw new Error("Start the name with a letter");
    const taken = new Set(control("plans").map((plan) => plan.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
  }

  /** A saved plan under a new name, with the rows and variable defaults as set in the draft. */
  function planCopy(plan, draft, name) {
    const { deployed: _d, instances: _i, source: _s, auto: _auto, ...definition } = plan;
    const changed = rowsOf(plan, draft);
    const variables = variablesWithDraft(plan, draft);
    return {
      ...definition, id: freshPlanId(name), name: String(name).slice(0, 48), rows: (changed ?? plan.rows).map(({ deployed: _row, ...entry }) => entry),
      ...(variables ? { variables } : {}),
    };
  }

  /** The plan's variables with the draft's values as their defaults, or null when it has none. */
  function variablesWithDraft(plan, draft) {
    const names = Object.keys(plan.variables ?? {});
    if (!names.length) return null;
    return Object.fromEntries(names.map((key) => [key, draft.params[key] !== undefined ? { ...plan.variables[key], default: draft.params[key] } : plan.variables[key]]));
  }

  function pressScript(player, state, slot, variant, row) {
    if (!row) return "Select a script first";
    const draft = draftOf(state, row.script);
    const id = row.script.id;
    switch (slot) {
      case 0: {
        if (draft.target === 0) {
          if (draft.trigger) {
            // Waiting for a trigger: its plan gives the place, count and parameters (what is set here goes over them).
            const result = control("script-run", {
              script: id, trigger: draft.trigger, ask: draft.ask, params: draft.params, location: here(player), source: "bots",
              ...(draft.countSet ? { count: draft.count } : {}),
            });
            return `${result.instance}: waits for ${draft.trigger}, then logs ${id} bots in`;
          }
          const result = control("deploy", { script: id, count: draft.count, params: draft.params, location: here(player), source: "bots" });
          return `Logged in ${result.spawned.length} on ${id} (${result.plan})`;
        }
        const username = draft.target === 1 ? me(player) : draft.player;
        if (!username) return "Type the player's name first (Player row)";
        control("play", { username, script: id, params: draft.params, origin: "bots" });
        return draft.target === 1 ? `You now run ${id}` : `${username} now runs ${id}`;
      }
      case 1: {
        let stopped = 0;
        for (const bot of control("list")) {
          if (bot.script.id !== id) continue;
          control("remove", { username: bot.username });
          stopped += 1;
        }
        const mine = control("playing", { username: me(player) });
        if (mine.run?.status === "running" && mine.run.name === id) {
          control("unplay", { username: me(player) });
          stopped += 1;
        }
        return stopped ? `Stopped ${stopped} on ${id}` : `Nothing runs ${id}`;
      }
      case 2:
        return favourites.toggle(player, "scripts", id) ? `Starred ${row.label}` : `Unstarred ${row.label}`;
      case 3:
        ask(player, state, "Name for a plan of this script:", (answer) => {
          const plan = {
            id: freshPlanId(answer), name: String(answer).slice(0, 48), description: `${row.script.name}, saved from Bots`,
            rows: [{ script: id, count: draft.target === 0 ? draft.count : 1, params: { ...draft.params }, location: here(player) }],
          };
          control("plan-save", { plan });
          state.status = `Saved plan ${plan.name}: find it under Bot plans > MY PLANS`;
        });
        return "Type a name for the plan";
      default:
        return null;
    }
  }

  /** The Running tab: Stop the selected run, Stop all (asks to press again). */
  function pressRunning(player, state, slot, variant, row) {
    if (slot === 0) {
      if (!row?.instance) return "Select a run first";
      const stopped = control("plan-stop", { id: row.instance.name });
      state.selected[TAB.RUNNING] = null;
      return `Stopped ${row.instance.name}: ${stopped.removed.length} bots logged out${stopped.stopped.length ? `, ${stopped.stopped.length} players stopped` : ""}`;
    }
    if (slot === 1) {
      if (state.confirm !== "stop-all") {
        state.confirm = "stop-all";
        return "Press again to stop everything that runs";
      }
      state.confirm = null;
      const stopped = control("plan-stop-all");
      state.selected[TAB.RUNNING] = null;
      return `Stopped ${stopped.instances.length} runs: ${stopped.removed.length} bots logged out${stopped.stopped.length ? `, ${stopped.stopped.length} players stopped` : ""}`;
    }
    return null;
  }

  function pressPlan(player, state, slot, variant, row) {
    if (row?.fresh) {
      if (slot !== 4) return null;
      ask(player, state, "Name for a plan of the bots in the game:", (answer) => {
        const plan = planOfBots(answer);
        control("plan-save", { plan });
        state.selected[TAB.PLANS] = plan.id;
        state.status = `Saved ${plan.name}: ${plan.rows.length} rows`;
      });
      return "Type a name for the plan";
    }
    if (!row) return "Select a plan first";
    const { plan } = row;
    const draft = draftOf(state, { id: `plan:${row.key}` });
    switch (slot) {
      case 0: {
        const players = draft.target === 0 ? null : draft.target === 1 ? [me(player)] : draft.player.split(",").map((name) => name.trim()).filter(Boolean);
        if (draft.target === 2 && !players.length) return "Type the players' names first (Players row)";
        // Players take the bots' places now; new bots wait for the trigger (the plan's own unless changed here).
        const chosen = players ? { id: null, ask: false } : triggerOf(draft, plan);
        const result = control("plan-deploy", {
          id: row.key, location: here(player), source: "bots", variables: draft.params, players, rows: rowsOf(plan, draft) ?? undefined,
          trigger: chosen.id ?? "now", ask: chosen.ask,
        });
        const who = result.waiting ? `waits for ${result.waiting}` : result.players.length ? `${result.players.length} players` : `${result.bots.length} bots`;
        return `${result.instance ?? row.label}: ${who}${result.problems.length ? `; ${result.problems[0]}` : ""}`;
      }
      case 1: {
        if (!plan.instances?.length) return `${row.label} does not run`;
        const stopped = control("plan-stop", { id: plan.id });
        return `Stopped ${stopped.instances.join(", ")}: ${stopped.removed.length} bots logged out${stopped.stopped.length ? `, ${stopped.stopped.length} players stopped` : ""}`;
      }
      case 2:
        return favourites.toggle(player, "plans", row.key) ? `Starred ${row.label}` : `Unstarred ${row.label}`;
      case 3: {
        const changes = {};
        const changed = rowsOf(plan, draft);
        if (changed) changes.rows = changed;
        const variables = variablesWithDraft(plan, draft);
        if (variables && Object.keys(draft.params).some((key) => key in (plan.variables ?? {}))) changes.variables = variables;
        if (!Object.keys(changes).length) return "Nothing changed to save";
        control("plan-update", { id: row.key, changes });
        draft.rowCounts = {};
        draft.rowParams = {};
        draft.params = {};
        return `Saved ${row.label}`;
      }
      case 4:
        ask(player, state, `Name for the copy of ${row.label}:`, (answer) => {
          const copy = planCopy(plan, draft, answer);
          control("plan-save", { plan: copy });
          state.selected[TAB.PLANS] = copy.id;
          state.status = `Saved ${copy.name}`;
        });
        return "Type a name for the copy";
      case 5:
        ask(player, state, `New name for ${row.label}:`, (answer) => {
          if (!answer) throw new Error("Type a name");
          control("plan-update", { id: row.key, changes: { name: answer.slice(0, 48) } });
          state.status = `Renamed to ${answer}`;
        });
        return "Type the new name";
      case 6: {
        if (state.confirm !== row.key) {
          state.confirm = row.key;
          return `Press Delete again to delete ${row.label}`;
        }
        state.confirm = null;
        control("plan-delete", { id: row.key });
        state.selected[TAB.PLANS] = null;
        return `Deleted ${row.label}`;
      }
      default:
        return null;
    }
  }

  /** A plan from the bots in the game now: one row per script, parameters and place. */
  function planOfBots(name) {
    const groups = new Map();
    for (const bot of control("list")) {
      const location = { x: bot.at.x, y: bot.at.y, z: bot.at.z };
      const key = JSON.stringify([bot.script.id, bot.script.params, Math.round(location.x / 16), Math.round(location.y / 16), location.z]);
      const group = groups.get(key) ?? { script: bot.script.id, count: 0, params: bot.script.params, location };
      group.count += 1;
      groups.set(key, group);
    }
    const rows = [...groups.values()].slice(0, 12);
    if (!rows.length) throw new Error("No bots in the game to save");
    return { id: freshPlanId(name), name: String(name).slice(0, 48), description: "Saved from Bots", rows };
  }

  return { open, clickTab, searchRequest, clickRow, clickField, clickButton, render, sessionOf, planOfBots };
}

module.exports = { scriptRows, planRows, matches, registerBotsWindow, makeHandlers, INTERFACE, sessions, GROUP_ID };
