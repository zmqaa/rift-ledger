import { useLayoutEffect, useState } from "react";
import { PublicWorkbench } from "./features/player/PublicArchive";
import { OwnRecord } from "./features/player/OwnRecord";

type Theme = "light" | "dark";
const themeKey = "rift-ledger-theme";

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Storage can be disabled in the browser.
  }
  return "dark";
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      // The selected theme still applies to this session.
    }
  }, [theme]);

  const Workspace = import.meta.env.MODE === "public-web" ? PublicWorkbench : OwnRecord;
  return <div className="shell">
    <Workspace theme={theme} toggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} />
  </div>;
}
