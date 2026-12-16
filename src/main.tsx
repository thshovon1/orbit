import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./native";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (window.orbitNative) {
  // Desktop app: native caption buttons sit over the top bar (see index.css .app-drag).
  document.documentElement.classList.add("desktop", `desktop-${window.orbitNative.platform}`);
} else if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener("load", () => void navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
