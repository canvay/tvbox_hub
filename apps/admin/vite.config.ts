import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 开发模式下把 /api 代理到服务端，前端代码统一走同源相对路径。
// VITE_API_TARGET 供 E2E 测试注入测试端口，缺省为本地开发端口。
const apiTarget = process.env.VITE_API_TARGET ?? "http://localhost:3100";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
