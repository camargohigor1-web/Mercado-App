// src/main.tsx
import React from "react";
import ReactDOM from "react-dom/client";
import AppWithAuth from "./AppWithAuth";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppWithAuth />
  </React.StrictMode>,
);

// Offline: registra o service worker (só em produção).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { /* offline é bônus, não quebra o app */ });
  });
}
