import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { TuxCraftProvider } from "./store";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TuxCraftProvider>
      <App />
    </TuxCraftProvider>
  </React.StrictMode>,
);
