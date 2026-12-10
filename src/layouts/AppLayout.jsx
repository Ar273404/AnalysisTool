import { useEffect, useState } from "react";
import AppHeader from "../components/AppHeader";
import StatusBar from "../components/StatusBar";

function getSavedTheme() {
  try {
    return window.localStorage.getItem("engineering-theme") === "dark";
  } catch (error) {
    console.warn("Could not read the saved theme preference.", error);
    return false;
  }
}

function AppLayout({ children }) {
  const [darkTheme, setDarkTheme] = useState(getSavedTheme);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-dark", darkTheme);
    try {
      window.localStorage.setItem(
        "engineering-theme",
        darkTheme ? "dark" : "light",
      );
    } catch (error) {
      console.warn("Could not save the theme preference.", error);
    }
  }, [darkTheme]);

  return (
    <div className="app-shell flex h-screen flex-col bg-slate-100 text-slate-900">
      <AppHeader
        darkTheme={darkTheme}
        onToggleTheme={() => setDarkTheme((current) => !current)}
      />
      <main className="app-main flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-[1600px]">{children}</div>
      </main>
      <StatusBar />
    </div>
  );
}

export default AppLayout;
