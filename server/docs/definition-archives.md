# Archived native definitions

Seasonal activities can retain native definitions removed from the active cache.
`DefinitionArchives` installs a complete, cache-bound bundle and sends its snapshot
through the existing content packet at login and after a successful update.
The default snapshot is empty. This service does not start an event or grant rewards.

## Preparing a bundle

Use `ArchivedDefinitionBundle` in `CacheDefinitions`' mirrored codec. Each row keeps
its original native bytes as base64, their unsigned CRC32, source ID and symbolic
name. `sourceCache` supplies the original decoder revision; `targetCache` identifies
the actual destination cache by name, game and revision.

Allocate NPC and scenery IDs starting at the destination's native counts, below the
16-bit wire sentinel. Keep each historical source ID separately. Never reuse an old
NPC ID merely because it once named the required actor: another live actor may now
use it. Existing item IDs may be restored only if the current native name is `Null`
and `expectedCurrentCrc` matches its complete current bytes.

Include the closure of native definition references: morph targets, note/bought/
placeholder templates and quantity variants. The registry remaps these links to
the assigned IDs and rejects unresolved references. A retired item's placeholder
template may also need a private appended copy; do not assume today's template
bytes match its historical version.

Check source models, animations and varbit layouts against the shipped cache.
Definition validation does not restore missing model files or prove gameplay,
timing or asset compatibility. Preserve source archive provenance and extraction
evidence. The test fixtures use Jagex's revision 235 cache from 17 December 2025,
[OpenRS2 cache 2392](https://archive.openrs2.org/caches/runescape/2392).

## Files a bundle carries besides definitions

A bundle's `files` add or replace whole cache files under their own ids, for assets the active
cache never had: `model`, `varbit`, `dbrow`, `enum` and `script`. A file that replaces one of the
cache's records it with `expectedCurrentCrc`, and the bundle is refused when the cache holds
something else. Models and scripts are the archive's unpacked file 0; the others are config files.

Two rules follow from how clients take them:

- **Varbits need the archive first.** A browser client drops a varbit it has no definition for.
  Send an event's varbits on `definition-archives:sent { player }`, which fires after a player is
  sent the snapshot (at login and at each change), not on login.
- **The snapshot is one packet of at most 65,535 bytes.** The additions below and the
  bundles of the six events the calendar opens come to 65,455. Halloween 2024, which it leaves
  closed, takes 3,576 more, so it fits beside any one of them but not beside all six. Real windows
  don't overlap, but weigh a new bundle before adding it.

## Permanent additions to the cache

`data/definitions/cache-additions.json` holds what a newer live cache added and the active one
lacks, for content that outlives an event (today the 2026 Christmas items). `DefinitionArchives`
installs it at startup on every world. Its definitions keep live's ids, which must continue the
cache's own count exactly; an event's bundle is numbered after them
(`CacheDefinitions.getCounts`). Delete a bundle from it when the active cache includes it.

## Installing and using definitions

Content installs through the custom event, using `api.core` for the lookup:

```js
const request = { bundles };
api.emitCustomEvent("definition-archives:install", request);
if (!request.handled) throw new Error(request.error || "Archive installation failed");
const id = api.core.CacheDefinitions.getArchivedId(bundleId, "npc", symbol);
```

Install before spawning the content's actors and scenery. Register temporary
objects through `ObjectManager` and keep their normal lifecycle under the event's
ownership. Deregister affected objects before replacing or removing their archived
definitions. The service refuses a semantic scenery-definition change while a
registered world object still uses an affected ID. An identical snapshot remains
valid. This preserves the old definition until ordinary deregistration can remove
its collision; removing the definition first can otherwise leave invisible walls.

The guard covers `ObjectManager` registrations, including private and owner
objects. Raw replacement/template maps and procedural clipping that bypass that
registration are not supported archive consumers without equivalent lifetime
tracking. Keep archive IDs out of raw map/template data until that tracking exists.

Resolve archived IDs by bundle, kind and symbol. Do not add historical numeric IDs
to the current cache's generated identifiers or modify the active cache files.
The registry validates the entire candidate before publication; a rejected update
does not partially replace its mappings.

## Client lifecycle

The client decodes each row with its source revision inside the existing custom
NPC/item and item-template loaders. Content updates invalidate derived renderer,
type, model, pose and scene caches. Instance templates and runtime loc state are
retained for a rebuild. Obsolete pending scene results cannot publish into the
new definition generation. Workers receive the current snapshot during startup;
persistent map-square keys include its fingerprint. A new connection clears the
previous world's snapshot, including connections to servers without this dataset.

Partial content payloads preserve unrelated world overlays. New connections clear
those overlays explicitly instead of making every dataset erase them.

## The RuneLite gateway

The official client takes no content packet, so the RuneLite gateway serves the snapshot
in the cache instead. `GET /api/definition-archives` lists every installed definition as a
cache file, `{ files: [{ kind, id, dataBase64 }] }` in kind and id order
(`CacheDefinitions.getDefinitionArchiveFiles`). The ids the registry rebinds (morph targets,
animations, note, placeholder and quantity links) are written into the bytes there
(`ArchivedDefinitionBytes`), since the official client reads no reference overlay. The bytes
are checked by decoding them again: a definition whose bound ids can't be written in its
bytes throws rather than being served wrong. The gateway adds each file to its config group
(loc 6, NPC 9, item 10, animation 12, enum 8, varbit 14, DB row 38), replacing a restored item's
file. A model becomes a group of archive 7, a script replaces its group in archive 12, and a DB
row also goes into its table's index (archive 21), without which the client's `db_find` never
returns it. The gateway's own lookups (worn slots, varbits) read the archived files too. The
client sizes its varps when it loads the cache, so the gateway always serves room up to
`VarTypes.VARP_ROOM`; otherwise a client that was open before an event started would fail on the
event's varps. Replacement map squares are not served: RuneLite players see an event's snow or
other changed ground as the ordinary map. The gateway reads the
resource when a client starts loading the cache, so a client already running when an
event installs or removes its definitions gets the change at its next start.
