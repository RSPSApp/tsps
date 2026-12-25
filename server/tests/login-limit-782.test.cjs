// Run after `yarn build`: node --test tests/login-limit-782.test.cjs
// The limits on wrong passwords (#782): per address as live, per account, on every login path.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { test, beforeEach } = require('node:test');

// Accounts and DisplayNames write to these paths; keep them off the real data, before `dist` is required.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'login-limit-'));
process.env.TSPS_ACCOUNTS_FILE = path.join(fixture, 'accounts.json');
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(fixture, 'display-names.json');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { GameConstants } = require('../dist/game/GameConstants');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Accounts } = require('../dist/game/entity/impl/player/Accounts');
const { DisplayNames } = require('../dist/game/entity/impl/player/DisplayNames');
const { WebSocketBinaryChannel } = require('../dist/net/BinaryChannel');
const { DataChannelBinaryChannel } = require('../dist/net/webrtc/DataChannelBinaryChannel');
const { BrowserHostHttpChannel } = require('../dist/net/BrowserHostHttpBridge');
const net = require('../dist/net/NetworkBuilder');
const tokens = require('../dist/net/login/LoginTokens');
const {
  LoginLimiter, addressKey, ADDRESS_LIMIT, ADDRESS_LOCK_MS, ACCOUNT_LIMIT, ACCOUNT_WINDOW_MS, TOO_MANY_ATTEMPTS,
} = require('../dist/net/login/LoginLimiter');

const REVISION = 435;
CachePipeline.getActive = () => ({ revision: REVISION });

// The limiter reads Date.now(); tests move it forward.
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;

/** Saves by account. A password "hashes" to `hash:<password>`, so no test waits on scrypt. */
const saves = new Map();
/** Every password the login path checked. */
const checked = [];
/** While set, password checks wait for it: logins in flight. */
let gate = null;
const persistence = {
  load: (name) => saves.get(Accounts.key(name)) ?? null,
  exists: (name) => saves.has(Accounts.key(name)),
  save: () => {},
  saveOffline: () => {},
  flush: async () => {},
  updateOffline: async (name, update) => {
    const save = saves.get(Accounts.key(name));
    if (!save) return false;
    update(save);
    return true;
  },
  checkPassword: async (password, save) => {
    checked.push(password);
    if (gate) await gate;
    return save.getPasswordHashWithSalt() === `hash:${password}`;
  },
  encryptPassword: async (password) => `hash:${password}`,
};

function seed(name, password) {
  const save = {
    attributes: {},
    getPasswordHashWithSalt: () => `hash:${password}`,
    getDisplayName: () => name,
    applyToPlayer() {},
  };
  saves.set(Accounts.key(name), save);
  return save;
}

beforeEach(() => {
  saves.clear();
  checked.length = 0;
  gate = null;
  skew = 0;
  Accounts.reset();
  fs.rmSync(process.env.TSPS_ACCOUNTS_FILE, { force: true });
  DisplayNames.reset();
  fs.rmSync(process.env.TSPS_DISPLAY_NAMES_FILE, { force: true });
  net.ClientConnection.pendingNames.clear();
  GameConstants.PLAYER_PERSISTENCE = persistence;
  LoginLimiter.clear();
});

function stubChannel(remoteAddress) {
  const sent = [];
  return {
    sent,
    kind: 'test',
    remoteAddress,
    isOpen: () => true,
    send(packet) { sent.push(Buffer.from(packet)); return true; },
    close() {},
    onData() {},
    onError() {},
    onClose() {},
  };
}

function readString(buffer, offset) {
  const end = buffer.indexOf(0, offset);
  return [buffer.toString('latin1', offset, end), end + 1];
}

function decodeResponse(sent) {
  const packet = sent.find((bytes) => bytes[0] === 3);
  assert.ok(packet, 'a login response was sent');
  const body = packet.subarray(2);
  const [error] = readString(body, 5);
  return { success: body[0] === 1, code: body.readInt32BE(1), error };
}

/** Logs in on a fresh connection and returns the decoded LOGIN_RESPONSE. */
async function login(username, password, { address = '203.0.113.1', flags = 0, channel = stubChannel(address) } = {}) {
  const connection = new net.ClientConnection(channel);
  connection.inject([{ type: 'login', username, password, revision: REVISION, flags }]);
  await connection.idle();
  net.ClientConnection.pendingNames.clear();
  return decodeResponse(channel.sent);
}

