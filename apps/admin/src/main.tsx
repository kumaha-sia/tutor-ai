import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles.css";

const rootEl = document.getElementById("app");
if (!rootEl) throw new Error("Elemen #app tidak ditemukan di index.html");
createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
