/** 提交前只检查暂存文件：--fix 后由 lint-staged 自动重新暂存。 */
export default {
  "*.{js,mjs,cjs,ts,tsx}": ["eslint --fix", "prettier --write"],
  "*.css": ["stylelint --fix", "prettier --write"],
  "*.{json,md,yml,yaml,html}": "prettier --write",
};
