import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// 开发模式下把 /api 代理到服务端，前端代码统一走同源相对路径。
// VITE_API_TARGET 供 E2E 测试注入测试端口，缺省为本地开发端口。
const apiTarget = process.env.VITE_API_TARGET ?? "http://localhost:3100";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  server: {
    // E2E 分片由 VITE_PORT 注入各自端口；日常开发保持 vite 默认 5173。
    port: Number(process.env.VITE_PORT ?? 5173),
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
      // 接口文档由服务端渲染（票 23）；/scalar 静态资源由 Vite publicDir 直接提供
      "/docs": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
