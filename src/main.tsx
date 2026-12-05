import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Popover from "./ui/Popover";

const isPopover =
  typeof window !== "undefined" && window.location.search.includes("popover=1");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isPopover ? <Popover /> : <App />}</React.StrictMode>,
);
