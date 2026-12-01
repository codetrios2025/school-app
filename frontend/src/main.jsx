import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { store } from "./app/store";
import AppToaster from "./components/ui/AppToaster.jsx";
import "primereact/resources/primereact.min.css";
import "primeicons/primeicons.css";
import "./index.css";

const savedTheme = localStorage.getItem("school-app-theme");
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.classList.toggle(
  "dark",
  savedTheme ? savedTheme === "dark" : prefersDark,
);

ReactDOM.createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <BrowserRouter>
      <App />
      <AppToaster />
    </BrowserRouter>
  </Provider>
);