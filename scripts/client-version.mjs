import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Directories that are never source: dependencies, build output, Yarn state and generated interface files.
// A download without .git cannot ask git which files are ignored, so these stand in for .gitignore and
// keep its anchoring: the root file's "/node_modules", "/client/build" and the rest name one directory each,
// so a tracked source folder called "build" elsewhere is hashed, as git hashes it.
const SKIPPED_PATHS = new Set([
    ".git",
    "node_modules",
    "build",
    "client/node_modules",
    "client/build",
    "client/.yarn",
    "client/.plugin-preview",
    "client/tests/artifacts",
    "client/public/browser-host/interfaces",
    // server/.gitignore: ".yarn/*" (install-state.gz after every yarn install).
    "server/.yarn",
    ".github/scripts/client-release/node_modules",
]);

function skippedDirectory(path, name) {
    // server/.gitignore's "node_modules" has no slash, so it matches at any depth below server/.
    return SKIPPED_PATHS.has(path) || (name === "node_modules" && path.startsWith("server/"));
}

// The release workflow lists plain files, "dir/", "dir/**" and "name*.ext" patterns.
function pathPattern(spec) {
    const source = spec
        .replace(/\/+$/, "")
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*\*/g, "\0")
        .replace(/\*/g, "[^/]*")
        .replace(/\0/g, ".*");
    // A bare directory ("client/") selects everything below it, like a git pathspec.
    const directory = spec.endsWith("/") || spec.endsWith("/**");
    return new RegExp(directory ? "^" + source.replace(/\/\.\*$/, "") + "(?:/.*)?$" : "^" + source + "$");
}

// The same selection as `git ls-files` for a source download (zip) that has no .git directory.
function listFilesWithoutGit(repositoryRoot, paths) {
    const patterns = paths.map(pathPattern);
    const found = new Set();
    const walk = relative => {
        let entries;
        try { entries = readdirSync(resolve(repositoryRoot, relative), { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
            const child = relative ? posix.join(relative, entry.name) : entry.name;
            if (entry.isDirectory()) {
                if (!skippedDirectory(child, entry.name)) walk(child);
            } else if (entry.isFile() && patterns.some(pattern => pattern.test(child))) {
                found.add(child);
            }
        }
    };
    // Only descend into the fixed directory prefix of each path, not the whole checkout.
    const starts = new Set(paths.map(spec => {
        const fixed = spec.split("*")[0];
        if (fixed.endsWith("/")) return fixed.replace(/\/+$/, "");
        const parent = posix.dirname(fixed);
        return parent === "." ? "" : parent;
    }));
    for (const start of starts) {
        if (!skippedDirectory(start, posix.basename(start))) walk(start);
    }
    return [...found];
}

function listFilesWithGit(repositoryRoot, paths) {
    try {
        const files = execFileSync("git", [
            "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...paths,
        ], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        const listed = files.split("\0").filter(Boolean);
        // Nothing listed: not this project's repository (a zip unpacked inside another checkout).
        // The index still lists tracked files deleted in the working tree.
        return listed.length ? listed.filter(path => existsSync(resolve(repositoryRoot, path))) : undefined;
    } catch {
        // git is not installed, or this is a zip download rather than a clone.
        return undefined;
    }
}

export function clientVersion(repositoryRoot = root) {
    // The release workflow is the single list of inputs that can change the client.
    const workflowPath = resolve(repositoryRoot, ".github/workflows/client-release.yml");
    const workflow = readFileSync(workflowPath, "utf8").replace(/\r\n/g, "\n");
    const push = workflow.split("    push:\n")[1]?.split("    pull_request:")[0];
    if (!push) throw new Error("Missing client release inputs");
    const paths = [...push.matchAll(/^            - '([^']+)'$/gm)].map(match => match[1]);
    if (!paths.length) throw new Error("Missing client release paths");
    const files = listFilesWithGit(repositoryRoot, paths) ?? listFilesWithoutGit(repositoryRoot, paths);
    const sortedPaths = [...new Set(files)].sort();
    const hash = createHash("sha256");
    for (const path of sortedPaths) {
        let bytes = readFileSync(resolve(repositoryRoot, path));
        // Text checkout line endings must not give Windows worlds a different client build.
        if (/\.(?:[cm]?[jt]sx?|json|ya?ml|txt|md|css|scss|html|svg|xml|toml|lock)$/.test(path)) {
            bytes = Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"));
        }
        hash.update(path + "\0" + bytes.length + "\0").update(bytes);
    }
    return hash.digest("hex");
}

export function writeClientVersion() {
    const version = clientVersion();
    const output = resolve(root, "server/src/main/typescript/elvarg/ClientVersion.generated.ts");
    mkdirSync(dirname(output), { recursive: true });
    const source = `// Generated by scripts/client-version.mjs.\nexport const CLIENT_VERSION = ${JSON.stringify(version)};\n`;
    if (!existsSync(output) || readFileSync(output, "utf8") !== source) {
        writeFileSync(output, source);
    }
    const metadata = resolve(root, "server/dist/client-release.json");
    mkdirSync(dirname(metadata), { recursive: true });
    writeFileSync(metadata, JSON.stringify({ clientVersion: version }) + "\n");
    return version;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(writeClientVersion());
}
