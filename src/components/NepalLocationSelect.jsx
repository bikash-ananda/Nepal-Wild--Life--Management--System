import React, { useMemo } from "react";
import locationData from "@/data/nepalAdministrativeLocations.json";

const fieldClass = "min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-normal focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400";

export default function NepalLocationSelect({ value = {}, onChange, lang = "np", prefix = "location" }) {
  const provinces = locationData.provinces;
  const selectedProvince = provinces.find((item) =>
    item.name === value.province || item.nameNe === value.province
  );
  const provinceCode = selectedProvince?.code ?? "";
  const districts = useMemo(() => [...new Set(
    locationData.localLevels.filter((item) => item.provinceCode === provinceCode).map((item) => item.district)
  )].sort((a, b) => a.localeCompare(b)), [provinceCode]);
  const selectedDistrict = districts.find((item) => item === value.district) || "";
  const municipalities = useMemo(() => locationData.localLevels
    .filter((item) => item.provinceCode === provinceCode && item.district === selectedDistrict)
    .sort((a, b) => (lang === "np" ? a.nameNe : a.name).localeCompare(lang === "np" ? b.nameNe : b.name, lang === "np" ? "ne" : "en")),
  [provinceCode, selectedDistrict, lang]);
  const selectedMunicipality = municipalities.find((item) =>
    item.name === value.municipality || item.nameNe === value.municipality
  );
  const wardCount = selectedMunicipality?.wards;
  const wardOptions = Array.from({ length: wardCount || 33 }, (_, index) => index + 1);
  const label = (np, en) => lang === "np" ? np : en;
  const update = (patch) => onChange?.({ ...value, ...patch });

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("प्रदेश", "Province")}
        <select name={`${prefix}_province`} className={fieldClass} value={selectedProvince?.code || ""}
          onChange={(event) => {
            const province = provinces.find((item) => String(item.code) === event.target.value);
            update({ province: province ? (lang === "np" ? province.nameNe : province.name) : "", district: "", municipality: "", ward: "" });
          }}>
          <option value="">{label("प्रदेश छान्नुहोस्", "Choose province")}</option>
          {provinces.map((item) => <option key={item.code} value={item.code}>{lang === "np" ? item.nameNe : item.name}</option>)}
        </select>
        <input type="hidden" name={`${prefix}_province`} value={selectedProvince ? (lang === "np" ? selectedProvince.nameNe : selectedProvince.name) : ""} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("जिल्ला", "District")}
        <select name={`${prefix}_district`} className={fieldClass} value={selectedDistrict} disabled={!provinceCode}
          onChange={(event) => update({ district: event.target.value, municipality: "", ward: "" })}>
          <option value="">{label("जिल्ला छान्नुहोस्", "Choose district")}</option>
          {districts.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <input type="hidden" name={`${prefix}_district`} value={selectedDistrict} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("पालिका / गाउँपालिका", "Municipality / Rural municipality")}
        <select name={`${prefix}_municipality`} className={fieldClass} value={selectedMunicipality?.code || ""} disabled={!selectedDistrict}
          onChange={(event) => {
            const municipality = municipalities.find((item) => item.code === event.target.value);
            update({ municipality: municipality ? (lang === "np" ? municipality.nameNe : municipality.name) : "", ward: "" });
          }}>
          <option value="">{label("पालिका छान्नुहोस्", "Choose local level")}</option>
          {municipalities.map((item) => <option key={item.code} value={item.code}>{lang === "np" ? item.nameNe : item.name}</option>)}
        </select>
        <input type="hidden" name={`${prefix}_municipality`} value={selectedMunicipality ? (lang === "np" ? selectedMunicipality.nameNe : selectedMunicipality.name) : ""} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        {label("वडा नं.", "Ward number")}
        <select name={`${prefix}_ward`} className={fieldClass} value={value.ward || ""} disabled={!selectedMunicipality}
          onChange={(event) => update({ ward: event.target.value })}>
          <option value="">{label("वडा छान्नुहोस्", "Choose ward")}</option>
          {wardOptions.map((ward) => <option key={ward} value={String(ward)}>{lang === "np" ? ward.toLocaleString("ne-NP") : ward}</option>)}
        </select>
      </label>
    </div>
  );
}
