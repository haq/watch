import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const elem = document.getElementById("root")!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

type HotData = { root?: Root };

if (import.meta.hot) {
  ((import.meta.hot.data as HotData).root ??= createRoot(elem)).render(app);
} else {
  createRoot(elem).render(app);
}
