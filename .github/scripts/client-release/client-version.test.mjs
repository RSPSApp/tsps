import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { clientVersion } from "../../../scripts/client-version.mjs";

test("client version is deterministic, ignores server-only changes, and changes with release inputs", () => {
    const root = mkdtempSync(join(tmpdir(), "client-version-"));
    try {
        execFileSync("git", ["init", "--quiet", root]);
        mkdirSync(join(root, ".github/workflows"), { recursive: true });
        mkdirSync(join(root, "client"));
        writeFileSync(join(root, ".github/workflows/client-release.yml"), "on:\n    push:\n        paths:\n            - 'client/**'\n    pull_request:\n");
        writeFileSync(join(root, "client/game.ts"), "first\n");
        const first = clientVersion(root);
        writeFileSync(join(root, "client/game.ts"), "first\r\n");
        assert.equal(clientVersion(root), first, "Windows line endings do not change compatibility");
        assert.match(first, /^[a-f0-9]{64}$/);
        assert.equal(clientVersion(root), first);
        writeFileSync(join(root, "server-only.txt"), "changed");
        assert.equal(clientVersion(root), first);
        writeFileSync(join(root, "client/game.ts"), "second");
        assert.notEqual(clientVersion(root), first);
        writeFileSync(join(root, "client/game.ts"), "first\n");
        assert.equal(clientVersion(root), first, "rolling back the source selects the same immutable client");
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("client version works without git, selects the same files, and skips dependencies and build output", () => {
    const root = mkdtempSync(join(tmpdir(), "client-version-"));
    const write = (path, text) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
    };
    try {
        write(".github/workflows/client-release.yml", "on:\n    push:\n        paths:\n            - 'client/**'\n            - 'server/tsconfig*.json'\n            - 'server/.yarn/**'\n            - 'scripts/client-version.mjs'\n    pull_request:\n");
        write("client/game.ts", "first\n");
        write("client/deep/more.ts", "deep\n");
        write("server/tsconfig.json", "{}\n");
        write("server/tsconfig.build.json", "{}\n");
        write("server/.yarn/releases/yarn.cjs", "yarn\n");
        write("scripts/client-version.mjs", "script\n");
        // A zip download has no .git: this is the exact situation of a fresh Quick start.
        const withoutGit = clientVersion(root);
        assert.match(withoutGit, /^[a-f0-9]{64}$/);
        write("server/other.json", "{}");
        write("client/node_modules/dep/index.js", "dependency");
        write("client/build/main.js", "output");
        write("client/public/browser-host/interfaces/1.json", "generated");
        write("server/.yarn/install-state.gz", "yarn install state");
        assert.equal(clientVersion(root), withoutGit, "dependencies, build output and non-listed files are ignored");
        write("client/deep/more.ts", "changed\n");
        assert.notEqual(clientVersion(root), withoutGit, "listed files still change the version");
        write("client/deep/more.ts", "deep\n");
        write("server/tsconfig.build.json", "{ }\n");
        assert.notEqual(clientVersion(root), withoutGit, "glob-listed files are included");
        write("server/tsconfig.build.json", "{}\n");
        assert.equal(clientVersion(root), withoutGit);
        // .gitignore anchors "build" and "node_modules" to one directory, so a source folder of that name is hashed.
        write("client/game/build/step.ts", "source\n");
        const withSourceBuild = clientVersion(root);
        assert.notEqual(withSourceBuild, withoutGit, "a nested source folder called build is part of the client");
        // .gitignore names without a slash match at any depth; a zip user makes these and git never lists them.
        for (const path of [
            "client/.env.local", "client/.env.development.local", "client/.DS_Store", "client/public/.DS_Store",
            "client/yarn-error.log", "client/npm-debug.log", "client/yarn-debug.log.1", "client/lib/tool.jar",
            "client/notes.discord.md", "client/deep/AGENTS.md", "client/tmp/scratch.ts", "client/logs/run.log",
            "client/.idea/workspace.xml", "client/caches/main.dat", "client/.dev-notes/handoff.md",
            "client/references/page.ts", "client/.vitepress/cache/deps.js", "server/.yarn/.DS_Store",
        ]) write(path, "local\n");
        assert.equal(clientVersion(root), withSourceBuild, "files .gitignore ignores at any depth do not change the version");
        // "!.env.example" re-includes the tracked example.
        write("client/.env.example", "EXAMPLE=1\n");
        const withExample = clientVersion(root);
        assert.notEqual(withExample, withSourceBuild, "client/.env.example is part of the client");
        // A clone ignores the same paths through the repository's own .gitignore files and must give the same identifier.
        const repository = fileURLToPath(new URL("../../../", import.meta.url));
        write(".gitignore", readFileSync(join(repository, ".gitignore"), "utf8"));
        write("server/.gitignore", readFileSync(join(repository, "server/.gitignore"), "utf8"));
        execFileSync("git", ["init", "--quiet", root]);
        assert.equal(clientVersion(root), withExample, "git and the file walk agree");
    } finally { rmSync(root, { recursive: true, force: true }); }
});
