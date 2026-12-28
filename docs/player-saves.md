# Player saves

How and when players are saved, the save history, and rolling players back.

## Backing up

Back up `data/saves/accounts.json` with the saves database and restore them together. It records which characters each account owns, lets alts log in with their primary's password, and keeps deleted character names reserved. See [character slots](./character-slots.md#back-it-up-with-the-saves).

## When a player is saved

Every save records why it happened (`PlayerPersistence.save(player, reason)`):

| Reason | When |
| --- | --- |
| `autosave` | Every 5–10 minutes while online (below) |
| `logout` | Logging out (`Player.onLogout`) |
| `disconnect` | A closed connection, including x-logs, of a player still in the world; the logout saves the final state again after combat |
| `shutdown` | A successful graceful stop or restart: Ctrl+C, online local-panel Stop/Restart, `::gameUpdate`, or POSIX SIGTERM/SIGHUP/SIGUSR2 (nodemon). Windows watch restarts are excluded; see below. |
| `tick-error` | Everyone, after a game tick throws |
| `trade` | Both players in one write (`saveTogether`), after a completed trade. A trade is called off, with both offers returned, when either of them couldn't be saved (`PlayerPersistence.checkSave`) |
| `grand-exchange` | A Grand Exchange offer changing |
| `doom`, `colosseum`, `gauntlet` | Starting (and for the Gauntlet, ending) a run, so the fee and items are on disk |
| `saveall`, `save` | `::saveall`, `::save` and other plugin saves |
| `quest-completion`, `diary-tier-completion`, `diary-tier-reward` | Final quest rewards, diary tiers and diary reward claims |
| `death`, `respawn`, `hardcore-death` | Item loss, respawn state and Hardcore downgrade (or, on a [Hardcore World](hardcore-worlds.md), the death that ends the life), after the death operation finishes |
| `hardcore-transfer` | A Hardcore World character transferring: its save copied into the account's main profile (`PlayerPersistence.copyProfile`) |
| `hardcore-reset` | A Hardcore World life ending (Reset, or after a Transfer): the Hardcore save unmade (`PlayerSave.unmake`) to the account's name, password and remembered logins, so the next login is a new character |
| `duel-settlement`, `rat-pits-settlement` | Both players in one write when one of them won the stake, after inventory and respawn changes; a stake placed or given back: each on their own |
| `loot-key`, `bounty-hunter-coffer`, `ring-of-wealth` | The defeated player and the one who got their loot key, coffer coins or the coins of an imbued ring of wealth, in one write with the `death` save |
| `christmas-cracker` | Both pullers in one write |
| `character-delete` | The history copy taken just before a character is deleted ([character slots](./character-slots.md)) |
| `reward-shop`, `slayer-points` | Non-coin shop purchases and Slayer points spent or earned |
| `bond-redemption`, `bond-conversion`, `bond-transfer` | Bond redemption/conversion, and both accounts of a donation in one write |
| `construction`, `wilderness-entry` | Changes to house rooms/furniture (coins a visitor puts in the tip jar or takes from a prize or treasure chest: the owner and the visitor in one write), and entering the Wilderness |
| `valuable-item-discard`, `rare-drop` | A stack worth at least 10m coins or a collection-log item; discarded untradeable/restricted items always qualify |
| `valuable-item-pickup` | A stack taken off the floor, by the same 10m or collection-log rule, with the players it came from |
| `linked`, `linked-players` | Stored along with a [linked](#players-linked-by-an-item) player's save; a group past the limit |
| `collection-log-unlock`, `mystery-box` | A new collection-log item and opening a mystery box |
| `grave-storage`, `death-retrieval`, `death-coffer`, `pet-insurance`, `pet-retrieval` | Death storage, retrieval fees and pet ownership/reclaim |
| `password-change`, `clan-roster`, `staff-punishment` | Password changes, social roster/permissions and account punishment changes |
| `container-reorder`, `bank-tab-collapse`, `bank-placeholder-clear`, `inventory-clear`, `bank-copy` | Container reordering, bank tab/placeholder cleanup and administrative container replacement |
| `achievement-tier-reward` | Claiming Combat Achievement tier rewards |
| `offline-purchase` | An external store using `PlayerPersistence.updateOffline` |

Content requests a save with `api.emitCustomEvent("persistence:save", { player, reason })`. When items
went straight from one player to another it names both, `{ players, reason }`, and they are stored in one
write (below, `requestSaveTogether`).
`SaveEvents` forwards that request to the backend's `requestSave`. Requests in the same operation
share one snapshot, taken after the operation completes, including its item, currency and attribute
changes. The snapshot is captured on the game thread; disk writes remain asynchronous. Shutdown
drains pending requests and waits for player and punishment writes. A failed disk write
cancels shutdown and logs an error; the operator must fix the failure and retry. A character whose own
save is refused doesn't: see [recovery files](#recovery-files). Save reasons are combined when
several events share a snapshot. An ordinary coin purchase or cheap tradeable discard adds no write, nor does
taking a cheap stack: its players are [linked](#players-linked-by-an-item) and stored together with their next save.

A player who has left the world is not saved again: the `logout` save, made even if a logout step fails, is their last
(`Player.hasLeftWorld`). A later save of them is logged and not written, so content must settle by the logout
hook, or use `updateOffline` afterwards. Grand Exchange offers stay in the save and complete at the next login.

### Players linked by an item

An item that goes through the floor or a shop's stock is stored together for the players it passed between, without a
write of its own (`SaveLinks`):

- **The giver is noted** on the stack or on the shop's stock of the item. Every stack `ItemOnGroundManager` registers for a
  player notes them: a drop, an item put on a table, what a full inventory gives back, fired ammunition, a trap. Death loot
  notes the one who died too. The note lasts until a save of the giver is stored. Splitting, merging or moving a stack keeps
  it. A spawn notes nobody.
- **Whoever takes or buys it is linked** with the givers who aren't stored since. The next save of any of them (autosave,
  logout, trade) stores all of them together, and the link is gone. Someone linked to two others joins them into one group.
- **The limit is 16 players** (`SaveLinks.LIMIT`). A group that grows past it is saved at once, in one write (of more
  than 16 when two groups join). A stack or stock
  with more than 16 givers has the first of them saved, and keeps the newest 16.
- **A linked player's own save error** is handled as for any other save. A trade is stored on both sides or neither.
- **A player who logs in again** before their last save is stored is stored once, in their present state.
- **Bots that are never saved** pass a link on: an item from a player, through a bot, to another player links the two players.
- **While a shutdown holds saves,** links are kept, so a shutdown that is called off stores those players together.

New content registers a floor stack for the player it came from. Where it is registered for somebody else, or with
`ItemOnGroundManager.register`, it calls `ItemOnGroundManager.cameFrom(player, stack)` as well. Content that takes a stack without
`transferToInventory` emits `ground-items:taken`.

### Items in an open window

Items in an open window are saved with the player: a trade offer, the price checker's items, a running Legacy Duel's
stake and a Rat Pits bet. The snapshot has them back in the inventory with their metadata, as closing the window
would; the live window is unchanged. Content that takes items out of the inventory and keeps them only in memory
adds them on `persistence:window-items` `{ player, items }`. The event is for saves only, never to give a live player
their items: what holds them still has them. Items the saved inventory has no room for (it can fill
up behind the price checker) are saved beside it in the `inventory:window-items` attribute, and
`OpenWindowItems.plugin.js` gives them back a tick after the login, on the ground if there is still no room.
An activity whose login clean-up takes its own items back emits `price-checker:remove-temporary-items`
`{ player, discard(id, item) }`, which removes them there and from the price checker.
A logout closes the windows before saving, and completed trades clear their offers first, so no item is counted twice.

What a player gets back another way when they leave is saved that way, on `persistence:snapshot`: armour on a Warriors'
Guild animator is with Shanomi, and the private King Black Dragon lair's fee is owed until the lair opens.

`persistence:can-save` `{ players, allowed: true }` turns `allowed` false when one of the players can't be saved as they are.
Content asks it before something changes hands, as a trade does: a Legacy Duel's stakes and a Rat Pits match's bets then go
back to their owners, and Group Storage moves nothing. Nor does giving a bond, pulling a Christmas cracker, or a guest's tip
or chest coins in a player-owned house. Group Storage and a clan's coffer are files of their own: each keeps a journal of
what it moved until the player's save is stored, and settles it as the server starts and at their login
(`server/docs/group-storage.md`).

A raid that fails for good takes what is in an open window with the rest of the player's items. `window-items:hold`
`{ player }` moves the price checker's items and the player's own trade offer into the inventory, and what doesn't fit
into `inventory:window-items`; the Tombs' `storeLost` and the Theatre's `storeAfterWipe` then send both to their chest.
`window-items:return` `{ player }` gives back what the raid let them keep and the inventory still has no room for.
A death does the same as it begins, and so does `PlayerDeathTask.loseItemsAsDeath` (a wipe in the Fractured Archive): the
items beside the inventory count for the kept slots, the grave, the floor or a retrieval service as the carried ones do
([items kept on death](items-kept-on-death.md)). A death that loses nothing gives them back after the respawn. Inside an
instance, where the floor goes with it, they wait for room in the inventory or for the player to leave.
A window that closes between the killing blow and the death's start (the trade partner declines or dies in the same tick)
leaves what doesn't fit beside the inventory for that death.

A player whose connection is gone while a fight, a death or a kill's rewards hold them in an instance
(`Player.isHeldInInstance`) keeps the same way what a closing window has no room for. A death or a failed raid takes it
from there with the rest; otherwise it comes back at the next login. When either side of a trade logs out, loses their
connection or dies, a partner in an instance gets what doesn't fit once there is room, or outside the instance.

`persistence:snapshot` `{ player, save }` runs last. A handler that sets another inventory (the PvP Arena, which
lends a character) replaces the window items with it. One that only takes items out edits the array it finds.

`await persistence.updateOffline(username, update, reason)` loads and updates a stored account,
queues the write through the same backend, and waits until that write is stored. Another character's
failed save doesn't fail it. When the save is refused or the disk fails, nothing of the update is stored and it can be made again. When the
writer thread is unavailable, the update stays queued and may still be written later: check the save before repeating it. `update` is a synchronous
mutation callback. Online accounts are refused: stores must deliver to their live player instead.
A login that has passed its password check but not yet entered the world isn't online yet: its
save was read already, so entering reads it again when an offline write for that name landed in
between (`offlineWriteMark`, `writtenOfflineSince`): `updateOffline`, `copyProfile` or a
rollback (`restoreSnapshot`). The write is kept, not overwritten by the login's next save; an
unmade save read then enters as a new character with its remembered logins, as at the password check.

For a journaled operation, `persistence.checkpoint(username, profile, change, publish, reason)`
commits a single character snapshot before updating the live character. Put the operation's
receipt in the same snapshot as the item or currency changes. The synchronous `change` callback
edits the proposed snapshot and returns false if no write is needed. After the commit,
`publish` applies the change to the live character in the same game turn. A checkpoint refuses
to proceed during login, while the other profile is online, while saves are held, or when
the character must be saved together with another player. Pending or failed writes also block
the commit. Leave regular gameplay saves on the asynchronous path.

No web-store receiver, high-value gambling/dicing system, bank PIN system, generic reward-casket
opener, jail system or collection reward-tier claim system exists in this checkout. When those
features are added, request saving after their successful mutation; use a 10m threshold for gambling.

A hard kill (`kill -9`, a power cut, `wsl --shutdown`) runs no shutdown save. It loses online changes since the latest completed save, plus any snapshots still queued for the writer.

While a shutdown runs, the world stands still and everyone is saved once, as they are:

- The tick under way finishes first; then no tick runs (`GameEngine.run`), so nothing in the world changes.
- Logins are refused with OSRS response 14, "The server is being updated.", also for a client already past its password. Packets change nothing: clicks wait for a turn, and a lost connection waits in the world.
- Plugins' `onServerShutdown` hooks run before the save and must finish on the spot: no task or later tick follows. They leave a dying player alone: [deaths under way](#deaths-under-way) are finished after them.
- After that save the backend holds any other save of a player (`PlayerPersistence.holdSaves`) until the process ends. A password change is refused; `updateOffline` still works.
- A second signal or shutdown request is ignored.
- If a character's save is refused for what it holds, their unsaved progress goes in a [recovery file](#recovery-files) and the shutdown goes on.
- A character's save that the disk failed earlier, a logout's included, is written once more, and a writer thread that gave up is started once more. If that works, nothing is cancelled.
- If the disk or the writer fails then too, a recovery file can't be written, or the writes take longer than 30 seconds, the shutdown is cancelled: the world ticks and accepts logins again, and saves asked for meanwhile are written (`resumeSaves`). The systemd unit (`server/deploy/systemd/elvarg-web-server.service`) allows a stop 60 seconds, so it doesn't end the process first; keep any other supervisor's limit above 30 seconds too.

`checkSave(player)` throws when a save of the player as they are now would be refused, and writes nothing.
`World.removeNow(player)` first sends `player:removing-now` `{ player }`. An activity that holds items of two players at once (a stake)
calls it off there, without a result, and gives each their own back; the ordinary logout hooks follow. `Player.isRemovingNow()` is true from then on.

A backend's `save` must return at once when `this.holdBack(player, reason)` is true, and `flush()` fails while a held save is missing.

A shutdown save stores players where they stand, without the logout steps, so nobody leaves their area or instance. A monster's death still running then doesn't count. Content inside an instance must put a player right at their next login (`leaveOnLogin` in `Cave.ShellbaneGryphon`: outside, unless a quest makes its copy again). What a logout ends without a hook of its own isn't restored at login: Tele Block and Vengeance (`PlayerSave.applyToPlayer`). A trip that only a logout would finish lands on `api.onServerShutdown` (`Ferries`, `CharterShips`, `KeldagrimMinecarts`, `MagicCarpets`), and must leave the player fit to play on in case the shutdown is cancelled. Where nobody may be left standing, only the save says another tile, on `persistence:snapshot` (`KeldagrimMinecarts`: a rider on the rails is saved beside them). A quest step the player has already done or paid for is finished with `settleAtShutdown` (`plugins/quests/QuestShutdown.js`); an item a quest holds for the moment is added on `persistence:window-items`, so every save has it.

Activities use the same two: a lit funeral pyre is finished and the experience for a boat part being fitted is given, while a pet rock on a pressure pad, a walking clockwork toy, a flatpack being made and the TokKul that leaving a TzHaar-Ket-Rak challenge would pay are in every save that keeps the player's current inventory. Where an activity lends a kit (Last Man Standing, a PvP Arena fight, the Gauntlet), the save holds the player's stored kit instead, and a rock left on a pad isn't in it.

### Deaths under way

A death takes several ticks, and none follow a stop, so `ShutdownDeaths.finish()` ends each one that takes items or a Hardcore status before the save. The wait before the animation is skipped: five steps at most, and one player's error doesn't touch another's.

- **Killed by a player** (or a death that counts as one, `PlayerDeathTask.costsAsPvp`): the victim keeps everything, worn items worn. A cat that follows them stays, and a boat they are aboard is docked at the port it last left, with its cargo. The killer's loot would lie on the floor, which isn't saved. This is a maintainer decision. The kill, the death and a lost Hardcore status count, and the killer gets no loot, loot key, coins, emblem or crate. Content that pays for a kill asks `PlayerDeathTask.allowsLoot`; content that takes something from the victim first asks `PlayerDeathTask.costsNothing(player)`.
- **Any other death** ends as usual: the grave or the retrieval service has what was lost. What it leaves on the floor for the player (supplies, an Ultimate Ironman's pile) goes back in the inventory; what has no room is given back at the next login (`Player.keepForNextLogin`). No bones are left.
- **After either**, the player leaves the area they died in, as a logout would have them do (`Player.leaveAreaBehind`), so the next login has them at the respawn, not at a boss room's door.
- **A safe death** (a minigame's, a duel's) is left as it is, and the activity's own shutdown hook and save rules apply: a stake goes back to each side.
- **A death that can't be finished** (it stops on an error): the player is saved as they were before it (`PlayerSave.saveAs`), so a half-made drop neither doubles nor loses an item. The log names them.
- A respawn that content makes in a later task doesn't come: the player is saved where they stand.
- When the shutdown is called off, these deaths are over and the players play on.

## Recovery files

A save can be refused for what it holds: an item amount that isn't a number, a missing skill level. That character's stored save then stays the previous one. When the server stops with such a character, everyone else is saved and the refused state is written to `data/saves/recovery/<time>-<random>.json` (beside the SQLite database, or beside the JSON backend's `characters` folder). It covers characters who are online and those whose logout save was refused. The log says `COULD NOT BE SAVED`, with the character and the file.

- **The file** is written to a temporary name, flushed, then renamed, and never replaces an earlier one. It has a checksum. It holds what a save holds, the password hash included: it is readable only by the server's user, git ignores it and nothing serves it. Don't share it.
- **Every way of stopping** does this: Ctrl+C, `::gameUpdate`, the panel, and `systemctl restart` (SIGTERM), as in a deploy. The files are written after the saves, within the same 30 seconds, so systemd's 60 seconds cover them. A shutdown cancelled later removes them again; one that can't be removed is named in the log. Remove it by hand, or its character is kept out after the next start.
- **The character can't log in** until their file is restored or dismissed, because playing on from the older stored save would make a restore impossible. See [below](#while-a-character-waits).
- **At startup** the log names each file neither restored nor dismissed, and its character.
- **The browser (IndexedDB) backend** has no recovery files: a refused save still cancels its shutdown.

To restore one, from `server/`:

```sh
systemctl stop rsps-game-server                 # stop the server first, however it runs
yarn saves:recover                              # the files neither restored nor dismissed
yarn saves:recover data/saves/recovery/<file>   # what would change
yarn saves:recover data/saves/recovery/<file> --apply
```

The character can log in again once the server has started. To leave the file unrestored instead, with the server running or not:

```sh
yarn saves:recover data/saves/recovery/<file> --dismiss
```

- **A dismissed file** is renamed to `.json.dismissed` and kept, but not used. The character logs in again at once, with their stored save: what they did after that save isn't part of it, so staff may have to put some of it right by hand. To take it back, stop the server and rename the file to `.json` before the character plays. `--database` or `--characters` applies here too.
- **A character that was never stored** can only be restored: `--dismiss` refuses their file.
- **When the stored save has changed** since the file was written, the script refuses: what they had then could come back beside what they have now, and what they did since would be undone. `--force` overrides this; compare the listed items first.
- **`--repair`** is needed when the state can't be stored as it is, which is usual. The first run lists each change: an invalid item slot is emptied, and an invalid position or skill value comes from the stored save (without one, it is a new character's). Give an emptied item back by hand if it was real.
- **The password and remembered logins** stay the stored ones.
- **`--apply`** first copies what it replaces: the database to `players-before-recovery-<time>.sqlite`, with the old save in the history as `pre-recovery`, or the JSON file to `recovery/before-recovery-<time>.json.bak`. It then renames the file to `.json.used`, so it can't be restored twice.
- **It refuses to run under a running server** (`players.sqlite.pid`, or `characters.pid` for the JSON backend).
- **`--database <path>`** or **`--characters <folder>`** points it at other saves.

A character that isn't restored keeps their previous save. Anything they traded or were given since then is only in the file, so restore it or check with the other player.

### While a character waits

- **A login** is refused after the password with OSRS response 24: "Your character is being restored. Please contact staff.", in the web client and in RuneLite. For a character that was never stored, the password is checked against the one in the file. The log names the character and the file, at most once in ten minutes for each character.
- **Only that character** is kept out: the account's other characters log in, by name or with the picker, and so does the same character on a world with another profile (league, Deadman, Hardcore). A changed display name makes no difference.
- **Offline updates** (`updateOffline`: a delivery, a rank, a new password) are stored and made to the file too, so a restore keeps them. The callback runs a second time for that, on the state in the file. When it can't be done, the update is still stored, the log says so, and the script then refuses the file without `--force`.
- **`copyProfile`** refuses to copy from or to them. After a `::rollback` of them the script refuses the file without `--force`: dismiss it.
- **Deleting the character** dismisses their files. A new character of that name starts clean.
- **A damaged file** still keeps its character out when it says whose it is: restore a copy of it from a backup, or dismiss it (not when the character was never stored). When it doesn't, the log says so and nobody is kept out.
- **A bot** with a file isn't spawned.
- The files are read once, at startup, and only those with a name the server gave. A login looks at no file but the character's own. A file moved away by hand counts from the next start.

## Plugin attributes

A plugin's saved state is the player attributes it registers with `api.persistAttribute(key, default)`. A world loads
the attributes its own plugins register. The others in the save (members content on a free world, a disabled plugin,
another league or Deadman iteration) aren't on the player, and every save of that player writes them back as they were,
for the next world that registers them.

- A registered attribute is saved from the player: a value equal to its default, or removed, isn't in the save.
- An attribute registered after the login is saved from the player once it has been set on them. Set and then
  removed, it stays removed.
- A value content sets for an attribute nothing registers isn't saved.
- Values must be JSON-compatible. One value that isn't doesn't stop the player's save: that part is left out (null in a
  list, and for a number that isn't finite), and the rest of the attribute and of the player is saved as it is now. When
  the whole attribute is such a value, it isn't in the save and loads as its default. The log names the attribute, its
  plugin and the part, once per player and session. Undefined in an object is left out without a word, as JSON does.
- `PlayerSave.unmake` keeps only the login tokens, and each profile (main, league, Deadman, Hardcore) has its own save.
- `{ boundToPlace: true }` as the third argument is for the mark of being in a room or a scene, which moves the player
  out at login. The save has the tile it was saved at (`attributePlaces`), and a login more than 32 tiles from there, or
  on another plane, starts at the default: the player stays where they are and the mark is cleared. A mark saved
  without a tile holds everywhere. Content that lends items or owes something back settles that with
  `api.displacedAttribute(player, key)`, the value left out at this login.
- A login handler that puts belongings back takes only the content's own items; what else the player has by then is
  theirs and stays, or comes back beside them.
- An attribute whose plugin is gone for good stays in the save. To drop it, register it and set it to its default.

## Development restarts on Windows

A nodemon restart caused by editing a watched file or requesting a nodemon restart on Windows does
**not** run the server's `SIGUSR2` shutdown handler. The locked nodemon 3.1.11
[Windows restart path](https://github.com/remy/nodemon/blob/v3.1.11/lib/monitor/run.js#L321-L345)
forcibly terminates the child process tree. This applies to `dev`, `dev:stress`, and automatic
file-watch restarts while the local panel is running. No shutdown snapshot or writer flush occurs.

The loss window is progress since the latest completed save, not necessarily since login. With the
default autosave policy and normal 600 ms ticks, a player's scheduled interval is **500–1000 ticks
(5–10 minutes)**. Other save events can shorten the window; slow ticks, the per-tick autosave budget,
failed writes or queued snapshots can extend it. This is not a guaranteed maximum loss bound.

For an intentional restart, use **Stop/Restart in the online local panel** and wait for it to finish.
Those buttons already ask the backend to save and exit through its local HTTP endpoint, then the
runner starts it again only after the child exits. They do not use the forced file-watch restart
path. If the disk or the writer fails, shutdown is cancelled: fix the error and retry. A real terminal
Ctrl+C can also reach the shutdown handler; wait for shutdown to finish. Closing a Windows console
or programmatically killing its process is not equivalent: see [Node's platform-specific signal
behavior](https://nodejs.org/api/process.html#signal-events).

To reduce the window on a local development machine, set `AUTOSAVE_INTERVAL_TICKS=100` in the root
`.env` before starting the server: 100 normal ticks are about one minute. This uses the existing
autosaver, increases write frequency, and does not make forced termination graceful.

## The writer thread

The SQLite backend writes ordinary saves on its own thread (`plugins/persistence/SaveWorker.SqlitePlayerPersistence.js`), so the game tick never waits on the disk. A WAL checkpoint's disk flush can take milliseconds on fast disks and much longer on a slow VPS, and it lands in whichever commit triggers it.

- **On the tick,** `save()` only builds the save as compact JSON (about 0.05 ms) and posts it to the writer.
- **On the writer thread:** validation, the hash, gzip, the transaction with the history copy, and pruning. Rollbacks go through it too, so the game thread never waits for a lock.
- **Saves not yet written** are kept on the game thread; `load()` and `exists()` read them first, so a quick re-login can't load an older save.
- **`flush(player)`** waits for that player's newest save only, and fails only for theirs. `updateOffline`, `copyProfile` and `changePassword` wait the same way.
- **`saveTogether(players, reason)`** saves players whose items just changed hands (a trade). SQLite writes them in one transaction: all of them are stored or none, also when one is refused or the process is killed. The JSON backend checks all of them before writing any, but writes one file after another: a kill or a disk error in between can leave only the first.
- **`requestSaveTogether(players, reason)`** is `requestSave` for such players: one `saveTogether` after the current operation, for a duel's stake, a bond, a loot key and the like. Requests that share a player become one write, and a direct save of one of them (a logout, an autosave) is made after it.
- **When the disk fails a player's save** (it is full, for example), the backend keeps it in memory: `load()` and `exists()` read it, their next stored save replaces it, and a shutdown writes it once more, never over a newer save. Players saved together (a trade) stay joined until one write of theirs is stored: a save of either takes the other's newest state along, also while the trade's own write is still on its way. When that state is refused, the save goes again with the other's last state that could be stored, so the trade stays whole and only the refused character gets a recovery file. A trade is never stored on one side: if one side's save for it can't be stored at all, neither is. The JSON backend keeps failed saves too, each on its own. A hard kill before then loses them.
- **`flush()`** waits for the writer; shutdown awaits it. It reports a save the writer refused (failed validation) until that player's next save succeeds; the refused save writes nothing, so their previous save stays.
- **If the writer dies,** a new one is started and gets every unanswered save again, stored in one transaction, so no older save stands beside a newer one. After three consecutive startup failures, `flush()` reports failure and queued snapshots stay in memory. The next save retries the worker. Ordinary saves never fall back to the game thread.
- **When another process holds the database,** each opening waits for it, up to 5 seconds. A database the server still can't open, also on a Node without `node:sqlite`, stops the startup (`Could not open the player saves at …`, exit code 1), so the world doesn't go on with another backend's saves. To use the JSON backend, turn the `SqlitePlayerPersistence` plugin off. A browser host doesn't open the database at all.
- **A hard kill** loses queued snapshots and online changes that have not yet triggered a save; a fast writer does not protect progress between autosaves.
- **Saves are stored without indentation** (loading doesn't care), about half the size.
- **Account checkpoints** use a synchronous transaction with SQLite `FULL` durability. They
  fail immediately if the writer holds a conflicting lock, but a successful commit still waits
  for disk. The JSON backend syncs a temporary snapshot, renames it, then syncs the directory
  where supported. Windows skips directory sync. Filesystems without sync support and browser
  storage with a later IndexedDB flush cannot guarantee the same power-loss protection.

## The autosave

`plugins/persistence/Autosave.plugin.js` gives each player an interval between 500 and 1000 ticks
(5–10 minutes at the normal 600 ms tick rate), distributed deterministically by username. This is the server's save policy, not a guarantee that every write has completed within that time.

- **Staggered:** the first autosave is due after 5–10 minutes, with subsequent saves following that player's interval, so a mass login doesn't save everyone on one tick.
- **A budget:** at most 10 autosaves a tick; the rest follow on the next ticks.
- **Bots** are autosaved too, except those marked `bot-skip-persistence` (which no save writes).
- **For testing,** `AUTOSAVE_INTERVAL_TICKS=20 yarn start` shortens the interval.

## The save history

The SQLite backend (`plugins/persistence/SqlitePlayerPersistence.plugin.js`, the default) also keeps a copy of each save in `player_save_history`, in `data/saves/players.sqlite`:

| Column | |
| --- | --- |
| `username` | As in `player_saves` |
| `saved_at` | ISO time (UTC) |
| `reason` | The save's reason, or `pre-rollback` / `rollback` / `pre-recovery` / `recovery` / `character-delete` |
| `save_hash` | SHA-1 of the save JSON |
| `save_gz` | The save JSON, gzipped (about 1.5 KB against 5–6 KB) |

- **Not every save adds a copy:** a save identical to the player's newest copy adds none, and bots' saves add none.
- **Retention**, thinned after each new copy (`SaveHistory.SqlitePlayerPersistence.js`):
  - every copy from the last 24 hours;
  - from 24 hours to 7 days, the newest of each hour;
  - from 7 to 30 days, the newest of each day;
  - nothing older.
- **Deleting a character** ([character slots](./character-slots.md)) first adds a copy with the reason `character-delete`, then re-keys all of that name's history rows to `deleted:<ms>:<name>` in the same transaction, so `::snapshots` and `::rollback` don't show the old character under its name. The name itself is never reused (`accounts.json` keeps it as a tombstone). The rows stay in the database and nothing in game restores them.
- **The JSON and browser (IndexedDB) backends** keep no history; the commands say so.

## Rolling a player back

Owner commands (`plugins/commands/SaveHistory.plugin.js`):

- **`::snapshots <name>`:** their 15 newest copies: `#42  2026-10-07 13:05:12 UTC  autosave`.
- **`::rollback <name> <#id | 30m | 2h | 1d>`:** puts back that copy, or the newest one at least that old.
- A name means the character this world logs in: on a league world the account's league character (`server/docs/leagues.md`), elsewhere the main one.

What a rollback does:
- **Online player:** they leave the world first, in the same step (`World.removeNow`): a fight, a death under way or a kill's rewards don't keep them, an open trade is declined, and no input of theirs counts any more. Their logout save goes in the history as `logout`. A duel or a rat pit match under way is called off, without a winner, and each player has their own stake back. What an open window has no room for is kept beside the inventory in that save, not put on the floor.
- Then the copy is written (and recorded as `rollback`). The save it replaces is kept in the history as `pre-rollback`, unless the newest copy is the same.
- **Undoing a rollback:** roll back to the copy before it (`logout` or `pre-rollback`).

## Rolling everyone back

`yarn saves:rollback` (`scripts/rollback-saves.mjs`), with the server stopped:

```sh
yarn saves:rollback --before 2026-10-07T12:00:00Z            # a dry run: who would change
yarn saves:rollback --before 2026-10-07T12:00:00Z --apply    # do it
yarn saves:rollback --before ... --player "Some name"        # one player
```

- **Each player** gets their newest copy at or before the time. Players without one are left alone and listed.
- **`--apply`** first copies the database to `data/saves/players-before-rollback-<time>.sqlite`, then restores everyone in one transaction, each current save recorded as `pre-rollback`.
- **It refuses to run under a running server:** the SQLite backend writes `players.sqlite.pid` while it has the database open, and the script checks that process. A file left by a crash is ignored.
- **`--database <path>`** (or `PLAYER_SAVE_DATABASE_PATH`) points it at another database.

## What a rollback doesn't cover

- **World files:** `doom-scoreboard.json`, `gauntlet-scoreboard.json`, `accounts.json`, `display-names.json`, `hardcore-world.json` (Hardcore World reset counts), the ban and mute lists.
- **The other side of a trade:** rolling back one player of a trade leaves the other as they are, so items can be duplicated or lost. A whole-server rollback to one time doesn't have this problem.

## Testing

`tests/player-saves.test.cjs`: copies and their reasons, identical saves and bots, retention, restores, the commands, the autosave's interval, staggering and budget, the script (dry run, refusal under a running server, `--apply`), and the writer thread (a re-login before a write lands, a refused save, a writer that dies).

`tests/joint-saves-floor.test.cjs`: players linked by a drop, a shop's stock or a chain of them: who is stored with whom, the limits, a new login, a shutdown that is called off.

`tests/save-rollback.test.cjs`: `::rollback` of players who are online, in a trade, a fight, a death, a staked duel or a rat pit match, through real connections.

`tests/recovery-login.test.cjs`: characters kept out by a recovery file, through real logins.

`tests/shutdown-mid-death.test.cjs`: deaths under way at a stop: every item of the victim and the killer, before and after.

`tests/shutdown-recovery.test.cjs`: recovery files, and saves the disk failed, through the real shutdown.

`tests/save-database-open-wait.test.cjs`: a start while another process holds the database, for a moment and for longer than the wait; several servers making a new one at once; a Node without SQLite; a browser host.

`tests/player-save-unused-attributes.test.cjs`: attributes a world doesn't register, across server processes that share one SQLite database.