async function wrongPasswords(count, username, address) {
  for (let i = 0; i < count; i++) {
    const result = await login(username, `guess${i}`, { address });
    assert.equal(result.code, 3, `wrong password ${i + 1} is checked and refused`);
  }
}

function assertRefused(result, message) {
  assert.equal(result.success, false, message);
  assert.equal(result.code, TOO_MANY_ATTEMPTS, message);
  assert.equal(result.error, 'Too many login attempts.', message);
}

test('addresses are limited by IPv4 address or IPv6 /64', () => {
  assert.equal(addressKey('198.51.100.7'), '198.51.100.7');
  assert.equal(addressKey('::ffff:198.51.100.7'), '198.51.100.7', 'an IPv4 address seen through IPv6 is itself');
  assert.equal(addressKey('::ffff:c633:6407'), '198.51.100.7');
  assert.equal(addressKey('2001:db8:1:2::9'), '2001:db8:1:2::/64');
  assert.equal(addressKey('2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64', 'one /64 is one address');
  assert.equal(addressKey('2001:db8:1:3::9'), '2001:db8:1:3::/64');
  assert.equal(addressKey('2001:db8::'), '2001:db8:0:0::/64');
  assert.equal(addressKey('64:ff9b::198.51.100.7'), '64:ff9b:0:0::/64');
  assert.equal(addressKey('fe80::1%eth0'), 'fe80:0:0:0::/64');
  assert.equal(addressKey('headless'), 'headless', 'a channel\'s own name is its address');
  assert.equal(addressKey(''), 'unidentified', 'connections with no address share one');
});

test('five wrong passwords in a row shut an address out of every account, the right one included', async () => {
  seed('Victim', 'secret');
  seed('Other', 'other1');
  await wrongPasswords(ADDRESS_LIMIT, 'Victim', '198.51.100.7');
  assert.equal(checked.length, ADDRESS_LIMIT);

  assertRefused(await login('Victim', 'secret', { address: '198.51.100.7' }), 'the right password is refused too');
  assertRefused(await login('Other', 'other1', { address: '198.51.100.7' }), 'and every other account');
  assertRefused(await login('Newname', 'fresh1', { address: '198.51.100.7' }), 'and a new one');
  assert.equal(checked.length, ADDRESS_LIMIT, 'a refused password is never checked');
  assert.equal(saves.size, 2, 'no account was made');

  assert.equal((await login('Victim', 'secret', { address: '198.51.100.8' })).success, true, 'another address still logs in');
  assert.equal((await login('Victim', 'secret', { address: '2001:db8:1:2::7' })).success, true);
});

test('the lock lifts after five minutes', async () => {
  seed('Victim', 'secret');
  await wrongPasswords(ADDRESS_LIMIT, 'Victim', '198.51.100.7');
  skew = ADDRESS_LOCK_MS - 1000;
  assertRefused(await login('Victim', 'secret', { address: '198.51.100.7' }));
  skew = ADDRESS_LOCK_MS;
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.7' })).success, true);
});

test('IPv6 addresses in one /64 share a lock', async () => {
  seed('Victim', 'secret');
  for (let i = 1; i <= ADDRESS_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { address: `2001:db8:1:2::${i}` })).code, 3);
  }
  assertRefused(await login('Victim', 'secret', { address: '2001:db8:1:2:ffff::1' }));
  assert.equal((await login('Victim', 'secret', { address: '2001:db8:1:3::1' })).success, true, 'the next /64 is another address');
});

test('a good login restarts the count, for the account it logged in to', async () => {
  seed('Victim', 'secret');
  seed('Attacker', 'mine12');
  await wrongPasswords(ADDRESS_LIMIT - 1, 'Victim', '198.51.100.7');
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.7' })).success, true);
  await wrongPasswords(ADDRESS_LIMIT - 1, 'Victim', '198.51.100.7');
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.7' })).success, true, 'a mistyped password and then the right one is fine');

  // Logging in to an account of one's own doesn't wipe the guesses at another.
  await wrongPasswords(ADDRESS_LIMIT - 1, 'Victim', '198.51.100.7');
  assert.equal((await login('Attacker', 'mine12', { address: '198.51.100.7' })).success, true);
  assert.equal((await login('Victim', 'guess-last', { address: '198.51.100.7' })).code, 3);
  assertRefused(await login('Victim', 'secret', { address: '198.51.100.7' }));
});

