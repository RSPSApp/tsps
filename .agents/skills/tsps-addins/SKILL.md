---
name: tsps-addins
description: Start here for custom TSPS content that is not part of native OSRS - a new skill, boss, item, area, interface, client change, or a changed version of existing content. Create, change, test, update or publish an addin without editing TSPS main. Not for OSRS content that main is missing, or for bugs in main.
---

# TSPS addins: start here

An **addin** is one folder with everything custom content needs: server code, engine changes, data, cache assets, client code, bot scripts and plans. It never changes a file of TSPS main.

Read next, when you need it: [formats and file types](references/formats.md) (the level table per file type, folder structure, `addin.json`, how to write each level). For server owners: [`addins/README.md`](../../../addins/README.md). Working examples: `barrows-tokens`, `locked-door` and `summoning` in [`RSPSApp/tsps-plugins`](https://github.com/RSPSApp/tsps-plugins/tree/main/addins).

## Hard rules

1. **Never change, move or delete a file of TSPS main for an addin.** Work only in `addins/installed/<name>/`. Before you finish, `git status` in the TSPS checkout must be clean.
2. **Everything the addin needs is in the addin.** If something seems to need a change in main, extend the main file. If that is impossible, stop and report it as a gap in the engine.
3. **Use the smallest level that works:** add, extend, replace.
4. **Never invent numeric IDs.** Use names: `<addin>:<thing>`.
5. **Never include saves, secrets, `.env` files or server settings.**
6. **Never open an addin pull request on TSPS main.** Addins go to [`JP-oss23/tsps-addins`](https://github.com/JP-oss23/tsps-addins).
7. **Never claim something works that you didn't run.** List what you didn't test.

## Does it belong in an addin?

| Change | Where |
|---|---|
| Custom content: anything OSRS doesn't have | Addin |
| OSRS content that main is missing | TSPS main |
| A bug in main | TSPS main, as a separate pull request |
| Something an addin can't do | The addin engine, in TSPS main |
| An optional client feature for players | The client plugin hub |

If the user doesn't say it's custom, check: is it on the OSRS Wiki as normal game content? Then it belongs in main. If it's unclear, ask.

## The four levels

> **An addin never changes or deletes a file in TSPS main.** It only adds files, inside its own folder. The engine combines them with main when the server starts and when the client is built. Remove the addin, and main works as it did before.

- **Add:** a new file that main doesn't have. It works as if it were in main.
- **Extend:** main's file is still used, with your changes on top. You write only what's different, and your code can still call the original.
- **Replace:** main's file stays where it is but is no longer used. Yours is used everywhere instead, so it must provide everything other files need from it.
- **Turn off:** main's file stays where it is but is no longer used, and nothing takes its place.

**Use the smallest level that works:** add, then extend, then replace. The more of main you keep using, the more of its updates and fixes you get automatically.

What each level means per file type: [the table](references/formats.md#file-types).

## Choosing: quick guide

1. **New behaviour, and main already has a hook or event?** Add a plugin that uses it. Look in `server/src/main/typescript/elvarg/plugins/PluginTypes.ts`.
2. **No hook?** Extend the main method so it fires your event `<addin>:<event>`, and listen in a new file.
3. **Different behaviour of an existing method?** Extend that method. Call `main.super.x` unless you really want all of it gone.
4. **New shop or drop?** Extend main's JSON. **New spawns?** Give your own list with `api.registerDefinitionSource` (`npc_spawns`, `ground_items`, `object_spawns`): that also works on a server whose owner edited the map.
5. **Data only your addin uses?** Your own JSON.
6. **New item, NPC or object?** Add a cache row, usually with `copyFrom`.
7. **An existing item, NPC or object different everywhere?** Extend the cache row.
8. **One object in one place different?** Add a copy and place it on the map.
9. **Almost everything in a file different?** Replace it. Explain why in the README.

## Steps

### 1. Prepare
- Update TSPS main to the latest `main` and note the commit.
- Read `server/AGENTS.md` and `server/docs/agents/plugins.md`, and for assets `docs/custom-content.md` and `server/docs/agents/cache-editor.md`.
- Check [`JP-oss23/tsps-addins`](https://github.com/JP-oss23/tsps-addins) and the plugins in [`RSPSApp/tsps-plugins`](https://github.com/RSPSApp/tsps-plugins): does this addin already exist? Improve it instead of making a second one.

### 2. Look before you extend
- Read the whole main file, and search who else uses the method, value or row.
- Check whether other addins already change the same part.
- Changing the options of an existing object, NPC or item? Search for main code that uses that ID. It may still react to the click. Handle it first with `onBeforeObjectInteraction` or `onBeforeNpcInteraction`. For items, use a fitting hook such as `onCanUseItem` or `onCanEquip`, or extend main's code.

### 3. Build
- `yarn addin new <name>` creates the folder in `addins/installed/`.
- Start with the smallest version that works, then grow.
- Save data per player with `api.persistAttribute("<addin>:<key>", default)`.
- Give your events, attributes and IDs the addin's name as prefix.
- Bot scripts and plans: also use the [`tsps-bot-scripts`](../tsps-bot-scripts/SKILL.md) skill. The same rules apply in an addin; only the folder differs.
- Did you copy code from main for a replace? Keep its licence notice.

### 4. Test in TSPS main
Test in a real TSPS checkout, with the addin in `addins/installed/`.

1. **Check:** `yarn addin check <name>`. No errors, and understand every warning.
2. **Baseline:** run main's tests for the parts you touch **without** the addin, and write down what already fails.
3. **Own tests:** put them in `tests/<name>.test.cjs` and run `yarn addin test <name>`. It needs a built server (`cd server && yarn build`).
4. **Main's tests again,** with the addin on: `node --require ../addins/engine/testStart.cjs --test tests/<file>` in `server/`. A plain `node --test` runs without addins. Explain every difference from the baseline.
5. **Play it.** Start the server and use the agent MCP (`server/docs/agents/testing.md`) to do what a player would do. Loading without errors is not enough.
6. **Client files or new assets?** Build the client and look at it in the browser. Take a screenshot. The build doesn't check the types of an addin's TypeScript, so a mistake only shows when you use it.
7. **Remove test:** delete the addin and restart. The server starts without errors, and a player who used the addin can still log in.
8. **Reinstall test:** put it back. The player's addin data is still there.
9. **Main is clean:** `git status` shows no changes.

What must be restarted:

| Changed | Do |
|---|---|
| Bot scripts, plans | Reload |
| Data, cache assets, server code | Restart the server |
| Client files | Rebuild the client and refresh. With `yarn start`, a changed file rebuilds by itself; a new file or addin needs a new start |

Stop only servers you started yourself.

### 5. Finish
- `yarn addin lock <name>` records which version of main you tested with. Do this only **after** testing.
- Raise `version`: last number for fixes, middle for new content, first if players or other addins have to change something.
- Write the README: what it does, how to install it, what it changes in main and why, whether it needs the custom client, and known limits.

### 6. Pull request
**Where:** `JP-oss23/tsps-addins`, in `<name>/`. Not TSPS main, and not the client plugins repo.

- Ask the user before you open a pull request, unless they already asked for it.
- One addin per pull request.
- Copy only the addin folder: not `ids.json`, `config.json`, saves or build output.
- Describe in the pull request:
  1. What players get
  2. Every main file it extends, replaces or turns off, and why
  3. Engine and client changes, named separately
  4. The TSPS commit you tested with
  5. What you tested and the results, with screenshots for visible changes
  6. What you didn't test
- Found a bug in main, or a gap in the engine? Make a **separate** pull request to TSPS main, following its `CONTRIBUTING.md`. Don't hide a fix for main in an addin.

## Updating an addin after main changed

1. Update main, then run `yarn addin check <name>`.
2. For each warning, compare main's new version with the old one.
3. **Extended:** does your change still make sense? **Replaced:** copy main's fixes into your file. That is the price of replacing.
4. Does main now have the hook you added yourself? Use main's hook and remove your extension.
5. Test again, then run `yarn addin lock <name>` and raise the version.

## Common mistakes

| Mistake | Better |
|---|---|
| Replacing a file to change one method | Extend that method |
| Extending without `main.super` by accident | Call the original, unless you want it gone |
| Editing main "just for a test" | Extend it from the addin |
| Extending an ID when only one object should change | Add a copy |
| Adding a new ID and expecting main's behaviour | Link the behaviour yourself |
| Changing options without handling the click | Handle the click before main does |
| A new skill's experience kept only by main | Main saves skills by their place in a list, so also save it with `api.persistAttribute` (see `summoning`) |
| Running `lock` to make a warning go away | Look at what changed and test first |
| Copying main's JSON to add one row | Use `.extend.json` |

## Before you say it's done

- [ ] Nothing changed in TSPS main
- [ ] The smallest possible levels are used
- [ ] `yarn addin check` has no errors
- [ ] Own tests pass, and main's tests match the baseline
- [ ] Played on a running server, and in the client if something is visible
- [ ] Removing and reinstalling works
- [ ] README, version and lock are up to date
- [ ] You told the user what you didn't test
