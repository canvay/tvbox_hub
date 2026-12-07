import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 开发模式下把 /api 代理到服务端，前端代码统一走同源相对路径
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:3100",
        changeOrigin: true,
      },
    },
  },
});