test('a run of wrong passwords ends after five minutes without one', async () => {
  seed('Victim', 'secret');
  await wrongPasswords(ADDRESS_LIMIT - 1, 'Victim', '198.51.100.7');
  skew = ADDRESS_LOCK_MS;
  await wrongPasswords(ADDRESS_LIMIT - 1, 'Victim', '198.51.100.7');
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.7' })).success, true);
});

test('remembered logins are never limited, and wrong tokens don\'t count', async () => {
  const save = seed('Victim', 'secret');
  const issued = tokens.issueLoginToken([], Date.now());
  save.attributes[tokens.LOGIN_TOKENS_ATTRIBUTE] = issued.entries;
  await wrongPasswords(ADDRESS_LIMIT, 'Victim', '198.51.100.7');
  assertRefused(await login('Victim', 'secret', { address: '198.51.100.7' }));
  const remembered = await login('Victim', issued.token, { address: '198.51.100.7', flags: tokens.LOGIN_FLAG_TOKEN });
  assert.equal(remembered.success, true, '"Stay logged in" still gets in from a shut-out address');

  for (let i = 0; i < ADDRESS_LIMIT * 2; i++) {
    assert.equal((await login('Victim', `made-up-token-${i}`, { address: '198.51.100.8', flags: tokens.LOGIN_FLAG_TOKEN })).code, 3);
  }
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.8' })).success, true);
});

test('twenty wrong passwords for an account refuse it the addresses that never logged in to it', async () => {
  const save = seed('Victim', 'secret');
  seed('Other', 'other1');
  const issued = tokens.issueLoginToken([], Date.now());
  save.attributes[tokens.LOGIN_TOKENS_ATTRIBUTE] = issued.entries;
  assert.equal((await login('Victim', 'secret', { address: '192.0.2.1' })).success, true, 'the owner, at home');

  for (let i = 0; i < ACCOUNT_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { address: `10.0.0.${i + 1}` })).code, 3, 'one guess from each address');
  }
  assertRefused(await login('Victim', 'secret', { address: '10.0.1.1' }), 'a new address is refused, the right password too');
  assert.equal(checked.length, ACCOUNT_LIMIT + 1, 'without checking it');
  assert.equal((await login('Victim', 'secret', { address: '192.0.2.1' })).success, true, 'the owner still gets in from home');
  const remembered = await login('Victim', issued.token, { address: '10.0.1.1', flags: tokens.LOGIN_FLAG_TOKEN });
  assert.equal(remembered.success, true, 'and with "Stay logged in" from anywhere');
  assert.equal((await login('Other', 'other1', { address: '10.0.1.1' })).success, true, 'other accounts are untouched');

  skew = ACCOUNT_WINDOW_MS;
  assert.equal((await login('Victim', 'secret', { address: '10.0.1.1' })).success, true, 'the wrong passwords age out');
});

test('logins sent together get no extra guesses', async () => {
  const names = Array.from({ length: ADDRESS_LIMIT * 2 }, (_, i) => `Acct${i}`);
  for (const name of names) seed(name, 'secret');
  let release;
  gate = new Promise((resolve) => { release = resolve; });
  const results = Promise.all(names.map((name) => login(name, 'guess', { address: '198.51.100.7' })));
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(checked.length, ADDRESS_LIMIT, 'only as many checks run as there are wrong passwords left');
  release();
  const codes = (await results).map((result) => result.code).sort((a, b) => a - b);
  assert.deepEqual(codes, [...Array(ADDRESS_LIMIT).fill(3), ...Array(ADDRESS_LIMIT).fill(TOO_MANY_ATTEMPTS)]);
  assertRefused(await login('Acct0', 'secret', { address: '198.51.100.7' }), 'and the five that ran shut the address out');
});

test('logins sent together all get in when their passwords are right, a few at a time', async () => {
  // As the agent MCP's load_spawn does: 25 at once from "headless".
  const names = Array.from({ length: 25 }, (_, i) => `Load${i}`);
  for (const name of names) seed(name, 'loadtest');
  let release;
  gate = new Promise((resolve) => { release = resolve; });
  const results = Promise.all(names.map((name) => login(name, 'loadtest', { address: 'headless' })));
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(checked.length, ADDRESS_LIMIT, 'the rest wait for a check to end');
  release();
  assert.deepEqual((await results).map((result) => result.success), names.map(() => true));
  assert.equal(checked.length, names.length);
});

