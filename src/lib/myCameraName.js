import { useEffect, useState } from "react";
import { api } from "@/api/apiClient";
import { useLanguage } from "@/lib/LanguageContext";

// index.html reads the same key, so the chosen name shows before this loads.
const storageKey = "my-camera-name";

function savedName() {
  try { return localStorage.getItem(storageKey) || ""; } catch { return ""; }
}

/** The camera owner app's name: the administrator's choice, or the translated default. */
export function useMyCameraName() {
  const { t } = useLanguage();
  const [chosen, setChosen] = useState(savedName);
  const name = chosen || t("myCamera.title");

  useEffect(() => {
    api.myCameraApp.get().then(({ name: latest }) => {
      setChosen(latest);
      try { localStorage.setItem(storageKey, latest); } catch { /* Only the early display needs storage. */ }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    document.title = name;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", name);
  }, [name]);

  return name;
}
