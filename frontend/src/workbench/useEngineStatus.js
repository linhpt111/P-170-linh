import { useEffect, useState } from "react";
import { engineStatus, onEngineStatus } from "../services/dataApi.js";
import { t } from "../i18n/index.js";

/* The browser database's state: starting (with download progress), ready or failed. */
export function useEngineStatus() {
  const [status, setStatus] = useState(engineStatus);
  useEffect(() => {
    setStatus(engineStatus());
    return onEngineStatus(setStatus);
  }, []);
  return status;
}

/* "Starting the data engine 40%", for the spinners that wait on it. */
export function engineLabel(status) {
  const share = status.progress != null && status.progress < 1 ? ` ${Math.round(status.progress * 100)}%` : "";
  return `${t("Starting the data engine")}${share}`;
}