test('a new account isn\'t held up by checks running from its address, only by its lock', async () => {
  const names = Array.from({ length: ADDRESS_LIMIT }, (_, i) => `Acct${i}`);
  for (const name of names) seed(name, 'secret');
  let release;
  gate = new Promise((resolve) => { release = resolve; });
  const guesses = Promise.all(names.map((name) => login(name, 'guess', { address: '198.51.100.7' })));
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await login('Newbie', 'fresh1', { address: '198.51.100.7' })).success, true, 'nothing to guess');
  release();
  assert.deepEqual((await guesses).map((result) => result.code), names.map(() => 3));
  assertRefused(await login('Newbie2', 'fresh1', { address: '198.51.100.7' }), 'once shut out, no new account either');
});

test('any login that gets in makes its address one the owner used, a remembered one too', async () => {
  // Nothing is known after a restart; a remembered login or a new account counts as much as a password.
  const save = seed('Victim', 'secret');
  const issued = tokens.issueLoginToken([], Date.now());
  save.attributes[tokens.LOGIN_TOKENS_ATTRIBUTE] = issued.entries;
  assert.equal((await login('Victim', issued.token, { address: '192.0.2.1', flags: tokens.LOGIN_FLAG_TOKEN })).success, true);
  assert.equal((await login('Fresh', 'fresh1', { address: '192.0.2.5' })).success, true, 'a new account');
  seed('Fresh', 'fresh1'); // as its first save would
  for (const name of ['Victim', 'Fresh']) {
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      assert.equal((await login(name, `guess${i}`, { address: `10.0.${name.length}.${i + 1}` })).code, 3);
    }
  }
  assertRefused(await login('Victim', 'secret', { address: '10.0.9.9' }));
  assert.equal((await login('Victim', 'secret', { address: '192.0.2.1' })).success, true);
  assert.equal((await login('Fresh', 'fresh1', { address: '192.0.2.5' })).success, true);
});

test('checks still running count against the account limit too', () => {
  const now = Date.now();
  const running = [];
  for (let i = 0; i < ACCOUNT_LIMIT; i++) running.push(LoginLimiter.begin(`10.0.0.${i + 1}`, 'victim', now));
  assert.ok(running.every(Boolean));
  assert.equal(LoginLimiter.begin('10.0.1.1', 'victim', now), undefined);
  for (const attempt of running) attempt.finish(false, now);
  assert.equal(LoginLimiter.begin('10.0.1.1', 'victim', now), undefined, 'twenty wrong passwords');
  assert.ok(LoginLimiter.begin('10.0.1.1', 'other', now));
});

test('every login path is limited: the agent MCP\'s headless logins', async () => {
  seed('Victim', 'secret');
  for (let i = 0; i < ADDRESS_LIMIT; i++) {
    assert.deepEqual(await net.connectHeadlessClient('Victim', `guess${i}`), { error: 'Invalid username or password.' });
    net.ClientConnection.pendingNames.clear();
  }
  assert.deepEqual(await net.connectHeadlessClient('Victim', 'secret'), { error: 'Too many login attempts.' });
  assert.equal(checked.length, ADDRESS_LIMIT);
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.7' })).success, true, 'other addresses still log in');
  // Every headless client has one address, so it counts per account: other agents still log in.
  seed('Other', 'other1');
  // (Here a login that gets past the password stops at entering the world, which needs a game.)
  const other = await net.connectHeadlessClient('Other', 'other1');
  assert.notEqual(other.error, 'Too many login attempts.', 'another account through the agent MCP is not refused');
  assert.equal(checked.at(-1), 'other1', 'its password was checked');
});

