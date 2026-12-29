# Shared web client releases

The **Client release** workflow builds and publishes shared web-client bundles.
It does not build desktop applications, generate installers or require Apple credentials.

Pushes to `main` that change the client or release tooling publish automatically.
Merged PRs are covered by that push; closing an unmerged PR does not publish.
PRs run the build and checks without access to signing credentials.

Automatic releases increment the highest existing stable numbered release
(`Web client X.Y.Z`), starting at `0.1.1`. Draft releases reserve their version too.
Manual dispatch on `main` accepts an explicit newer stable version for a major or
minor release; leave it blank for the next patch. Releases are serialized to avoid
version races. GitHub may coalesce pending runs during rapid pushes.

The build job checks the client, prepares its active game cache for compilation,
and produces generic web assets without owner-specific configuration. The signed
update archive includes `caches/caches.json` to pin the matching cache selection,
while excluding game cache data and launcher branding. Packaging fails if
that file lists any other cache revision; trim it in `client/build` for a local package. Desktop clients reuse the
browser's cache loader, fetching versioned data from `https://rsps.app/play/caches/`
and retaining it locally. Browser loading stays unchanged. `REACT_APP_CACHE_BASE_URL`
can move data to a CDN in a future web-client release without rebuilding wrappers;
desktop cache selection still comes from the installed release's `caches.json`.

A separate publishing job uses the existing `production` environment, restricted
to `main`. It signs the manifest, uploads the archive, manifest and detached
signature to a draft release, then marks the complete release as latest. Build
artifacts expire after one day. Published release assets remain available.

## Signing and installed clients

`CLIENT_UPDATE_SIGNING_KEY` in the `production` environment contains the Tauri
update-signing private key; `CLIENT_UPDATE_SIGNING_KEY_PASSWORD` is optional.
The matching public verification key is in `client-update.pub`. Private keys must
never be committed. Keep a protected backup: installed clients trust this key.

Desktop launchers read `protocolVersion` and `cacheRevision` from their world's `/api/world-info` (or the
relay's `/worlds?worldId=<id>`) and fetch the newest client that matches both:

```
https://github.com/RSPSApp/tsps/releases/download/client-protocol-<protocolVersion>-cache-<cacheRevision>/manifest.json
```

Login refuses a client when either number differs. `cacheRevision` comes from
`server/target.txt` and changes with every cache upgrade. `protocolVersion` is
`WIRE_PROTOCOL_VERSION`; raise it by hand for incompatible wire changes. Editing a
server changes neither, so modified worlds keep working with the official client.

Each client is published once as `client-v<version>`. The
`client-protocol-<n>-cache-<revision>` release is a moving pointer: it holds a copy of
the newest signed manifest for that pair, whose archive URL names the numbered release.
Raising either number starts a new pointer and leaves the old one on the last compatible
client, so worlds that have not restarted since the change stay playable.
Do not delete those pointers or the releases they name.
Releases tagged `client-<64 hex digits>` predate this scheme and remain downloadable. Keep other release types from
replacing this repository's latest-release pointer. Do not overwrite published
versions. The manifest's `minShellVersion` is the minimum installed native wrapper
version (currently `0.1.2`); raise it when updated web files require new native APIs.

## Local checks and packaging

```
npm ci --prefix .github/scripts/client-release
npm test --prefix .github/scripts/client-release
npm run build:web --prefix .github/scripts/client-release
```

After building, package and sign locally with a matching private key outside the
repo:

```
export TAURI_SIGNING_PRIVATE_KEY_PATH=/path/to/private.key
npm --prefix .github/scripts/client-release run release:web -- 0.1.2 https://example.com/client-v0.1.2/
```

Output is under `.github/scripts/client-release/releases/client/`: `client-<version>.tar.gz`,
`manifest.json`, and `manifest.json.minisig`. Tauri's wrapped `.sig` is also retained
locally, but the updater consumes the raw `.minisig` detached signature.
