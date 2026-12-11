"use strict";

// ::bots: the BotScripts control window (layout: Layout.BotsWindow.BotScripts.js). Four tabs:
//
//   Bots      every BotScripts bot (Living World accounts too, with the job they play now), and
//             you when a script runs on you: a bot's script and its
//             parameters, changed live (a choice or yes/no flips on click, anything else is typed),
//             Hold / Release, Log out, All out.
//   Scripts   every bot script with a draft of its parameters to edit before deploying, and who
//             runs it: new bots where you stand (how many), you, or another player by name. Run
//             through an automatic plan (sdk.plan.run), so it shows in Plans and Stop logs it out.
//             Trigger / Arm / Ask first arm the script on its own: a saved automatic plan with
//             that trigger, its place and count from the plan that uses the trigger.
//   Plans     bot plans (sdk.plan): set a plan's variables (how many of each kind, where,
//             which persona) and, under them, each row: its count and every parameter of its script
//             (a "$variable" one edits that variable; others change the row for this deploy, and
//             arming saves them into the plan), pick who runs it (new bots here, you, or players by name: each takes one
//             bot's place and runs its script on itself), deploy, stop, delete, and Save bots, which saves the bots in the game
//             now as a plan. A plan with a trigger (a minigame's: a real player waiting) also has
//             Trigger (Arm / Disarm: its bots then log in when the trigger fires, with the variables
//             as set here) and Ask first (the waiting player is asked "Fill the game up with bots?").
//   Me        Auto-skill, after the Living World bots' window: pick a skill, then one of its jobs
//             (nearest first, with how far and which way), where to do it and at what pace, Start.
//             It runs the skilling script on you; Stop ends it.
//
// The window only asks BotScripts' control surface (Control.BotScripts actions); everything it
// shows is text or a pre-built variant shown or hidden. Each player's state lives in a WeakMap,
// every click is checked against the open window, and a typed answer is only taken for the
// prompt that asked it.

const path = require("node:path");
const fs = require("node:fs");
const L = require("./Layout.BotsWindow.BotScripts");

const { GROUP_ID, MAIN_MODAL_UID, FRAME_SCRIPT, COMPONENT: K, TAB, TABS, ROW, FIELD, PAGE_BUTTONS, FONT, uid, fit } = L;

const INTERFACE = L.buildInterface();
const sessions = new WeakMap();
const MAX_NEW_BOTS = 50;
const TARGETS = Object.freeze(["New bots", "Me", "A player"]);
const SKILLS = Object.freeze(["woodcutting", "mining", "fishing"]);
const capital = (text) => String(text ?? "").replace(/^./, (ch) => ch.toUpperCase());
const pretty = (id) => capital(String(id ?? "").replace(/_/g, " "));

// Where each skilling routine is played (the Living World's live jobs), for Me's distances.
let jobPlaces = null;
function placesOfRoutines() {
  if (jobPlaces) return jobPlaces;
  jobPlaces = new Map();
  try {
    const file = path.join(__dirname, "..", "living", "data", "live-jobs.json");
    for (const job of Object.values(JSON.parse(fs.readFileSync(file, "utf8")).routines ?? {})) {
      if (job?.routine && Array.isArray(job.at) && !jobPlaces.has(job.routine)) jobPlaces.set(job.routine, { x: job.at[0], y: job.at[1], z: job.at[2] ?? 0 });
    }
  } catch {
    // no places: Me shows jobs without distances
  }
  return jobPlaces;
}

function direction(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) <= 2) return "";
  const ns = dy > Math.abs(dx) / 2 ? "N" : dy < -Math.abs(dx) / 2 ? "S" : "";
  const ew = dx > Math.abs(dy) / 2 ? "E" : dx < -Math.abs(dy) / 2 ? "W" : "";
  return ns + ew;
}

const valueText = (value) => {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(",") : "-";
  if (typeof value === "object" && "x" in value) return `${value.x} ${value.y}`;
  return String(value);
};

