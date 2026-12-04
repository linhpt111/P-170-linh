/* The welcome tour: five short pages shown on the first visit, and again from
 * "Take a tour". Each page is one idea with a screenshot of the app. */

import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { t } from "../i18n/index.js";

const TOUR_KEY = "vdagent.tour.seen";
const BASE = `${import.meta.env.BASE_URL || "/"}tour/`;

const PAGES = [
  { image: "preview", title: "Welcome to VDAgent", text: "Your data stays on this computer: the database runs inside your browser, and nothing is uploaded." },
  { image: "empty", title: "Bring in any table", text: "Files and whole folders, web addresses, S3, Google Cloud, HuggingFace, Google Sheets, MotherDuck, PostgreSQL, MySQL and MariaDB." },
  { image: "sql-chart", title: "Ask with SQL", text: "Query every table at once, chart the result, and keep it as a new table. Tips point out slow queries." },
  { image: "notebook", title: "Go further in Python", text: "Notebooks run pandas, numpy and matplotlib in the browser, on the same tables." },
  { image: "assistant", title: "Or just ask", text: "The assistant writes the SQL and runs it here. Open models work right in the browser, no key needed." },
];

export function hasSeenTour() {
  try {
    return window.localStorage.getItem(TOUR_KEY) === "1";
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(TOUR_KEY, "1");
  } catch {
    // Without storage the tour simply shows again next time.
  }
}

export function WelcomeTour({ onClose }) {
  const [index, setIndex] = useState(0);
  const page = PAGES[index];
  const last = index === PAGES.length - 1;

  function close() {
    markSeen();
    onClose();
  }

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") setIndex((value) => Math.min(PAGES.length - 1, value + 1));
      if (event.key === "ArrowLeft") setIndex((value) => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="ui-modal-backdrop wb-tour-backdrop" role="dialog" aria-modal="true" aria-label={t("Welcome tour")}>
      <div className="wb-tour">
        <button type="button" className="wb-tour-close" onClick={close} aria-label={t("Close the tour")}><X size={18} /></button>
        <div className="wb-tour-shot">
          <img src={`${BASE}${page.image}.webp`} alt="" />
        </div>
        <div className="wb-tour-text">
          <h2>{t(page.title)}</h2>
          <p>{t(page.text)}</p>
        </div>
        <footer className="wb-tour-foot">
          <div className="wb-tour-dots" role="tablist" aria-label={t("Tour pages")}>
            {PAGES.map((item, position) => (
              <button
                key={t(item.title)}
                type="button"
                role="tab"
                aria-selected={position === index}
                aria-label={`Page ${position + 1}`}
                className={position === index ? "active" : ""}
                onClick={() => setIndex(position)}
              />
            ))}
          </div>
          <div className="wb-tour-actions">
            {index ? (
              <button type="button" className="secondary-button" onClick={() => setIndex(index - 1)}><ChevronLeft size={15} />{" "}{t("Back")}</button>
            ) : (
              <button type="button" className="secondary-button" onClick={close}>{t("Skip")}</button>
            )}
            <button type="button" className="primary-button" onClick={() => (last ? close() : setIndex(index + 1))}>
              {last ? t("Get started") : <>{t("Next")}{" "}<ChevronRight size={15} /></>}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
