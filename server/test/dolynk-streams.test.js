import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createDiscovery } from "../src/dolynk-discovery.js";
import { createStreamSupervisor } from "../src/dolynk-streams.js";

const row = (id) => ({ camera_id: id, path_name: `path_${id}` });

function setup(options = {}) {
  const state = { time: 0, paths: new Map(), started: [], stopped: [] };
  const supervisor = createStreamSupervisor({
    now: () => state.time, getPaths: async () => state.paths, ensurePath: async () => {}, deletePath: async () => {},
    startWorker: ({ camera_id: id }) => {
      state.started.push(id);
      const process = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => state.stopped.push(id) });
      state.process = process;
      return process;
    }, ...options,
  });
  return { state, supervisor };
}

test("a camera streams only while someone is watching", async () => {
  const { state, supervisor } = setup();
  await supervisor.reconcile([row("a"), row("b")]);
  assert.deepEqual(state.started, []);
  supervisor.want("a");
  await supervisor.reconcile([row("a"), row("b")]);
  assert.deepEqual(state.started, ["a"]);
  state.paths.set("path_a", { ready: true, readers: 1 });
  state.time = 300000;
  await supervisor.reconcile([row("a"), row("b")]);
  state.paths.set("path_a", { ready: true, readers: 0 });
  state.time += 59000;
  await supervisor.reconcile([row("a"), row("b")]);
  assert.deepEqual(state.stopped, []);
  state.time += 2000;
  await supervisor.reconcile([row("a"), row("b")]);
  assert.deepEqual(state.stopped, ["a"]);
});

test("an unreachable relay does not end a stream, and a stopped publisher is restarted", async () => {
  const { state, supervisor } = setup();
  supervisor.want("a");
  await supervisor.reconcile([row("a")]);
  state.paths = null;
  state.time = 500000;
  await supervisor.reconcile([row("a")]);
  assert.deepEqual(state.stopped, []);
  state.process.emit("exit", 1);
  assert.match(supervisor.error("a"), /retry/);
  await supervisor.reconcile([row("a")]);
  assert.deepEqual(state.started, ["a", "a"]);
});

test("the number of simultaneous streams is limited and frees up", async () => {
  const { state, supervisor } = setup({ maxStreams: 1 });
  supervisor.want("a");
  assert.throws(() => supervisor.want("b"), { statusCode: 503 });
  supervisor.want("a");
  await supervisor.reconcile([row("a"), row("b")]);
  state.time = 61000;
  await supervisor.reconcile([row("a"), row("b")]);
  supervisor.want("b");
});

test("discovery adds only new devices and keeps cameras when DoLynk fails", async () => {
  const known = ["OLD", "IGNORED"];
  const registered = [];
  let devices = [{ device_id: "OLD", name: "Old", online: false }, { device_id: "IGNORED", name: "No", online: true }, { device_id: "NEW", name: "New", online: true }, { device_id: "RACE", name: "Race", online: true }];
  const discovery = createDiscovery({
    listDevices: async () => { if (!devices) throw new Error("down"); return devices; },
    pool: { query: async () => ({ rows: known.map((device_id) => ({ device_id })) }) },
    register: async ({ deviceId }) => {
      if (deviceId === "RACE") throw Object.assign(new Error("duplicate"), { code: "23505" });
      registered.push(deviceId); known.push(deviceId);
    },
  });
  assert.equal(discovery.isOnline("NEW"), null);
  assert.deepEqual(await discovery.sync(), { found: 4, added: 1 });
  await discovery.sync();
  assert.deepEqual(registered, ["NEW"]);
  assert.equal(discovery.isOnline("NEW"), true);
  assert.equal(discovery.isOnline("OLD"), false);
  devices = null;
  await assert.rejects(discovery.sync(), /down/);
  assert.equal(discovery.isOnline("NEW"), true);
});
