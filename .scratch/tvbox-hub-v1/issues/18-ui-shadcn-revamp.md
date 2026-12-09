# 18: UI 改版（shadcn/ui 全量替换 AntD）

**What to build:** 管理后台（apps/admin）从 Ant Design 5 一次性全量迁移到 shadcn/ui（Tailwind v4 + Radix 源码组件 + lucide-react 图标）。严格换皮不动脑：信息架构、页面划分、交互流程、服务端接口全部保持现状。动机为审美升级（用户确认），非功能问题。视觉基调经静态原型由用户选定（候选：锌灰极简/暖石纸质/冷板岩，见 .scratch 原型）。改版完成后 E2E 全量更新选择器并全绿才算验收。

**Blocked by:** 14

**Status:** ready-for-agent

- [x] 原型基调选定并落成 shadcn 主题（Tailwind v4 CSS 变量，浅色，结构预留深色扩展）
- [x] Tailwind v4 + @tailwindcss/vite 接入；shadcn init + CLI 拉取所需组件源码进 src/components/ui/
- [x] 六页全量重写（登录/概览/站点管理/配置预览/直播源/解析器/配置版本），移除 antd 依赖
- [x] 固定窄侧栏导航（shadcn Sidebar），六菜单项不变；桌面优先（≥1024px），表格区窄屏横向滚动，登录页与导航窄屏不破
- [x] 组件替代：受控表单+手写校验（必填/URL 格式）、shadcn Table、AlertDialog 删除确认、sonner toast
- [x] E2E 全量更新选择器（AntD 绑定全部失效），14 用例同票全绿
- [x] 服务端（含公开输出端点）零改动

## Comments

- 2026-12-09 完成。用户选定候选 A「锌灰极简」。主题变量在 src/index.css（:root 定义 + @theme inline 映射进 Tailwind 色板）；只做浅色，将来加深色只需在 dark 块重定义变量。
- 组件落地方式与票面微调：CLI 在本环境无法非交互运行（Ark 接入 + Windows），改为按 shadcn 官方源手工落地 12 个组件进 src/components/ui/（button/input/textarea/label/badge/card/table/alert/dialog/alert-dialog/select/checkbox + toaster/spinner 封装），效果与 CLI 拉取一致，源码归仓库所有。依赖：tailwindcss 4.3.5 + @tailwindcss/vite、radix primitives、lucide-react、sonner、cva、tailwind-merge。
- 页面重写要点：① 登录错误内联显示（sonner toast 瞬时消失，E2E 需要稳定断言）；② 导航从 Menu 换成链接列表，E2E menuitem→link；③ 直播列表 li 替代 .ant-list-item；④ 删除确认 Popconfirm→AlertDialog（动作按钮文案保持「确定」）；⑤ antd message→sonner toast（已回滚/导入完成等文案不变）；⑥ Form/useForm→受控表单+手写校验，校验文案与原来逐字一致（"必须是 http(s):// 开头的 URL"）；⑦ 筛选 Select 用 "全部类型/全部健康" 项替代 antd allowClear；⑧ 两字按钮不再自动插空格，E2E 的 /两字/ 正则天然兼容。
- 服务端零改动（git diff 只含 apps/admin 与 apps/e2e）；seam 91/91、E2E 14/14 一次全绿；构建 370KB JS（gzip 117KB）。
- AntD 已从 package.json 移除（antd、@ant-design/icons）。

## Comments

- 2026-12-09 经 grilling 确认：动机纯审美（严格换皮）；一次性全量替换不留共存期；插入 15 之前（15/16 用新栈写，避免写完 AntD 版再重写）；浅色 only（CSS 变量结构留深色扩展）；轻量自建不引 react-hook-form/zod（表单小、校验简单）；E2E 同票全绿；字体系统栈（不引中文 webfont）。
- 原型：静态 HTML 三候选（站点管理页真实内容渲染），存于会话临时目录（chat-scratch/ui-theme-candidates.html），不经仓库流转；用户选定候选编号后删除。
