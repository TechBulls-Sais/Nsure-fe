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
import { I18nProvider } from "./i18n";

applyTheme();

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <I18nProvider>
      <MotionProvider>
        <ToastProvider>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </ToastProvider>
      </MotionProvider>
    </I18nProvider>
  </React.StrictMode>,
);