test('every login path is limited: the RuneLite gateway, by each player\'s own address', async () => {
  seed('Victim', 'secret');
  // The gateway connects from loopback and forwards the player's address in X-Real-IP (TspsSocket).
  function gatewayChannel(playerIp) {
    const sent = [];
    const socket = { readyState: 1, bufferedAmount: 0, send: (payload) => sent.push(Buffer.from(payload)), close() {}, on() {} };
    const channel = new WebSocketBinaryChannel(socket, { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-real-ip': playerIp } });
    return Object.assign(channel, { sent });
  }
  for (let i = 0; i < ADDRESS_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { channel: gatewayChannel('198.51.100.7') })).code, 3);
  }
  assertRefused(await login('Victim', 'secret', { channel: gatewayChannel('198.51.100.7') }));
  assert.equal((await login('Victim', 'secret', { channel: gatewayChannel('198.51.100.8') })).success, true,
    'another player behind the same gateway still logs in');
});

/** A WebSocket from `peer`, naming `realIp` in X-Real-IP unless it is undefined. */
function socketChannel(peer, realIp) {
  const sent = [];
  const socket = { readyState: 1, bufferedAmount: 0, send: (payload) => sent.push(Buffer.from(payload)), close() {}, on() {} };
  const headers = realIp === undefined ? {} : { 'x-real-ip': realIp };
  return Object.assign(new WebSocketBinaryChannel(socket, { socket: { remoteAddress: peer }, headers }), { sent });
}

test('X-Real-IP from a client that is no trusted proxy changes nothing: no extra guesses', async () => {
  const names = Array.from({ length: ADDRESS_LIMIT + 1 }, (_, i) => `Acct${i}`);
  for (const name of names) seed(name, 'secret');
  assert.equal(socketChannel('203.0.113.66', '198.51.100.7').remoteAddress, '203.0.113.66');
  assert.equal(socketChannel('203.0.113.66', 'x').sharedAddress, false);
  // A new made-up address each time, and a different account each time.
  for (let i = 0; i < ADDRESS_LIMIT; i++) {
    assert.equal((await login(names[i], 'guess', { channel: socketChannel('203.0.113.66', `198.51.100.${i + 1}`) })).code, 3);
  }
  assertRefused(await login(names[ADDRESS_LIMIT], 'secret', { channel: socketChannel('203.0.113.66', 'x') }), 'five in all, not five per account');
  assertRefused(await login(names[ADDRESS_LIMIT], 'secret', { channel: socketChannel('203.0.113.66') }), 'with or without the header');
  assert.equal(checked.length, ADDRESS_LIMIT);
});

test('a gateway on another host named in TRUSTED_PROXY_ADDRESSES is limited by each player\'s own address', async (t) => {
  process.env.TRUSTED_PROXY_ADDRESSES = '192.0.2.50, 10.20.0.0/16, 2001:db8:9::5, not-an-address, 10.0.0.0/99';
  t.after(() => { delete process.env.TRUSTED_PROXY_ADDRESSES; });
  seed('Victim', 'secret');
  seed('Bystander', 'mine1');
  for (const peer of ['192.0.2.50', '::ffff:192.0.2.50', '10.20.3.4', '2001:db8:9::5']) {
    assert.equal(socketChannel(peer, '198.51.100.7').remoteAddress, '198.51.100.7', peer);
    assert.equal(socketChannel(peer, '198.51.100.7').sharedAddress, false, peer);
  }
  for (const peer of ['192.0.2.51', '10.21.0.1', '2001:db8:9::6', '10.0.0.1', '']) {
    assert.equal(socketChannel(peer, '198.51.100.7').remoteAddress, peer, `${peer} is not listed`);
  }
  for (let i = 0; i < ADDRESS_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { channel: socketChannel('192.0.2.50', '198.51.100.7') })).code, 3);
  }
  assertRefused(await login('Bystander', 'mine1', { channel: socketChannel('192.0.2.50', '198.51.100.7') }), 'the guesser is shut out');
  assert.equal((await login('Bystander', 'mine1', { channel: socketChannel('192.0.2.50', '198.51.100.8') })).success, true,
    'another player behind the same gateway still logs in');
  assert.equal((await login('Victim', 'secret', { channel: socketChannel('192.0.2.50', '198.51.100.9') })).success, true);

  // Each unlisted sender is reported once, so one stranger can't use up the operator's only hint.
  const warnings = [];
  t.mock.method(console, 'warn', (line) => warnings.push(line));
  for (const peer of ['192.0.2.60', '192.0.2.60', '192.0.2.61']) void socketChannel(peer, 'x').remoteAddress;
  assert.equal(warnings.length, 2);
  assert.match(warnings[1], /192\.0\.2\.61.*TRUSTED_PROXY_ADDRESSES/);

  // One that names no player speaks for all of them, so it counts per account.
  assert.equal(socketChannel('192.0.2.50').remoteAddress, '192.0.2.50');
  assert.equal(socketChannel('192.0.2.50').sharedAddress, true);
  assert.equal(socketChannel('192.0.2.50', 'x').sharedAddress, true);
});

