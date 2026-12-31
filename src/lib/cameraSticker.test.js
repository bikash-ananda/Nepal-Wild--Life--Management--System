import assert from "node:assert/strict";
import test from "node:test";
import { parseCameraSticker } from "./cameraSticker.js";

test("camera stickers give the serial number and model, never the safety code", () => {
  assert.deepEqual(parseCameraSticker("{SN:8e0a090pag6a001,DT:DH-H3I,SC:L2ABCDEF,NC:15}"), { serial: "8E0A090PAG6A001", model: "DH-H3I" });
  assert.deepEqual(parseCameraSticker('{"SN":"8E0A090PAG6A001","DT":"H3I"}'), { serial: "8E0A090PAG6A001", model: "H3I" });
  assert.deepEqual(parseCameraSticker(" 8E0A090PAG6A001 "), { serial: "8E0A090PAG6A001", model: "" });
});

test("other QR codes are ignored", () => {
  for (const value of ["", "https://www.dahuasecurity.com/app", "WIFI:S:farm;P:secret;;", "{SC:L2ABCDEF}", "12345"]) assert.equal(parseCameraSticker(value), null);
});
