# Addins

Custom content for this server lives here, outside TSPS main: a new skill, boss, item, area or rule, or a changed version of something that exists. One addin is one folder with everything it needs: server code, data, cache assets, client code, bot scripts and plans.

An addin never changes a file of main. It only has files of its own, and the engine combines them with main in memory when the server starts and when the client is built. Without the addin, main works as before.

| Folder | What |
|---|---|
| `engine/` | The addin engine. Part of main. |
| `installed/` | Your addins. Ignored by git, so your checkout stays clean. |

## Install, update and remove

- **Install:** copy the addin's folder to `addins/installed/<name>/` and restart the server. Does it have client files? Build the client again too (`cd client && yarn build`). Addins of others are in [tsps-plugins](https://github.com/RSPSApp/tsps-plugins), in `addins/`.
- **Update:** replace the folder, and do the same.
- **Remove:** delete the folder, and do the same. Players keep what they had of it in their saves: items show without a name, and work again when you put the addin back. Keep `installed/ids.json`, or the numbers in those saves can come to mean something else.

An addin runs with the same rights as the server. Read what you install.

| You changed | Do this |
|---|---|
| Bot scripts, bot plans | Reload them (`::bot reload`, or the agent MCP's `reload_scripts`) |
| Data, cache assets, other server code | Restart the server |
| Client files | Build the client again and refresh |

## Commands

Run these in the root of the repo.

| Command | What it does |
|---|---|
| `yarn addin new <name>` | Makes a new addin |
| `yarn addin list` | Shows every addin and whether it is on |
| `yarn addin check [name]` | Says what is wrong, without starting the server |
| `yarn addin test [name]` | Runs the addin's own tests, with the addins on |
| `yarn addin lock <name>` | Remembers the version of main that the addin was tested with |

## When something is wrong

The server always starts. An addin with an error is off as a whole, and the server says so at the start, with the reason. An addin that breaks while the server starts is off from the next start on, until you change it; `installed/state.json` remembers that. When main changed something that an addin extends or replaces, you get a warning and the addin stays on.

**Two addins change the same thing?** Then main's own version runs, and the server says which part it is. You choose in `installed/config.json`:

```json
{
  "choices": { "server/plugins/minigames/Barrows.plugin.js#rollRewards": "barrows-tokens" },
  "off": ["another-addin"]
}
```

`off` turns an addin off without removing it. When both addins name the part in `stacks` in their `addin.json`, both run, one after the other.

`TSPS_ADDINS=off` starts the server without any addin.

## The client

Your own client build has the client files of your addins. Other clients can still connect: they get the items, NPCs, objects and images, because the server sends those, but not the client code. When an addin needs its client code (`"client": "required"`), players with another client see a message about it at login.

Client plugins that a player chooses for themselves are something else: those are in the Plugin Hub.

## Make one

Start with the [`tsps-addins` skill](../.agents/skills/tsps-addins/SKILL.md); it's written for agents and people. What each kind of file can do and every format is in [formats](../.agents/skills/tsps-addins/references/formats.md). Three working examples are in [tsps-plugins](https://github.com/RSPSApp/tsps-plugins/tree/main/addins): `barrows-tokens`, `locked-door` and `summoning`.
