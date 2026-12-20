import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const master = JSON.parse(readFileSync(new URL("./nepalAdministrativeLocations.master.json", import.meta.url), "utf8"));

test("Nepal administrative master contains all official hierarchy counts", () => {
  assert.equal(master.provinces.length, 7);
  assert.equal(master.districts.length, 77);
  assert.equal(master.localLevels.length, 753);
  assert.equal(master.localLevels.reduce((sum, item) => sum + item.wards.length, 0), 6743);
  const types = master.localLevels.reduce((counts, item) => {
    counts[item.typeEn] = (counts[item.typeEn] || 0) + 1;
    return counts;
  }, {});
  assert.deepEqual(types, {
    "Metropolitan City": 6,
    "Sub-Metropolitan City": 11,
    Municipality: 276,
    "Rural Municipality": 460,
  });
});

test("administrative and ward codes are unique and linked", () => {
  const localCodes = master.localLevels.map((item) => item.code);
  const wardCodes = master.localLevels.flatMap((item) => item.wards.map((ward) => ward.code));
  assert.equal(new Set(localCodes).size, 753);
  assert.equal(new Set(wardCodes).size, 6743);
  for (const item of master.localLevels) {
    assert.ok(master.provinces.some((province) => province.code === item.provinceCode));
    assert.ok(master.districts.some((district) => district.code === item.districtCode && district.provinceCode === item.provinceCode));
    assert.equal(item.wards.length, item.wardCount);
    for (const ward of item.wards) {
      assert.equal(ward.code.slice(0, 5), item.code);
      assert.ok(Number.isInteger(ward.number) && ward.number > 0);
    }
  }
});