/** Registers the window; `control(action, args)` runs a BotScripts control action. Returns open(player). */
function registerBotsWindow(api, control, deps = {}) {
  if (typeof api.registerCustomInterface !== "function") return null;
  api.registerCustomInterface(INTERFACE);
  const ctx = { api, control, routines: deps.routines ?? (() => []), skillLevel: deps.skillLevel ?? (() => 1) };
  const handlers = makeHandlers(ctx);
  api.onInterfaceActionButton(K.TAB_LABEL.map(uid), handlers.clickTab);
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

/** The scripts grouped by kind, each group under a header row that cannot be selected. */
function scriptRows(scripts) {
  const rows = [];
  for (const [id, title] of GROUPS) {
    const own = scripts.filter((script) => groupOf(script) === id).sort((a, b) => a.name.localeCompare(b.name));
    if (!own.length) continue;
    rows.push({ key: `#${id}`, label: title, detail: `${own.length}`, header: true });
    for (const script of own) rows.push({ key: script.id, label: script.name, detail: script.id, script });
  }
  return rows;
}

/** One line of the parameters usually changed: the first few, with their defaults. */
function usuallySet(script) {
  const shown = Object.entries(script.params ?? {}).slice(0, 3).map(([key, spec]) => (spec.default === undefined || spec.default === "" ? key : `${key}=${spec.default}`));
  return shown.join(", ");
}

function makeHandlers(ctx) {
  const { control } = ctx;
  const sessionOf = (player) => (player.getInterfaceId?.() === GROUP_ID ? sessions.get(player) ?? null : null);
  const send = (player, component, value) => player.getPacketSender().sendString(String(value ?? ""), uid(component));
  const show = (player, component, visible) => player.getPacketSender().sendInterfaceDisplayState(uid(component), !visible);
  const say = (player, state, message) => {
    state.status = message;
    send(player, K.STATUS, message);
  };
  const me = (player) => player.getUsername();

  // ---------------------------------------------------------------------------------------
  // Pages: each builds the list rows, the selected row's fields and the footer.
  // ---------------------------------------------------------------------------------------

  const pages = {
    [TAB.BOTS]: {
      head: "Bots in the game",
      rows(player) {
        const rows = control("list").map((bot) => ({ key: bot.username, label: bot.name, detail: bot.playing?.script ?? bot.script.id, bot }));
        const mine = control("playing", { username: me(player) });
        if (mine.run?.status === "running") rows.unshift({ key: me(player), label: "You", detail: mine.run.name ?? "", you: mine });
        return rows;
      },
      inspect(state, row) {
        if (!row) return { title: "No bot selected", subtitle: "Deploy bots from Scripts or Plans", fields: [] };
        if (row.you) {
          return { title: "You", subtitle: `Running ${row.you.run.name}`, fields: [{ kind: "info", label: "Started by", value: row.you.run.origin ?? "you" }] };
        }
        const { bot } = row;
        const script = scriptOf(bot.script.id);
        const fields = [{ kind: "script", label: "Script", value: bot.script.id }];
        for (const [key, spec] of Object.entries(script?.params ?? {})) {
          fields.push({ kind: "param", key, spec, label: spec.label ?? key, value: bot.script.params[key] });
        }
        const subtitle = bot.takeover ? `Held (${bot.takeover.by})` : bot.playing ? bot.playing.label : bot.state;
        return { title: bot.name, subtitle, fields };
      },
      buttons(state, row) {
        if (!row) return [null, null, 0];
        if (row.you) return [null, 1, 0];
        return [row.bot.takeover ? 1 : 0, 0, 0];
      },
    },
    [TAB.SCRIPTS]: {
      head: "Bot scripts",
      rows: () => scriptRows(control("scripts")),
      inspect(state, row) {
        if (!row) return { title: "No script selected", subtitle: "Pick a script to set it up", fields: [] };
        const draft = draftOf(state, row.script);
        const fields = [{ kind: "target", label: "Run on", value: TARGETS[draft.target] }];
        if (draft.target === 0) fields.push({ kind: "count", label: "How many", value: draft.count });
        if (draft.target === 2) fields.push({ kind: "player", label: "Player", value: draft.player || "(type a name)" });
        const usual = usuallySet(row.script);
        if (usual) fields.push({ kind: "info", label: "Usually set", value: usual });
        for (const [key, spec] of Object.entries(row.script.params ?? {})) {
          fields.push({ kind: "param", key, spec, label: spec.label ?? key, value: draft.params[key] ?? spec.default });
        }
        // Below its parameters: arm instead of running now: a saved automatic plan of this script with the trigger.
        const armed = scriptArmed(row.script.id);
        if (armed || draft.trigger) {
          fields.push({ kind: "strigger", label: "Trigger", value: armed ? armed.trigger.id : draft.trigger });
          fields.push({ kind: "sarm", label: "Arm", value: armed ? `Armed${armed.armed?.ask ? ", asks" : ""} (disarm)` : "Off (click: arm)" });
          fields.push({ kind: "sask", label: "Ask first", value: (draft.ask ?? armed?.armed?.ask ?? defaultAsk(row.script.id, draft.trigger)) ? "Yes" : "No" });
        } else {
          fields.push({ kind: "strigger", label: "Trigger", value: "None (click)" });
        }
        return { title: row.script.name, subtitle: fit(FONT.BODY, row.script.description, 178), fields };
      },
      buttons: (state, row) => (row ? [0, 0, null] : [null, null, null]),
    },
    [TAB.PLANS]: {
      head: "Bot plans",
      rows: () => control("plans").map((plan) => ({
        key: plan.id, label: plan.name,
        detail: plan.deployed ? "deployed" : plan.armed ? "armed" : `${plan.rows.reduce((sum, entry) => sum + (typeof entry.count === "number" ? entry.count : 0), 0)} bots`, plan,
      })),
      inspect(state, row, player) {
        if (!row) return { title: "No plan selected", subtitle: "Save bots makes one from the game", fields: [] };
        // (each row's parameters are listed below the plan's own fields)
        const draft = draftOf(state, { id: `plan:${row.plan.id}` });
        const variables = Object.entries(row.plan.variables ?? {}).map(([key, spec]) => ({ kind: "param", key, spec, label: spec.label ?? key, value: draft.params[key] ?? spec.default }));
        // What a deployment would log in, with the variables and row changes as set here: nothing starts until Deploy.
        const onPlayers = draft.target !== 0;
        const names = draft.target === 1 ? [me(player)] : draft.player.split(",").map((name) => name.trim()).filter(Boolean);
        const changed = rowsOf(row.plan, draft);
        let preview;
        try {
          preview = control("plan-preview", { id: row.plan.id, location: here(player), variables: draft.params, rows: changed ?? undefined, players: onPlayers ? names : undefined });
        } catch (error) {
          preview = { rows: [], bots: 0, players: 0, problems: [error.message] };
        }
        // Each row: its script and count (or players), then every parameter its script takes, as
        // the plan sets it (a "$variable" shows and edits that plan variable).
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
        if (draft.target === 2) where.push({ kind: "player", label: "Players", value: draft.player || "(type names, comma apart)" });
        // Arm instead of deploying now: the plan's trigger logs its bots in when it fires.
        const trigger = row.plan.trigger
          ? [
            { kind: "arm", label: "Trigger", value: row.plan.armed ? `Armed${row.plan.armed.ask ? ", asks first" : ""} (click: disarm)` : "Off (click: arm)" },
            { kind: "ask", label: "Ask first", value: askOf(draft, row.plan) ? "Yes" : "No" },
          ]
          : [];
        const fields = [...trigger, ...where, ...variables, ...rows];
        const total = preview.players ? `${preview.bots} bots + ${preview.players} players` : `${preview.bots} bots`;
        const subtitle = row.plan.deployed ? `Deployed: ${row.plan.deployed.bots.length} bots${row.plan.deployed.players?.length ? ` + ${row.plan.deployed.players.length} players` : ""}`
          : preview.problems.length ? `Would not deploy: ${preview.problems[0]}`
            : `Deploy logs in ${total}${row.plan.description ? `. ${row.plan.description}` : ""}`;
        return { title: row.plan.name, subtitle, fields };
      },
      buttons: (state, row) => (row ? [row.plan.deployed ? 1 : 0, 0, 0] : [null, null, 0]),
    },
    [TAB.ME]: {
      head: "Me: Auto-skill (a skill)",
      rows(player) {
        const routines = ctx.routines();
        return SKILLS.map((skill) => {
          const jobs = routines.filter((routine) => routine.skill === skill);
          return { key: skill, label: capital(skill), detail: `${jobs.length} jobs`, jobs };
        }).filter((row) => row.jobs.length);
      },
      inspect(state, row, player) {
        const mine = control("playing", { username: me(player) });
        const running = mine.run?.status === "running" ? `Script on you: ${mine.run.name} (Stop ends it)` : "Bot yourself: pick a skill, then a job. Any other script runs on you from Scripts > Run on > Me";
        if (!row) return { title: "Auto-skill", subtitle: running, fields: [] };
        const level = ctx.skillLevel(player, row.key);
        const at = player.getLocation();
        const here = { x: at.getX(), y: at.getY() };
        const places = placesOfRoutines();
        const jobs = row.jobs.map((job) => {
          const place = places.get(job.id);
          const distance = place ? Math.max(Math.abs(place.x - here.x), Math.abs(place.y - here.y)) : Infinity;
          return { job, place, distance };
        }).sort((a, b) => a.distance - b.distance || a.job.level - b.job.level);
        state.me.skill = row.key;
        const fields = jobs.map(({ job, place, distance }) => ({
          kind: "job", routine: job.id, label: pretty(job.id), checked: state.me.routine === job.id,
          value: job.level > level ? `lvl ${job.level}` : place ? `${distance} ${direction(here, place)}`.trim() : "",
          tooLow: job.level > level,
        }));
        fields.push({ kind: "where", label: "Where", value: state.me.where === "here" ? "Here" : "Its spot" });
        fields.push({ kind: "pace", label: "Pace", value: capital(state.me.pace) });
        return { title: capital(row.key), subtitle: running, fields };
      },
      buttons(state, row, player) {
        const running = control("playing", { username: me(player) }).run?.status === "running";
        return [running ? 1 : 0, running ? 0 : null, null];
      },
    },
  };

  const scriptOf = (id) => control("scripts").find((script) => script.id === id) ?? null;

  /** Whether arming a plan asks the waiting player first: the draft's choice, else how it is armed, else the plan's. */
  const askOf = (draft, plan) => draft.ask ?? plan.armed?.ask ?? plan.trigger?.ask === true;

  /** The saved automatic plan that arms `script` on its own, if any. */
  const scriptArmed = (script) => control("plans").find((plan) => plan.auto && plan.trigger && plan.armed && plan.rows[0]?.script === script) ?? null;
  const scriptTriggers = (script) => control("script-triggers", { script });
  const defaultAsk = (script, trigger) => scriptTriggers(script).find((entry) => entry.id === trigger)?.ask === true;

  /**
   * A plan's rows with the row counts and script parameters changed in the draft, or null when
   * none is (the plan's own rows then).
   */
  function rowsOf(plan, draft) {
    const counts = draft.rowCounts ?? {};
    const params = draft.rowParams ?? {};
    if (!Object.keys(counts).length && !Object.keys(params).length) return null;
    return plan.rows.map((row, index) => {
      const { deployed: _d, ...clean } = row;
      return { ...clean, ...(counts[index] !== undefined ? { count: counts[index] } : {}), params: { ...(row.params ?? {}), ...(params[index] ?? {}) } };
    });
  }

  /** What a draft belongs to: the selected script, or the selected plan. */
  const subjectOf = (state, row) => (state.tab === TAB.PLANS ? { id: `plan:${row.key}` } : row.script);

  function draftOf(state, script) {
    let draft = state.drafts.get(script.id);
    if (!draft) {
      draft = { target: 0, count: 1, player: "", params: {} };
      state.drafts.set(script.id, draft);
    }
    return draft;
  }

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
      rows = page.rows(player);
    } catch (error) {
      rows = [];
      state.status = error.message;
    }
    state.rows = rows.slice(0, ROW.slots);
    const more = rows.length > ROW.slots ? ` (${ROW.slots} of ${rows.length})` : "";
    send(player, K.LIST_HEAD, fit(FONT.BOLD, `${page.head}${more}`, L.LIST.width));
    const selected = state.rows.find((row) => row.key === state.selected[state.tab]) ?? null;
    if (!selected) state.selected[state.tab] = null;
    for (let slot = 0; slot < ROW.slots; slot++) {
      const row = state.rows[slot];
      show(player, K.ROW_BAND[slot], !!row);
      show(player, K.ROW_SELECTED[slot], !!row && row === selected);
      show(player, K.ROW_LABEL[slot], !!row);
      show(player, K.ROW_DETAIL[slot], !!row);
      if (!row) continue;
      send(player, K.ROW_LABEL[slot], fit(FONT.BODY, row.label, 96));
      send(player, K.ROW_DETAIL[slot], fit(FONT.SMALL, row.detail, 54));
    }
    send(player, K.LIST_HEIGHT, Math.max(L.LIST.view.height, state.rows.length * ROW.height));
    if (!state.rows.length) send(player, K.LIST_HEAD, fit(FONT.BOLD, `${page.head}: none`, L.LIST.width));

    let view;
    try {
      view = page.inspect(state, selected, player);
    } catch (error) {
      view = { title: "Error", subtitle: fit(FONT.BODY, error.message, 178), fields: [] };
    }
    state.fields = view.fields.slice(0, FIELD.slots);
    send(player, K.TITLE, fit(FONT.BOLD, view.title, L.INSPECT.width));
    send(player, K.SUBTITLE, fit(FONT.BODY, view.subtitle ?? "", L.INSPECT.width));
    for (let slot = 0; slot < FIELD.slots; slot++) {
      const field = state.fields[slot];
      const check = field?.kind === "job";
      show(player, K.FIELD_BAND[slot], !!field);
      show(player, K.FIELD_LABEL[slot], !!field);
      show(player, K.FIELD_VALUE[slot], !!field);
      show(player, K.FIELD_CHECK_OFF[slot], check && !field.checked);
      show(player, K.FIELD_CHECK_ON[slot], check && field.checked);
      if (!field) continue;
      send(player, K.FIELD_LABEL[slot], fit(FONT.BODY, field.label, 78));
      const value = field.tooLow ? `<col=9f9f9f>${field.value}</col>` : valueText(field.value);
      send(player, K.FIELD_VALUE[slot], field.tooLow ? value : fit(FONT.BODY, value, 54));
    }
    send(player, K.INSPECT_HEIGHT, Math.max(L.INSPECT.view.height, state.fields.length * FIELD.height));

    const buttons = page.buttons(state, selected, player);
    for (const [pageIndex, slots] of Object.entries(PAGE_BUTTONS)) {
      slots.forEach((variants, slot) => variants.forEach((_, variant) => {
        const visible = Number(pageIndex) === state.tab && buttons[slot] === variant;
        show(player, K.BUTTON_LABEL[pageIndex][slot][variant], visible);
      }));
    }
    send(player, K.STATUS, state.status ?? "");
  }

  function open(player, tab = TAB.BOTS) {
    const state = sessions.get(player) ?? {
      tab, selected: {}, drafts: new Map(), me: { routine: null, where: "spot", pace: "bot", skill: null },
      rows: [], fields: [], prompt: null, status: "",
    };
    state.tab = tab;
    state.prompt = null;
    sessions.set(player, state);
    player.setInterfaceId(GROUP_ID);
    player.getPacketSender().sendSubInterface(MAIN_MODAL_UID, GROUP_ID, 0, {
      postScripts: [{ scriptId: FRAME_SCRIPT, args: [uid(K.FRAME), "BotScripts"] }],
    });
    state.status = "";
    render(player, state);
    return true;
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
    state.status = "";
    render(player, state);
    return true;
  }

  function clickRow({ player, buttonId }) {
    const state = sessionOf(player);
    if (!state) return false;
    const row = state.rows[K.ROW_BAND.indexOf(buttonId & 0xffff)];
    if (!row || row.header) return true;
    state.selected[state.tab] = row.key;
    state.prompt = null;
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

  /** Sets a parameter on what the tab edits: a running bot (live) or a script draft. */
  function setParam(player, state, field, value) {
    const row = state.rows.find((entry) => entry.key === state.selected[state.tab]);
    if (state.tab === TAB.BOTS) {
      control("params", { username: row.key, params: { [field.key]: value } });
      state.status = `${row.label}: ${field.label} is now ${valueText(value)}`;
    } else if (state.tab === TAB.SCRIPTS || state.tab === TAB.PLANS) {
      const draft = draftOf(state, state.tab === TAB.SCRIPTS ? row.script : { id: `plan:${row.plan.id}` });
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
  }

  function clickField({ player, buttonId, opId, option }) {
    const state = sessionOf(player);
    if (!state) return false;
    const field = state.fields[K.FIELD_BAND.indexOf(buttonId & 0xffff)];
    if (!field) return true;
    const reset = opId === 2 || option === "Reset";
    const row = state.rows.find((entry) => entry.key === state.selected[state.tab]);
    try {
      switch (field.kind) {
        case "param": {
          const { spec } = field;
          if (reset) setParam(player, state, field, state.tab === TAB.BOTS ? spec.default : undefined);
          else if (spec.type === "boolean" || spec.type === "choice") setParam(player, state, field, cycle(spec, field.value));
          else if (spec.type === "tile") {
            const at = player.getLocation();
            setParam(player, state, field, { x: at.getX(), y: at.getY(), z: at.getZ() });
            state.status = `${field.label}: where you stand`;
          } else {
            ask(player, state, `${field.label}${spec.min !== undefined ? ` (${spec.min}-${spec.max})` : ""}:`, (answer) => {
              const value = spec.type === "number" ? Number(answer) : spec.type === "list" ? answer.split(",").map((part) => part.trim()).filter(Boolean) : answer;
              if (spec.type === "number" && !Number.isFinite(value)) throw new Error(`${field.label} must be a number`);
              setParam(player, state, field, value);
            });
            return true;
          }
          break;
        }
        case "script":
          ask(player, state, "New script for this bot:", (answer) => {
            control("assign", { username: row.key, script: answer });
            state.status = `${row.label} now runs ${answer}`;
          });
          return true;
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
          if (scriptArmed(row.script.id)) {
            state.status = "Disarm it first to pick another trigger";
            break;
          }
          const draft = draftOf(state, row.script);
          const ids = [null, ...scriptTriggers(row.script.id).map((entry) => entry.id)];
          draft.trigger = reset ? null : ids[(ids.indexOf(draft.trigger ?? null) + 1) % ids.length];
          draft.ask = undefined;
          // The field is narrow: the status line names the trigger in full.
          state.status = draft.trigger ? `Trigger: ${draft.trigger} (click Arm to arm ${row.script.id} with it)` : "No trigger: Run starts it now";
          break;
        }
        case "sarm": {
          const armed = scriptArmed(row.script.id);
          if (armed) {
            const result = control("script-disarm", { script: row.script.id });
            state.status = `${row.script.id} disarmed${result.removed.length ? `: ${result.removed.length} bots logged out` : ""}`;
          } else {
            const draft = draftOf(state, row.script);
            const plan = control("script-arm", {
              script: row.script.id, trigger: draft.trigger, params: draft.params, location: here(player),
              ask: draft.ask, ...(draft.countSet ? { count: draft.count } : {}),
            });
            state.status = `${row.script.id} armed with ${plan.trigger.id}${plan.armed?.ask ? " (asks first)" : ""}: plan ${plan.id}`;
          }
          break;
        }
        case "sask": {
          const draft = draftOf(state, row.script);
          const armed = scriptArmed(row.script.id);
          const now = draft.ask ?? armed?.armed?.ask ?? defaultAsk(row.script.id, draft.trigger ?? armed?.trigger.id);
          draft.ask = reset ? undefined : !now;
          if (armed) control("plan-arm", { id: armed.id, ask: draft.ask ?? defaultAsk(row.script.id, armed.trigger.id) });
          break;
        }
        case "arm": {
          if (row.plan.armed) {
            const result = control("plan-disarm", { id: row.key });
            state.status = `${row.label} disarmed${result.removed.length ? `: ${result.removed.length} bots logged out` : ""}`;
          } else {
            const draft = draftOf(state, subjectOf(state, row));
            // Arming runs the plan as saved: row changes made here are saved into it first.
            const changed = rowsOf(row.plan, draft);
            if (changed) {
              control("plan-update", { id: row.key, changes: { rows: changed } });
              draft.rowCounts = {};
              draft.rowParams = {};
            }
            control("plan-arm", { id: row.key, variables: draft.params, ask: askOf(draft, row.plan) });
            state.status = `${row.label} armed${changed ? " (row changes saved)" : ""}: its bots come when a player waits${askOf(draft, row.plan) ? " (and says yes)" : ""}`;
          }
          break;
        }
        case "ask": {
          const draft = draftOf(state, subjectOf(state, row));
          draft.ask = reset ? undefined : !askOf(draft, row.plan);
          // Armed already: armed again with the new answer (and the variables it was armed with).
          if (row.plan.armed) control("plan-arm", { id: row.key, variables: row.plan.armed.variables, ask: askOf(draft, row.plan) });
          break;
        }
        case "player":
          ask(player, state, state.tab === TAB.PLANS ? "Player names (comma apart):" : "Player name:", (answer) => { draftOf(state, subjectOf(state, row)).player = answer; });
          return true;
        case "job":
          if (field.tooLow) state.status = `You need level ${field.value.replace(/\D/g, "")} for that`;
          else state.me.routine = state.me.routine === field.routine ? null : field.routine;
          break;
        case "where":
          state.me.where = state.me.where === "here" ? "spot" : "here";
          break;
        case "pace":
          state.me.pace = state.me.pace === "human" ? "bot" : "human";
          break;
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
    const row = state.rows.find((entry) => entry.key === state.selected[state.tab]) ?? null;
    state.prompt = null;
    try {
      state.status = press(player, state, slot, variant, row) ?? state.status;
    } catch (error) {
      state.status = error.message;
    }
    render(player, state);
    return true;
  }

  const here = (player) => {
    const at = player.getLocation();
    return { x: at.getX(), y: at.getY(), z: at.getZ() };
  };

  function press(player, state, slot, variant, row) {
    switch (state.tab) {
      case TAB.BOTS:
        if (slot === 2) return `Logged out ${control("removeall").removed.length} bots`;
        if (!row) return "Select a bot first";
        if (row.you) {
          control("unplay", { username: me(player) });
          return "Stopped your script";
        }
        if (slot === 0) {
          control(variant === 0 ? "hold" : "release", { username: row.key });
          return variant === 0 ? `${row.label} holds still` : `${row.label} runs its script again`;
        }
        control("remove", { username: row.key });
        state.selected[TAB.BOTS] = null;
        return `Logged out ${row.label}`;
      case TAB.SCRIPTS: {
        if (!row) return "Select a script first";
        const draft = draftOf(state, row.script);
        if (slot === 1) {
          state.drafts.delete(row.script.id);
          return "Back to the script's defaults";
        }
        if (draft.target === 0) {
          const result = control("deploy", { script: row.script.id, count: draft.count, params: draft.params, location: here(player), source: "bots" });
          return `Logged in ${result.spawned.length} on ${row.script.id} (plan ${result.plan})`;
        }
        const username = draft.target === 1 ? me(player) : draft.player;
        if (!username) return "Type the player's name first (Player row)";
        control("play", { username, script: row.script.id, params: draft.params, origin: "bots" });
        return draft.target === 1 ? `You now run ${row.script.id}` : `${username} now runs ${row.script.id}`;
      }
      case TAB.PLANS:
        if (slot === 2) {
          ask(player, state, "Name for a plan of the bots in the game:", (answer) => {
            const plan = planOfBots(answer);
            control("plan-save", { plan });
            state.selected[TAB.PLANS] = plan.id;
            state.status = `Saved ${plan.name}: ${plan.rows.length} rows`;
          });
          return "Type a name for the plan";
        }
        if (!row) return "Select a plan first";
        if (slot === 1) {
          control("plan-delete", { id: row.key });
          state.selected[TAB.PLANS] = null;
          return `Deleted ${row.label}`;
        }
        if (variant === 1) {
          const stopped = control("plan-stop", { id: row.key });
          return `Stopped ${row.label}: ${stopped.removed.length} bots logged out`;
        }
        {
          const draft = draftOf(state, { id: `plan:${row.key}` });
          const players = draft.target === 0 ? null : draft.target === 1 ? [me(player)] : draft.player.split(",").map((name) => name.trim()).filter(Boolean);
          if (draft.target === 2 && !players.length) return "Type the players' names first (Players row)";
          const result = control("plan-deploy", { id: row.key, location: here(player), source: "bots", variables: draft.params, players, rows: rowsOf(row.plan, draft) ?? undefined });
          const who = result.players.length ? `${result.players.length} players` : `${result.bots.length} bots`;
          return `${row.label}: ${who}${result.problems.length ? `; ${result.problems[0]}` : ""}`;
        }
      case TAB.ME: {
        if (slot === 1) {
          control("unplay", { username: me(player) });
          return "Stopped";
        }
        if (!state.me.routine) return "Tick a job first";
        const place = placesOfRoutines().get(state.me.routine);
        const params = { routine: state.me.routine, pace: state.me.pace, ...(state.me.where === "spot" && place ? { area: place } : {}) };
        control("play", { username: me(player), script: "skilling", params, origin: "bots" });
        return `Auto-skill: ${pretty(state.me.routine)}`;
      }
      default:
        return null;
    }
  }

  /** A plan from the BotScripts bots in the game now: one row per script, parameters and place. */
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
    const id = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    if (!/^[a-z]/.test(id)) throw new Error("Start the name with a letter");
    return { id, name: String(name).slice(0, 48), description: "Saved from ::bots", rows };
  }

  return { open, clickTab, clickRow, clickField, clickButton, render, sessionOf, planOfBots };
}

module.exports = { scriptRows, usuallySet, registerBotsWindow, makeHandlers, INTERFACE, sessions, GROUP_ID };
