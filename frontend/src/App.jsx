import { useState } from "react";
import LotteryChecker from "./components/LotteryChecker";
import AnalyticsLab from "./components/AnalyticsLab";

function App() {
  const [mode, setMode] = useState("checker");

  if (mode === "analytics") {
    return <AnalyticsLab onBackToChecker={() => setMode("checker")} />;
  }

  return <LotteryChecker onOpenAnalytics={() => setMode("analytics")} />;
}

export default App;