test('a neighbour\'s wrong passwords don\'t shut an owner out of an address they have used', async () => {
  // Two players behind one NAT: its address is an ordinary one.
  seed('Owner', 'secret');
  seed('Victim', 'other1');
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true);
  await wrongPasswords(ADDRESS_LIMIT, 'Victim', '198.51.100.7');
  assertRefused(await login('Victim', 'other1', { address: '198.51.100.7' }), 'an account never seen here is still shut out');
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true, 'the owner still logs in');
});

test('an address the owner has used gets five wrong passwords for that account too, no more', async () => {
  seed('Owner', 'secret');
  seed('Other', 'other1');
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true);
  // Already shut out for other accounts: that adds no guesses at this one.
  await wrongPasswords(ADDRESS_LIMIT, 'Other', '198.51.100.7');
  await wrongPasswords(ADDRESS_LIMIT, 'Owner', '198.51.100.7');
  const before = checked.length;
  assertRefused(await login('Owner', 'secret', { address: '198.51.100.7' }));
  assert.equal(checked.length, before, 'the refused password is never checked');
  skew = ADDRESS_LOCK_MS;
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true);
});

test('an owner back at their address is not held to the account limit, even while it is shut out', async () => {
  seed('Owner', 'secret');
  seed('Other', 'other1');
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true);
  for (let i = 0; i < ACCOUNT_LIMIT; i++) {
    assert.equal((await login('Owner', `guess${i}`, { address: `10.0.0.${i + 1}` })).code, 3);
  }
  await wrongPasswords(ADDRESS_LIMIT, 'Other', '198.51.100.7');
  assert.equal((await login('Owner', 'secret', { address: '198.51.100.7' })).success, true);
});

test('every login path is limited: WebRTC, a relayed connection by its relay', async () => {
  seed('Victim', 'secret');
  function webRtcChannel(remote) {
    const sent = [];
    const dataChannel = { binaryType: '', readyState: 'open', bufferedAmount: 0, addEventListener() {}, send: (payload) => sent.push(Buffer.from(payload)), close() {} };
    const peer = { selectedCandidatePair: () => ({ local: { type: 'host', address: '10.9.9.9' }, remote }) };
    return Object.assign(new DataChannelBinaryChannel(dataChannel, peer), { sent });
  }
  const direct = { type: 'srflx', address: '198.51.100.7' };
  for (let i = 0; i < ADDRESS_LIMIT; i++) assert.equal((await login('Victim', `guess${i}`, { channel: webRtcChannel(direct) })).code, 3);
  assertRefused(await login('Victim', 'secret', { channel: webRtcChannel(direct) }));

  // A relay hides the player's address (remoteAddress ""), so its connections count as the relay's,
  // whatever the client calls its candidates: forcing a relay gets no unlimited guesses.
  const relayed = { type: 'relay', address: '192.0.2.200' };
  assert.equal(webRtcChannel(relayed).remoteAddress, '');
  assert.equal(webRtcChannel(relayed).sourceAddress, '192.0.2.200');
  for (let i = 0; i < ADDRESS_LIMIT; i++) assert.equal((await login('Victim', `guess${i}`, { channel: webRtcChannel(relayed) })).code, 3);
  assertRefused(await login('Victim', 'secret', { channel: webRtcChannel(relayed) }));
  assert.equal((await login('Victim', 'secret', { channel: webRtcChannel({ type: 'relay', address: '192.0.2.201' }) })).success, true);
});

