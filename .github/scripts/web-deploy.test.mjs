import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareWebDeploy, checkWebDeploy, applyWebDeploy, publishWebRelease, publishProgress } from './web-deploy.mjs';
const commit = 'a'.repeat(40), id = '123-1', releaseId = '11111111-1111-5111-8111-111111111111';
const hash = text => createHash('sha256').update(text).digest('hex');
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-deploy-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const host = path.join(dir, 'host'), client = path.join(dir, 'client'), stage = path.join(dir, 'stage'), live = path.join(dir, 'live');
    const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
    write(host + '/index.html', 'new host'); write(client + '/index.html', 'new client');
    write(client + '/static/main.js', 'main'); write(client + '/static/main.js.map', 'do not deploy');
    write(client + '/.htaccess', 'public Apache configuration');
    write(client + '/caches/caches.json', 'server-owned cache manifest');
    const files = { 'runtime.snapshot.gz': 'complete runtime', 'definitions.json': '{"version":2}' };
    const release = { id: releaseId, files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, { bytes: Buffer.byteLength(text), sha256: hash(text) }])) };
    for (const [name, text] of Object.entries(files)) { write(host + '/browser-host/' + name, text); write(host + '/browser-host/releases/' + releaseId + '/' + name, text); }
    write(host + '/browser-host/releases/' + releaseId + '/release.json', JSON.stringify(release));
    write(host + '/browser-host/release-candidate.json', JSON.stringify({ id: releaseId }));
    write(host + '/browser-host/release.json', 'must not announce early');
    write(live + '/host/index.html', 'old host'); write(live + '/play/index.html', 'old client');
    write(live + '/host/browser-host/release.json', '{"id":"previous"}');
    write(live + '/play/caches/preserved.dat2', 'existing full cache');
    write(live + '/host/browser-host/releases/previous/runtime.snapshot.gz', 'older release');
    const manifest = prepareWebDeploy(host, client, stage, commit, id);
    return { dir, host, client, stage, live, write, manifest };
}
test('stages each startup file once; maps and server-owned client caches are excluded', t => {
    const f = fixture(t);
    assert.equal(f.manifest.files.filter(file => file.source).length, 2);
    assert.ok(f.manifest.files.every(file => !file.path.endsWith('.map') && !file.path.startsWith('play/caches/')));
    assert.ok(!fs.existsSync(f.stage + '/host/browser-host/releases/' + releaseId + '/runtime.snapshot.gz'));
    assert.equal(checkWebDeploy(f.stage, commit, id).releaseId, releaseId);
});
test('verified publication preserves old releases, full caches and the active marker', t => {
    const f = fixture(t); applyWebDeploy(f.stage, f.live, commit, id);
    assert.equal(fs.readFileSync(f.live + '/host/index.html', 'utf8'), 'new host');
    assert.equal(fs.readFileSync(f.live + '/play/.htaccess', 'utf8'), 'public Apache configuration');
    assert.equal(fs.readFileSync(f.live + '/host/browser-host/release.json', 'utf8'), '{"id":"previous"}');
    assert.equal(fs.readFileSync(f.live + '/play/caches/preserved.dat2', 'utf8'), 'existing full cache');
    assert.equal(fs.readFileSync(f.live + '/host/browser-host/releases/previous/runtime.snapshot.gz', 'utf8'), 'older release');
    const runtime = f.live + '/host/browser-host/runtime.snapshot.gz';
    assert.equal(fs.statSync(runtime).ino, fs.statSync(f.live + '/host/browser-host/releases/' + releaseId + '/runtime.snapshot.gz').ino);
    const before = fs.statSync(runtime).mtimeMs;
    applyWebDeploy(f.stage, f.live, commit, id);
    assert.equal(fs.statSync(runtime).mtimeMs, before, 'unchanged files are not rewritten');
});
for (const failure of ['short', 'same-size corruption', 'symlink', 'traversal', 'wrong identity', 'missing release']) {
    test(`${failure} fails before a live file is replaced`, t => {
        const f = fixture(t);
        const runtime = f.stage + '/host/browser-host/runtime.snapshot.gz';
        if (failure === 'short') fs.writeFileSync(runtime, 'short');
        if (failure === 'same-size corruption') fs.writeFileSync(runtime, 'x'.repeat(fs.statSync(runtime).size));
        if (failure === 'symlink') { fs.unlinkSync(runtime); fs.symlinkSync(f.host + '/browser-host/runtime.snapshot.gz', runtime); }
        if (failure === 'traversal') { f.manifest.files[0].path = 'host/../../escape'; fs.writeFileSync(f.stage + '/deployment.json', JSON.stringify(f.manifest)); }
        if (failure === 'missing release') { f.manifest.files = f.manifest.files.filter(file => !file.source); fs.writeFileSync(f.stage + '/deployment.json', JSON.stringify(f.manifest)); }
        assert.throws(() => applyWebDeploy(f.stage, f.live, failure === 'wrong identity' ? 'b'.repeat(40) : commit, id));
        assert.equal(fs.readFileSync(f.live + '/host/index.html', 'utf8'), 'old host');
        assert.equal(fs.readFileSync(f.live + '/host/browser-host/release.json', 'utf8'), '{"id":"previous"}');
    });
}
for (const fail of [false, true]) test(`public cache ${fail ? 'failure retains' : 'success publishes'} the marker`, async t => {
    const f = fixture(t); applyWebDeploy(f.stage, f.live, commit, id);
    const fetcher = async url => url.endsWith('caches.json') ? Response.json([{ name: 'test-cache' }])
        : new Response(new Uint8Array([0]), { status: fail ? 200 : 206, headers: { 'content-range': 'bytes 0-0/1234' } });
    const run = publishWebRelease(f.stage, f.live, commit, id, 'test-cache', fetcher);
    if (fail) { await assert.rejects(run, /Public cache check failed/); assert.equal(JSON.parse(fs.readFileSync(f.live + '/host/browser-host/release.json')).id, 'previous'); }
    else { await run; assert.equal(JSON.parse(fs.readFileSync(f.live + '/host/browser-host/release.json')).id, releaseId); }
});
test('publishing a replacement leaves the previous immutable runtime intact', t => {
    const f = fixture(t); applyWebDeploy(f.stage, f.live, commit, id);
    const old = f.live + '/host/browser-host/releases/' + releaseId + '/runtime.snapshot.gz';
    const bytes = fs.readFileSync(old);
    // A later upload is staged as a new file, never written through the existing hard link.
    f.write(f.live + '/host/browser-host/runtime.snapshot.gz.next', 'new runtime');
    fs.renameSync(f.live + '/host/browser-host/runtime.snapshot.gz.next', f.live + '/host/browser-host/runtime.snapshot.gz');
    assert.deepEqual(fs.readFileSync(old), bytes);
});
const progressPage = 'assets/extensions/rsps-world-auth/osrs-progress.json';
const progressText = '{"updated":"new","categories":[{"name":"Quests","items":[]}]}';
function progressFixture(t, web = '', text = progressText) {
    const f = fixture(t), page = path.join(f.live, web, progressPage), source = path.join(f.dir, 'osrs-progress.json');
    f.write(page, '{"updated":"old"}'); f.write(source, text);
    return { ...f, page, source, read: () => fs.readFileSync(page, 'utf8'), beside: () => fs.readdirSync(path.dirname(page)) };
}
for (const web of ['', 'public/']) test(`the progress page gets the reviewed file (${web}assets)`, t => {
    const f = progressFixture(t, web);
    publishProgress(f.source, f.live);
    assert.equal(f.read(), progressText);
    assert.equal(fs.statSync(f.page).mode & 0o777, 0o644);
    assert.deepEqual(f.beside(), ['osrs-progress.json'], 'nothing is left beside it');
    const before = fs.statSync(f.page).ino;
    publishProgress(f.source, f.live);
    assert.equal(fs.statSync(f.page).ino, before, 'an unchanged file is not rewritten');
});
test('the page gets every field but the parity blocks, and the repository keeps its file', t => {
    // A small file of its own: the Deploy workflow runs this test, so a broken docs/progress/osrs-progress.json must not fail it.
    const file = parity => JSON.stringify({ updated: 'new', categories: [
        { name: 'Quests', items: [{ id: 'a', weight: 2, tasks: { core: 'done' }, devNotes: ['Kept.'], ...parity }, { id: 'b' }] },
        { name: 'Bosses', items: [{ id: 'c', ...parity }] }] });
    const before = file({ parity: { core: { status: 'unverified' } } }), f = progressFixture(t, '', before);
    publishProgress(f.source, f.live);
    assert.equal(f.read(), file());
    assert.equal(fs.readFileSync(f.source, 'utf8'), before);
});
test('both copies are updated when the site has two', t => {
    const f = progressFixture(t);
    f.write(path.join(f.live, 'public', progressPage), '{"updated":"old"}');
    publishProgress(f.source, f.live);
    assert.equal(f.read(), progressText);
    assert.equal(fs.readFileSync(path.join(f.live, 'public', progressPage), 'utf8'), progressText);
});
for (const [blocked, updated] of [['', 'public/'], ['public/', '']]) test(`the other copy is updated when ${blocked}assets can't be, and the error names the one that failed`, t => {
    const f = progressFixture(t), page = web => path.join(f.live, web, progressPage), lines = [];
    f.write(page('public'), '{"updated":"old"}');
    fs.mkdirSync(page(blocked) + '.uploading');
    t.mock.method(console, 'log', line => lines.push(line));
    assert.throws(() => publishProgress(f.source, f.live), error => {
        assert.ok(error.message.startsWith(`${blocked}${progressPage} was not updated: `), error.message);
        assert.ok(!error.message.includes('\n'), 'only that one');
        return true;
    });
    assert.deepEqual(lines, [`Updated ${updated}${progressPage}`]);
    assert.equal(fs.readFileSync(page(updated), 'utf8'), progressText);
    assert.equal(fs.readFileSync(page(blocked), 'utf8'), '{"updated":"old"}');
    // The next deploy that works brings both to the same file.
    fs.rmdirSync(page(blocked) + '.uploading');
    publishProgress(f.source, f.live);
    assert.equal(fs.readFileSync(page(blocked), 'utf8'), progressText);
    assert.deepEqual(lines.slice(1).sort(), [`Updated ${blocked}${progressPage}`, `${updated}${progressPage} is up to date`].sort());
});
for (const [linked, updated] of [['', 'public/'], ['public/', '']]) test(`the page file under ${linked}assets that links out of the site is named, and the other copy is updated`, t => {
    const f = progressFixture(t), page = web => path.join(f.live, web, progressPage), other = path.join(f.dir, 'other');
    f.write(page('public'), '{"updated":"old"}');
    fs.renameSync(page(linked), other); fs.symlinkSync(other, page(linked));
    assert.throws(() => publishProgress(f.source, f.live), error => error.message.startsWith(`${linked}${progressPage} was not updated: Unsafe destination`) && !error.message.includes('\n'));
    assert.equal(fs.readFileSync(page(updated), 'utf8'), progressText);
    assert.equal(fs.readFileSync(other, 'utf8'), '{"updated":"old"}');
});
for (const [web, link, to] of [['public/', 'assets', 'public/assets'], ['', 'public/assets', '../assets'], ['', 'public', '.']]) {
    test(`the real file is updated when ${link} is a link to ${to}`, t => {
        const f = progressFixture(t, web);
        fs.mkdirSync(path.dirname(path.join(f.live, link)), { recursive: true });
        fs.symlinkSync(to, path.join(f.live, link));
        publishProgress(f.source, f.live);
        assert.equal(f.read(), progressText);
        assert.deepEqual(f.beside(), ['osrs-progress.json']);
    });
}
for (const [problem, text] of [['broken JSON', '<<<<<<< HEAD'], ['no categories', '{"categories":[]}'], ['a category without items', '{"categories":[{"name":"Quests"}]}']]) {
    test(`a progress file with ${problem} leaves the page as it was`, t => {
        const f = progressFixture(t, '', text);
        assert.throws(() => publishProgress(f.source, f.live));
        assert.equal(f.read(), '{"updated":"old"}');
    });
}
test('a site without the progress page gets no new files', t => {
    const f = progressFixture(t);
    fs.rmSync(f.live + '/assets', { recursive: true });
    assert.throws(() => publishProgress(f.source, f.live), /not under/);
    assert.ok(!fs.existsSync(f.live + '/assets') && !fs.existsSync(f.live + '/public'));
});
test('a leftover upload is replaced, not written into', t => {
    const f = progressFixture(t), other = path.join(f.dir, 'other');
    fs.writeFileSync(other, 'other', { mode: 0o600 });
    fs.symlinkSync(other, f.page + '.uploading');
    publishProgress(f.source, f.live);
    assert.equal(fs.readFileSync(other, 'utf8'), 'other');
    assert.equal(fs.statSync(other).mode & 0o777, 0o600);
    assert.ok(fs.lstatSync(f.page).isFile());
    assert.equal(f.read(), progressText);
    assert.deepEqual(f.beside(), ['osrs-progress.json']);
});
test('a page file that is a link is refused', t => {
    const f = progressFixture(t), other = path.join(f.dir, 'other');
    fs.renameSync(f.page, other); fs.symlinkSync(other, f.page);
    assert.throws(() => publishProgress(f.source, f.live), /Unsafe destination/);
    assert.equal(fs.readFileSync(other, 'utf8'), '{"updated":"old"}');
});
test('the deploy script\'s own command updates the page', t => {
    const f = progressFixture(t);
    const script = fs.readFileSync(new URL('./deploy-world1.sh', import.meta.url), 'utf8');
    // The "|| printf" keeps a page that can't be updated from failing a deploy that is already live.
    assert.match(script, /web-deploy\.mjs progress \.\.\/docs\/progress\/osrs-progress\.json \/var\/www\/flarum \\\n    \|\| printf /);
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('./web-deploy.mjs', import.meta.url)), 'progress', f.source, f.live], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(f.read(), progressText);
});
