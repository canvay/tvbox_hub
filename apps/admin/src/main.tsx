import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Toaster } from "@/components/ui/sonner";
import { NavigationProgress } from "@/components/navigation-progress";
import { ThemeProvider } from "@/context/theme-provider";
import "@/styles/index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <NavigationProgress>
        <App />
        {/* 全局操作反馈 toast（替代原 antd message） */}
        <Toaster />
      </NavigationProgress>
    </ThemeProvider>
  </React.StrictMode>,
);
