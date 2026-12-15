# Where behaviour comes from

## Source-of-truth order

When behaviour is unclear, resolve in this order:

1. **Live recordings** - rsprox captures of live OSRS (below, [Packet captures](#packet-captures)):
   what the game actually sent, tick by tick. Where one covers the behaviour, it wins, if it is
   from the mode whose content it is (a normal world for main-game content, a league world for
   that league's) and no later update listed on the Wiki (its Changes / Update history) changed
   that behaviour. A recording from another mode, or from before such an update, ranks below
   the Wiki.
2. **OSRS Wiki** - gameplay intent, drop tables, requirements, mechanics:
   <https://oldschool.runescape.wiki/> (see also
   [Category:Game mechanics](https://oldschool.runescape.wiki/w/Category:Game_mechanics))
3. **osrs-docs** - engine-level mechanics the Wiki omits: collision, pathing, update masks,
   client/server internals: <https://osrs-docs.com/>
4. **osrsindex** - ids, definitions, cross-referenced cache data: <https://osrsindex.com/>
5. **OpenRune** - cache formats, tooling, definition layouts: <https://openrune.dev/>
6. **RuneLite** - client-side truth. Packet/opcode shapes, `gameval` id constants
   (`InterfaceID`, `VarbitID`, `VarPlayerID`, `ItemID`), and how the real client reacts to
   what the server sends.
7. **This server's own cache** - the final authority on ids and interface layout, read with
   the dump scripts in [cache.md](cache.md).

If a source conflicts with the cache in `server/caches`, the cache wins - it is what the
client actually loads. If sources conflict on behaviour, follow the live recording and note the
difference in the PR: the recording's id, tick, revision and world type, and the Wiki text it
contradicts. The Wiki
fills what no recording covers.

Existing choices that followed the Wiki over a recording (the "recorded difference" notes in
`docs/` and plugin headers) are not reopened wholesale: change one to the recording, when the
recording qualifies (above), as its content is next worked on. Feature docs that say this project prefers the Wiki describe the rule
before this change, not the current one.

Do not cite another private server as justification. If a behaviour can only be found in
RSPS code, say so explicitly in the PR so it can be checked.

## Packet captures

Captures from live OSRS (for example with rsprox) are first-hand evidence for what the
server sends: packet order, varps/varbits, interface events, exact messages. Record the facts a
feature relies on in its docs page, not the raw logs (they carry account details), and check
every captured id against the cache - live may be a newer revision than `server/caches`.

## Pinned cache research reference

Use [Joshua-F/osrs-dumps at 3744a6e25912a2802d3f98cbe1caecac66aa4687](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687)
for readable client scripts, interface layouts and named cache definitions. This
2026-12-09 revision 243 snapshot (with its gamevals) matches `server/target.txt` (`osrs-243_2026-12-09`).
Its [snapshot commit](https://github.com/Joshua-F/osrs-dumps/commit/3744a6e25912a2802d3f98cbe1caecac66aa4687)
identifies [OpenRS2 cache 2796](https://archive.openrs2.org/caches/runescape/2796) as its source.

- [script/](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687/script):
  readable CS2 control flow, script arguments and varp/varbit dependencies.
- [interface/](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687/interface):
  component layouts, on-load scripts and event listeners.
- [config/](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687/config)
  and [symbols/](https://github.com/Joshua-F/osrs-dumps/tree/3744a6e25912a2802d3f98cbe1caecac66aa4687/symbols):
  definitions, enums, database rows and name-to-id mappings.

For example, [adventurepath_init](https://github.com/Joshua-F/osrs-dumps/blob/3744a6e25912a2802d3f98cbe1caecac66aa4687/script/%5Bclientscript%2Cadventurepath_init%5D.cs2)
shows how selected path/task variables restore the journal and trigger redraws.
Use these dumps alongside `yarn dump:cs2`, `dump:widget` and `dump:enum`; confirm ids
and layouts against the active local cache. Client scripts do not establish server
gameplay rules, drop rates or packet timing: the source order and capture guidance
above still apply.

Both Codex and Claude should cite links containing this full commit SHA, rather than
the moving `master` branch. When `server/target.txt` changes, recheck the snapshot's
revision **and date** and update this pin deliberately; a revision can have multiple
dated snapshots. The pin is a research reference, not a runtime dependency.

## Reference codebases

External codebases, ranked by usefulness as reference material. Scores are overall quality,
with content and code noted separately where they diverge. These are references for
architecture, tooling and content, never evidence of behaviour: the order above governs
behaviour. RSProx is the exception, because its recordings are live OSRS.

- **RSProx** (unscored: a capture tool, not a server) — a local proxy that records the traffic
  between the real client and live OSRS (the captures above). Kotlin; packet decoders for each
  revision from 223 (`protocol/osrs-<revision>`), a transcriber and replay. MIT. Behavior
  oracle (it records live OSRS). <https://github.com/blurite/rsprox>, recordings at <https://rsprox.net/database>
- **Void** 9/10 — cleanest RSPS codebase; Kotlin, docs, CI, script system. 2011 rev634. BSD-3.
  <https://github.com/GregHib/void>
- **LostCity** 8/10 — TS engine + script-driven 2004 content; ideal architecture ref, not
  OSRS. MIT. <https://github.com/LostCityRS/Engine-TS> + `/Content`
- **OpenRune** 8/10 — RSMod fork, OSRS rev240, plugin loading, honest progress (20/23
  skills, 18/169 bosses). ISC. <https://github.com/OpenRune/OpenRune-Server>
- **Project Gielinor** 7/10 — RSMod fork rev239; cleaner docs, overlaps OpenRune. ISC.
  <https://github.com/Slashx124/Project-Gielinor>
- **Offline_Scape** 6/10 (content 8, code 6) — Near rev240, being de-customised toward
  vanilla OSRS; pristine OpenRS2 cache, auto-discovered early Sailing (boats/docks/cargo).
  Active, 1 dev. No license (NR lineage). Content reference only, not evidence of behaviour.
  <https://github.com/MouldyToast/Offline_Scape>
- **Near-Reality** 6/10 (content 9, code 3) — huge skills/bosses/skilling content; 2-commit
  leaked dump, no license, messy. Content reference only, not evidence of behaviour.
  <https://github.com/kurdowns/RSPS-NEAR-REALITY>
