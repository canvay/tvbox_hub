/** 提交前只检查暂存文件：--fix 后由 lint-staged 自动重新暂存。 */
export default {
  // 与 pnpm check 一致：warning 也阻断提交；--no-warn-ignored 避免显式传入被 ignore 的文件时报错
  "*.{js,mjs,cjs,ts,tsx}": ["eslint --fix --max-warnings 0 --no-warn-ignored", "prettier --write"],
  "*.css": ["stylelint --fix", "prettier --write"],
  "*.{json,md,yml,yaml,html}": "prettier --write",
};
