import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createTalkRelay } from "../src/camera-talk.js";

function fakeSocket() {
  const socket = new EventEmitter();
  Object.assign(socket, { readyState: 1, sent: [], closed: null, send: (data) => socket.sent.push(JSON.parse(data)) });
  socket.close = (code, reason) => { socket.readyState = 3; socket.closed = { code, reason }; };
  return socket;
}

function fakeWorker() {
  const worker = new EventEmitter();
  worker.written = [];
  worker.ended = false;
  worker.stdin = Object.assign(new EventEmitter(), { writableLength: 0, write: (data) => worker.written.push(data), end: () => { worker.ended = true; } });
  worker.stdout = new EventEmitter();
  worker.stderr = new EventEmitter();
  worker.kill = () => {};
  return worker;
}

const camera = { cameraId: "camera", deviceId: "DEVICE1" };

test("audio is relayed only after the camera is ready, and stops when the browser leaves", () => {
  const worker = fakeWorker();
  const relay = createTalkRelay({ start: () => worker });
  const socket = fakeSocket();
  relay.connect(socket, camera);
  socket.emit("message", Buffer.from("early"), true);
  worker.stdout.emit("data", Buffer.from("ready\n"));
  socket.emit("message", Buffer.from("audio"), true);
  socket.emit("message", Buffer.from("text"), false);
  worker.stdin.writableLength = 9000;
  socket.emit("message", Buffer.from("late"), true);
  assert.deepEqual(socket.sent, [{ type: "ready" }]);
  assert.deepEqual(worker.written.map(String), ["audio"]);
  socket.emit("close");
  assert.equal(worker.ended, true);
  worker.emit("exit", 0);
});

test("a camera accepts one talker at a time and is released afterwards", () => {
  const workers = [];
  const relay = createTalkRelay({ start: () => { workers.push(fakeWorker()); return workers.at(-1); } });
  const first = fakeSocket();
  const second = fakeSocket();
  assert.equal(relay.connect(first, camera), true);
  assert.equal(relay.connect(second, camera), false);
  assert.equal(second.closed.code, 1013);
  workers[0].emit("exit", 1);
  assert.match(first.closed.reason, /did not accept/);
  const third = fakeSocket();
  assert.equal(relay.connect(third, camera), true);
  relay.closeAll();
  assert.equal(third.closed.code, 1001);
  workers[1].emit("exit", 0);
});
