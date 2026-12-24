"use strict";
// A fake sdk written as { read, queries, write, actions, ...rest } is given the shape a real one has: the four groups under `client`.
// In place, so a spy or a closure that holds the object still sees the same one.
function clientOf(fake) {
  const client = {};
  for (const group of ["read", "queries", "write", "actions"]) {
    if (group in fake) { client[group] = fake[group]; delete fake[group]; }
  }
  fake.client = client;
  return fake;
}
module.exports = { clientOf };