test('relayed players share their relay\'s address, so only the account guessed at is limited there', async () => {
  seed('Victim', 'secret');
  seed('Bystander', 'mine1');
  function relayedChannel(relay = '192.0.2.200') {
    const sent = [];
    const dataChannel = { binaryType: '', readyState: 'open', bufferedAmount: 0, addEventListener() {}, send: (payload) => sent.push(Buffer.from(payload)), close() {} };
    const peer = { selectedCandidatePair: () => ({ local: { type: 'host', address: '10.9.9.9' }, remote: { type: 'relay', address: relay } }) };
    return Object.assign(new DataChannelBinaryChannel(dataChannel, peer), { sent });
  }
  assert.equal(relayedChannel().sharedAddress, true);
  for (let i = 0; i < ADDRESS_LIMIT; i++) assert.equal((await login('Victim', `guess${i}`, { channel: relayedChannel() })).code, 3);
  assertRefused(await login('Victim', 'secret', { channel: relayedChannel() }), 'the guesser gets no more than five');
  assert.equal(checked.length, ADDRESS_LIMIT, 'the refused login checked no password');
  assert.equal((await login('Bystander', 'mine1', { channel: relayedChannel() })).success, true,
    'another player on the same relay still logs in');
  assert.equal(LoginLimiter.addressLocked('192.0.2.200', Date.now()), false, 'the relay itself isn\'t shut out');
});

test('a shared address never counts as one the owner used, so the account limit always applies there', async () => {
  seed('Victim', 'secret');
  function relayedChannel() {
    const sent = [];
    const dataChannel = { binaryType: '', readyState: 'open', bufferedAmount: 0, addEventListener() {}, send: (payload) => sent.push(Buffer.from(payload)), close() {} };
    const peer = { selectedCandidatePair: () => ({ local: { type: 'host', address: '10.9.9.9' }, remote: { type: 'relay', address: '192.0.2.200' } }) };
    return Object.assign(new DataChannelBinaryChannel(dataChannel, peer), { sent });
  }
  assert.equal((await login('Victim', 'secret', { channel: relayedChannel() })).success, true);
  for (let i = 0; i < ACCOUNT_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { address: `10.0.0.${i + 1}` })).code, 3);
  }
  assertRefused(await login('Victim', 'secret', { channel: relayedChannel() }), 'anyone could have used the relay');
});

test('the browser host is a shared address: its players don\'t lock each other out', async () => {
  seed('Victim', 'secret');
  seed('Bystander', 'mine1');
  function hostedChannel() {
    const sent = [];
    return Object.assign(new BrowserHostHttpChannel(), { sent, send: (payload) => sent.push(Buffer.from(payload)), isOpen: () => true });
  }
  assert.equal(hostedChannel().sharedAddress, true);
  for (let i = 0; i < ADDRESS_LIMIT; i++) assert.equal((await login('Victim', `guess${i}`, { channel: hostedChannel() })).code, 3);
  assertRefused(await login('Victim', 'secret', { channel: hostedChannel() }));
  assert.equal((await login('Bystander', 'mine1', { channel: hostedChannel() })).success, true);
});

test('connections with no address count per account, and never as the owner\'s', async () => {
  seed('Victim', 'secret');
  assert.equal((await login('Victim', 'secret', { address: '' })).success, true);
  for (let i = 0; i < ADDRESS_LIMIT; i++) assert.equal((await login('Victim', `guess${i}`, { address: '' })).code, 3);
  assertRefused(await login('Victim', 'secret', { address: '' }));
  assert.equal((await login('Victim', 'secret', { address: '198.51.100.8' })).success, true);
  seed('Bystander', 'mine1');
  assert.equal((await login('Bystander', 'mine1', { address: '' })).success, true, 'counted per account, as a shared address');

  LoginLimiter.clear();
  assert.equal((await login('Victim', 'secret', { address: '' })).success, true);
  for (let i = 0; i < ACCOUNT_LIMIT; i++) {
    assert.equal((await login('Victim', `guess${i}`, { address: `10.0.0.${i + 1}` })).code, 3);
  }
  assertRefused(await login('Victim', 'secret', { address: '' }));
});

test('a full table drops its least recently used entry', () => {
  const { MAX_ADDRESSES } = require('../dist/net/login/LoginLimiter');
  const now = Date.now();
  for (let i = 0; i < ADDRESS_LIMIT; i++) LoginLimiter.begin('198.51.100.7', `acct${i}`, now).finish(false, now);
  assert.equal(LoginLimiter.addressLocked('198.51.100.7', now), true);
  for (let i = 0; i < MAX_ADDRESSES; i++) {
    const address = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
    LoginLimiter.begin(address, `acct-${i}`, now + 1).finish(false, now + 1);
  }
  assert.equal(LoginLimiter.addressLocked('198.51.100.7', now + 1), false, 'the oldest entry made room');
});
