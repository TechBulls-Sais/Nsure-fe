import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./ui/kit.css";
import "./ui/navigation.css";
import "./ui/refinement.css";
import "./ui/workflow-refinement.css";
import { MotionProvider } from "./ui/animated";
import { ConfirmProvider } from "./ui/overlay";
import { applyTheme } from "./ui/theme";
import { ToastProvider } from "./ui/toast";

applyTheme();

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <MotionProvider>
      <ToastProvider>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </MotionProvider>
  </React.StrictMode>,
);

// Installable mobile app: register the service worker in production builds only (dev uses Vite's own server).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
