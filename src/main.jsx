import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import RendererErrorBoundary from "./components/RendererErrorBoundary";
import { endApplicationSession } from "./services/applicationSession";
import "./index.css";

window.addEventListener("pagehide", endApplicationSession);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RendererErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </RendererErrorBoundary>
  </React.StrictMode>,
);
