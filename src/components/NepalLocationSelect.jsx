import React, { useMemo } from "react";
import { getDistricts, getLocalLevels, getProvinces, getWards, getLocationNames, matchAdministrativeLocation } from "@/lib/nepalLocations";

const fieldClass = "min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-normal focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400";

export default function NepalLocationSelect({ value = {}, onChange, lang = "np", prefix = "location" }) {
  const provinces = getProvinces();
  const legacyMatch = matchAdministrativeLocation(value);
  const selectedProvince = provinces.find((item) => String(item.code) === String(value.province_code || legacyMatch.province_code))
    || provinces.find((item) => [item.nameEn, item.nameNe].some((name) => name && name === value.province));
  const provinceCode = selectedProvince?.code || "";
  const districts = useMemo(() => getDistricts(provinceCode), [provinceCode]);
  const selectedDistrict = districts.find((item) => String(item.code) === String(value.district_code || legacyMatch.district_code))
    || districts.find((item) => [item.nameEn, item.nameNe].some((name) => name && name === value.district));
  const localLevels = useMemo(() => getLocalLevels(selectedDistrict?.code), [selectedDistrict?.code]);
  const selectedMunicipality = localLevels.find((item) => String(item.code) === String(value.municipality_code || legacyMatch.municipality_code))
    || localLevels.find((item) => [item.nameEn, item.nameNe].some((name) => name && name === value.municipality));
  const wards = useMemo(() => getWards(selectedMunicipality?.code), [selectedMunicipality?.code]);
  const selectedWard = wards.find((item) => String(item.number) === String(value.ward || legacyMatch.ward));
  const label = (np, en) => lang === "np" ? np : en;
  const display = (item) => lang === "np" ? item.nameNe : (item.nameEn || item.nameNe);
  const fieldName = (name) => prefix === "report" ? name : `${prefix}_${name}`;
  const update = (patch) => onChange?.({ ...value, ...patch, needs_confirmation: false });
  const names = getLocationNames({ province_code: selectedProvince?.code, district_code: selectedDistrict?.code, municipality_code: selectedMunicipality?.code, ward: selectedWard?.number });

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("प्रदेश", "Province")}
        <select className={fieldClass} value={selectedProvince?.code || ""}
          onChange={(event) => {
            const code = event.target.value;
            update({ ...getLocationNames({ province_code: code }), district_code: "", district: "", municipality_code: "", municipality: "", ward: "", ward_code: "" });
          }}>
          <option value="">{label("प्रदेश छान्नुहोस्", "Choose province")}</option>
          {provinces.map((item) => <option key={item.code} value={item.code}>{display(item)}</option>)}
        </select>
        <input type="hidden" name={fieldName("province")} value={names.province} />
        <input type="hidden" name={fieldName("province_code")} value={selectedProvince?.code || ""} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("जिल्ला", "District")}
        <select className={fieldClass} value={selectedDistrict?.code || ""} disabled={!provinceCode}
          onChange={(event) => {
            const code = event.target.value;
            update({ ...getLocationNames({ province_code: provinceCode, district_code: code }), municipality_code: "", municipality: "", ward: "", ward_code: "" });
          }}>
          <option value="">{label("जिल्ला छान्नुहोस्", "Choose district")}</option>
          {districts.map((item) => <option key={item.code} value={item.code}>{display(item)}</option>)}
        </select>
        <input type="hidden" name={fieldName("district")} value={names.district} />
        <input type="hidden" name={fieldName("district_code")} value={selectedDistrict?.code || ""} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("पालिका / गाउँपालिका", "Municipality / Rural municipality")}
        <select className={fieldClass} value={selectedMunicipality?.code || ""} disabled={!selectedDistrict}
          onChange={(event) => {
            const code = event.target.value;
            update({ ...getLocationNames({ province_code: provinceCode, district_code: selectedDistrict?.code, municipality_code: code }), ward: "", ward_code: "" });
          }}>
          <option value="">{label("पालिका छान्नुहोस्", "Choose local level")}</option>
          {localLevels.map((item) => <option key={item.code} value={item.code}>{display(item)}</option>)}
        </select>
        <input type="hidden" name={fieldName("municipality")} value={names.municipality} />
        <input type="hidden" name={fieldName("municipality_code")} value={selectedMunicipality?.code || ""} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("वडा नं.", "Ward number")}
        <select className={fieldClass} value={selectedWard ? String(selectedWard.number) : ""} disabled={!selectedMunicipality}
          onChange={(event) => {
            const ward = wards.find((item) => String(item.number) === event.target.value);
            update({ ward: ward ? String(ward.number) : "", ward_code: ward?.code || "" });
          }}>
          <option value="">{label("वडा छान्नुहोस्", "Choose ward")}</option>
          {wards.map((ward) => <option key={ward.code} value={String(ward.number)}>{lang === "np" ? ward.number.toLocaleString("ne-NP") : ward.number}</option>)}
        </select>
        <input type="hidden" name={fieldName("ward")} value={selectedWard ? String(selectedWard.number) : ""} />
        <input type="hidden" name={fieldName("ward_code")} value={selectedWard?.code || ""} />
      </label>
      {value.needs_confirmation && (
        <p className="sm:col-span-2 text-xs text-amber-700" role="status">
          {label("GPS बाट अनुमान गरिएको स्थान हो। सुरक्षित गर्नुअघि प्रदेश, जिल्ला, पालिका र वडा जाँच गर्नुहोस्।", "GPS suggested this area. Verify the province, district, municipality and ward before saving.")}
        </p>
      )}
    </div>
  );
}
