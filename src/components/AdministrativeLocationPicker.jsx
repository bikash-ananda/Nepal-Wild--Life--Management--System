import React, { useMemo } from "react";
import { useLanguage } from "@/lib/LanguageContext";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getDistricts, getLocalLevels, getProvinces, getWards, getLocationNames } from "@/lib/nepalLocations";

const UNSELECTED = "unselected";

export default function AdministrativeLocationPicker({ value = {}, onChange, className = "" }) {
  const { lang } = useLanguage();
  const provinces = getProvinces();
  const districts = useMemo(() => getDistricts(value.province_code), [value.province_code]);
  const localLevels = useMemo(() => getLocalLevels(value.district_code), [value.district_code]);
  const wards = useMemo(() => getWards(value.municipality_code), [value.municipality_code]);
  const labels = lang === "ne"
    ? { province: "प्रदेश", district: "जिल्ला", municipality: "पालिका", ward: "वडा" }
    : { province: "Province", district: "District", municipality: "Municipality / Rural Municipality", ward: "Ward" };
  const display = (item) => lang === "ne" ? item.nameNe : (item.nameEn || item.nameNe);
  const emit = (next) => onChange?.({ ...value, ...next });

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${className}`}>
      <div className="space-y-1.5">
        <Label>{labels.province}</Label>
        <Select value={value.province_code || UNSELECTED} onValueChange={(code) => {
          const province = provinces.find((item) => item.code === code);
          emit({ province_code: code, province: province?.nameEn || province?.nameNe || "", district_code: "", district: "", municipality_code: "", municipality: "", ward: "", ward_code: "" });
        }}>
          <SelectTrigger><SelectValue placeholder={lang === "ne" ? "प्रदेश छान्नुहोस्" : "Choose province"} /></SelectTrigger>
          <SelectContent>{provinces.map((item) => <SelectItem key={item.code} value={item.code}>{display(item)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>{labels.district}</Label>
        <Select value={value.district_code || UNSELECTED} disabled={!value.province_code} onValueChange={(code) => {
          const district = districts.find((item) => item.code === code);
          emit({ district_code: code, district: district?.nameEn || district?.nameNe || "", municipality_code: "", municipality: "", ward: "", ward_code: "" });
        }}>
          <SelectTrigger><SelectValue placeholder={lang === "ne" ? "जिल्ला छान्नुहोस्" : "Choose district"} /></SelectTrigger>
          <SelectContent>{districts.map((item) => <SelectItem key={item.code} value={item.code}>{display(item)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>{labels.municipality}</Label>
        <Select value={value.municipality_code || UNSELECTED} disabled={!value.district_code} onValueChange={(code) => {
          const municipality = localLevels.find((item) => item.code === code);
          const names = getLocationNames({ province_code: value.province_code, district_code: value.district_code, municipality_code: code });
          emit({ municipality_code: code, municipality: names.municipality || municipality?.nameNe || "", ward: "", ward_code: "" });
        }}>
          <SelectTrigger><SelectValue placeholder={lang === "ne" ? "पालिका छान्नुहोस्" : "Choose municipality"} /></SelectTrigger>
          <SelectContent>{localLevels.map((item) => <SelectItem key={item.code} value={item.code}>{display(item)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>{labels.ward}</Label>
        <Select value={value.ward ? String(value.ward) : UNSELECTED} disabled={!value.municipality_code} onValueChange={(number) => {
          const ward = wards.find((item) => String(item.number) === number);
          emit({ ward: number, ward_code: ward?.code || "" });
        }}>
          <SelectTrigger><SelectValue placeholder={lang === "ne" ? "वडा छान्नुहोस्" : "Choose ward"} /></SelectTrigger>
          <SelectContent>{wards.map((item) => <SelectItem key={item.code} value={String(item.number)}>{lang === "ne" ? `वडा ${item.number}` : `Ward ${item.number}`}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>
  );
}
