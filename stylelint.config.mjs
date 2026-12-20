/** @type {import("stylelint").Config} */
export default {
  extends: ["stylelint-config-standard"],
  ignoreFiles: [
    "**/node_modules/**",
    "**/dist/**",
    "**/storybook-static/**",
    "apps/admin/public/**",
    "apps/e2e/playwright-report/**",
    "apps/e2e/blob-report/**",
    "apps/e2e/test-results/**",
  ],
  rules: {
    // Tailwind v4 指令（@theme/@utility/@custom-variant 等）与 @apply 参数不是标准 CSS 语法，放行
    "at-rule-no-unknown": [
      true,
      {
        ignoreAtRules: [
          "apply",
          "custom-variant",
          "reference",
          "source",
          "theme",
          "utility",
          "variant",
        ],
      },
    ],
    "at-rule-prelude-no-invalid": [true, { ignoreAtRules: ["apply"] }],
    "nesting-selector-no-missing-scoping-root": [true, { ignoreAtRules: ["utility"] }],
    // Tailwind v4 使用字符串形式的 @import
    "import-notation": "string",
    // 沿用 max-width 前缀写法，不强制媒体查询范围语法
    "media-feature-range-notation": "prefix",
    // 主题 token 沿用 shadcn 的 OKLCH 数值写法（0–1 亮度、无单位色相），不改写记法
    "lightness-notation": null,
    "hue-degree-notation": null,
    // 空行/换行等格式类规则交给 Prettier，避免两个工具互相冲突
    "at-rule-empty-line-before": null,
    "comment-empty-line-before": null,
    "custom-property-empty-line-before": null,
    "declaration-empty-line-before": null,
    "rule-empty-line-before": null,
    // Tailwind/shadcn 约定（如 CollapsibleContent、slideDown）不强制 kebab-case
    "selector-class-pattern": null,
    "keyframes-name-pattern": null,
  },
};
