// Run after `yarn build`: node --test tests/removed-object-list.test.cjs
// World.getRemovedObjects() is a RemovedObjectList: still the array plugins push to and splice, plus a by-tile lookup
// (RegionManager.mapObjectsAt asks it for every tile a route search looks at, where it used to filter the whole list).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RemovedObjectList } = require('../dist/game/entity/impl/object/RemovedObjectList');

const object = (x, y, z, name) => ({ name, getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => z }) });

test('the by-tile lookup follows every way plugins change the list', () => {
  const list = new RemovedObjectList();
  const a = object(3200, 3200, 0, 'a'), b = object(3200, 3200, 0, 'b'), c = object(3201, 3200, 1, 'c');
  list.push(a, c);
  assert.deepEqual(list.onTile(3200, 3200, 0), [a]);
  assert.deepEqual(list.onTile(3201, 3200, 1), [c]);
  assert.deepEqual(list.onTile(3201, 3200, 0), []);
  list.push(b);
  assert.deepEqual(list.onTile(3200, 3200, 0), [a, b], 'a push after a lookup is seen');
  list.splice(list.indexOf(a), 1);
  assert.deepEqual(list.onTile(3200, 3200, 0), [b], 'a splice is seen (Doors, Hunter, Wintertodt splice it directly)');
  list.pop();
  assert.deepEqual(list.onTile(3200, 3200, 0), [], 'a pop is seen');
  list.unshift(a);
  list.shift();
  assert.deepEqual(list.onTile(3200, 3200, 0), []);
  assert.equal(list.length, 1);
});

test('it is still an array, and what it returns from splice or filter is a plain array', () => {
  const list = new RemovedObjectList();
  const a = object(1, 2, 0, 'a');
  list.push(a);
  assert.ok(Array.isArray(list));
  assert.equal(list.some((o) => o === a), true);
  assert.equal(list.filter(() => true).constructor, Array);
  assert.equal(list.splice(0, 1).constructor, Array);
  assert.deepEqual([...list], []);
});
