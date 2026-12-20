// @ts-check
import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

/** 生成产物、第三方静态资源与运行时数据不参与 lint。 */
const ignores = [
  "**/node_modules/**",
  "**/dist/**",
  "**/coverage/**",
  "**/storybook-static/**",
  "apps/admin/public/**",
  "apps/e2e/blob-report/**",
  "apps/e2e/playwright-report/**",
  "apps/e2e/test-results/**",
  "apps/server/drizzle/**",
  "apps/server/test/fixtures/**",
  "data/**",
];

export default tseslint.config(
  { ignores },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx}"],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // 管理端前端（React + 浏览器环境）
    files: ["apps/admin/src/**/*.{ts,tsx}", "apps/admin/.storybook/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // 只启用 React 官方两条核心规则；v7 新增的 Compiler 规则对本项目噪声过大
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    // 类型声明文件里用于模块扩充的泛型参数可以不被使用
    files: ["**/*.d.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    // E2E 用例里既有 Node 侧调用，也有 page.evaluate 内的浏览器全局
    files: ["apps/e2e/**/*.{ts,mjs}"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  // Prettier 管格式，放在最后关闭 ESLint 中冲突的格式类规则
  prettier,
);
