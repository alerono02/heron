import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Popover from "./ui/Popover";

const isPopover =
  typeof window !== "undefined" && window.location.search.includes("popover=1");
if (isPopover) {
  document.documentElement.classList.add("popover-mode");
  document.body.classList.add("popover-mode");
}
try {
  const scale = Number(localStorage.getItem("heron.fontScale"));
  if (Number.isFinite(scale) && scale > 0) {
    document.documentElement.style.setProperty("--font-scale", String(scale));
  }
} catch {
  /* localStorage может быть недоступен */
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isPopover ? <Popover /> : <App />}</React.StrictMode>,
);
