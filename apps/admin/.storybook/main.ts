import { defineMain } from "@storybook/react-vite/node";

export default defineMain({
  stories: ["../src/stories/**/*.stories.@(ts|tsx)"],
  // Storybook 11 把 essentials（controls/actions/viewport/backgrounds 等）并入内核，
  // 这里只显式启用 docs；不启用 a11y/test（见 docs/specs/storybook-component-preview.md 决策 8）。
  addons: ["@storybook/addon-docs"],
  framework: "@storybook/react-vite",
  // 服务端 docgen 直接读取 `typescript` 包。admin 的 typescript 已是 7.1.2，原生 compiler API
  // 自动启用，无需也无法设置 docgenSpecifier: '@typescript/native'（该别名仅用于 typescript
  // 仍停留在 6 的 side-by-side 场景，本项目未安装该包，强设会导致 docgen 解析失败）。
});
