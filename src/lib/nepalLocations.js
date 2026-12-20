import master from "@/data/nepalAdministrativeLocations.master.json";

export const nepalLocationMaster = master;

export function getProvinces() {
  return master.provinces;
}

export function getDistricts(provinceCode) {
  return master.districts.filter((item) => String(item.provinceCode) === String(provinceCode));
}

export function getLocalLevels(districtCode) {
  return master.localLevels.filter((item) => String(item.districtCode) === String(districtCode));
}

export function getWards(localLevelCode) {
  return master.localLevels.find((item) => String(item.code) === String(localLevelCode))?.wards || [];
}

export function getLocationNames(selection = {}) {
  const province = master.provinces.find((item) => String(item.code) === String(selection.province_code));
  const district = master.districts.find((item) => String(item.code) === String(selection.district_code));
  const localLevel = master.localLevels.find((item) => String(item.code) === String(selection.municipality_code));
  const ward = localLevel?.wards.find((item) => String(item.number) === String(selection.ward));
  return {
    province: province?.nameEn || province?.nameNe || "",
    district: district?.nameEn || district?.nameNe || "",
    municipality: localLevel?.nameEn || localLevel?.nameNe || "",
    ward: ward ? String(ward.number) : "",
    province_code: province?.code || "",
    district_code: district?.code || "",
    municipality_code: localLevel?.code || "",
    ward_code: ward?.code || "",
  };
}

function normalizeName(value) {
  return String(value || "")
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/\b(sub-metropolitan city|metropolitan city|rural municipality|municipality|province|pradesh|district)\b/g, "")
    .replace(/(उपमहानगरपालिका|महानगरपालिका|नगरपालिका|गाउँपालिका|प्रदेश|जिल्ला)$/g, "")
    .replace(/[\s\-_.(),]/g, "");
}

function matchByName(items, value, fields) {
  const target = normalizeName(value);
  if (!target) return null;
  return items.find((item) => fields.some((field) => normalizeName(item[field]) === target)) || null;
}

// Reverse-geocoder values are suggestions only. The caller must let the user confirm them.
export function matchAdministrativeLocation(suggestion = {}) {
  const province = matchByName(master.provinces, suggestion.province, ["nameEn", "nameNe"]);
  const districtCandidates = province
    ? getDistricts(province.code)
    : master.districts;
  const district = matchByName(districtCandidates, suggestion.district, ["nameEn", "nameNe"]);
  const localCandidates = district
    ? getLocalLevels(district.code)
    : [];
  const municipality = matchByName(localCandidates, suggestion.municipality, ["nameEn", "nameNe"]);
  const wardDigits = String(suggestion.ward || "").match(/\d+/)?.[0] || "";
  const ward = municipality
    ? getWards(municipality.code).find((item) => String(item.number) === wardDigits)
    : null;

  return {
    province_code: province?.code || "",
    district_code: district?.code || "",
    municipality_code: municipality?.code || "",
    ward: ward?.number ? String(ward.number) : "",
    ward_code: ward?.code || "",
    ...getLocationNames({
      province_code: province?.code,
      district_code: district?.code,
      municipality_code: municipality?.code,
      ward: ward?.number,
    }),
    needs_confirmation: true,
  };
}
