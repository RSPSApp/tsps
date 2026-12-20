import os from 'node:os';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export function findRoot(from = import.meta.url) {
    if (process.env.TSPS_ROOT)
        return path.resolve(process.env.TSPS_ROOT);
    let at = path.dirname(from.startsWith('file:') ? fileURLToPath(from) : from);
    while (true) {
        if (fs.existsSync(path.join(at, 'client/package.json')) && fs.existsSync(path.join(at, 'server/package.json')))
            return at;
        const parent = path.dirname(at);
        if (parent === at)
            throw new Error('Place Creator inside a TSPS checkout, or set TSPS_ROOT.');
        at = parent;
    }
}

// Concurrent editors in different worktrees must not write the same project files.
export function defaultProjectsDirectory(root) {
    const checkout = fs.realpathSync(root);
    const key = createHash('sha256').update(checkout).digest('hex').slice(0, 16);
    const configuredHome = process.env.XDG_DATA_HOME;
    const dataHome = configuredHome && path.isAbsolute(configuredHome) ? configuredHome : path.join(os.homedir(), '.local', 'share');
    const parent = path.join(dataHome, 'tsps', 'creator', path.basename(checkout) + '-' + key);
    const destination = path.join(parent, 'projects');
    const legacy = path.join(checkout, 'tools/content-builders/.local/projects');
    if (!fs.existsSync(destination) && fs.existsSync(legacy)) {
        fs.mkdirSync(parent, {recursive: true});
        const staging = fs.mkdtempSync(path.join(parent, '.migration-'));
        try {
            fs.cpSync(legacy, staging, {recursive: true});
            fs.renameSync(staging, destination);
        } finally {
            fs.rmSync(staging, {recursive: true, force: true});
        }
    }
    return destination;
}
