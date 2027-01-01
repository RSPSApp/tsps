# Quest Helper exporter

The game client and bot SDK use the same TypeScript evaluator. This tool runs the pinned
[Quest Helper](https://github.com/Zoinkwiz/quest-helper) source locally to generate guide
data and check its behavior. Java is only needed to regenerate guides and run reference tests.

## Regenerate the Hub guides

Use JDK 21 and Git. From the TSPS root, install the normal project dependencies and prepare
a members-world cache. Set `TSPS_PLUGINS_ROOT` to the matching
[tsps-plugins](https://github.com/RSPSApp/tsps-plugins) checkout.

```sh
export TSPS_PLUGINS_ROOT="$(cd ../tsps-plugins && pwd)"
export QUEST_HELPER_SOURCE="$PWD/tools/quest-helper-exporter/quest-helper-upstream"
git clone https://github.com/Zoinkwiz/quest-helper "$QUEST_HELPER_SOURCE"
git -C "$QUEST_HELPER_SOURCE" checkout 06da90f982518a093f2fe1c9cfac5547fa7053d3
```

If you already have a clean checkout at that revision, point `QUEST_HELPER_SOURCE` at its
absolute path. Gradle verifies the upstream source and locks the dependency versions.

```sh
yarn --cwd server build
(cd tools/quest-helper-exporter && ./gradlew check exportGraphs exportOracle)
node tools/quest-helper-exporter/scripts/export-progress.cjs "$TSPS_PLUGINS_ROOT/plugins/quest-helper/client/engine"
node tools/quest-helper-exporter/scripts/package-native.cjs
```

Review changes to `guides.json`, `progress.json` and `NOTICE.json` in that engine directory
together. The progress export uses registered quest variables and cache completion thresholds.
A guide can use a separate variable to choose its active step.

### Updating the bot evaluator

Commit the tested engine in the Hub first. From the TSPS root, import that commit and
review the generated files in `server/plugins/quests/questhelper/native/`.

```sh
node server/scripts/sync-quest-helper.cjs "$TSPS_PLUGINS_ROOT" --update
node server/scripts/sync-quest-helper.cjs "$TSPS_PLUGINS_ROOT"
```

Without `--update` the script verifies the pinned commit, even if the Hub has moved on.
Both commands read local Git objects. A game server never downloads or executes Hub code
at runtime. When the Hub PR is squash-merged, repin to the resulting main commit.

### Comparing the export with Java

Gradle writes candidate graphs and the reference snapshot to `build/export/`, upstream notices to
`build/notices/UPSTREAM-SOURCE-NOTICES.txt`, and reference results to `build/oracle.json`.
The packager compiles the Hub evaluator with the client's esbuild. It checks all reachable
step and condition types, then compares status and active text for every tested state.
Inspect `build/rejected.json` for the first blocker per excluded variant. Keep build files out
of version control.

Each graph has ordered `[stage, {ref}]` pairs. References index its `nodes` array.
Conditional branches preserve Java priority, including the null default key. The first
`stageNodes` nodes are reachable from the stages. Additional nodes describe the panel,
requirements and rewards. Alfred Grimhand's Barcrawl and Elemental Workshop I use a
single conditional root over a bitfield. Their stage rows are representative test inputs.

The reference player starts at (3206, 3214, 0), combat level 126, gender 0, weight 0,
with all skills at 99. Inventory, bank, equipment, scene entities, widgets, events and
varps start empty. All quests are in progress. Named varbits start at zero except 1850,
which starts at 3. Each tick advances the guide variable through the ordered inputs.
For helpers whose construction depends on skills, gender, account type or quest state, the exporter
also checks the alternate profiles listed in `GraphExport.thresholds`, each in a new session.
When updating upstream, review those thresholds and the mapping of `ConfigRequirement`
callbacks to `solvePuzzles`. Animal Magnetism’s fixed note puzzle is exported as widget highlights.
The reference checks cover these inputs. Test new puzzle branches and overlays separately.

## Catalog

`src/main/resources/catalog.json` maps registered quest keys to upstream helper variants.
After adding a quest or updating upstream, regenerate this file from the TSPS root before
running the export.

```sh
node tools/quest-helper-exporter/scripts/generate_catalog.cjs
```

Recipe for Disaster uses its dedicated renderer. Its ten variants are listed separately
in `build/rejected.json`. Any other exclusion fails packaging before the Hub files are written.
