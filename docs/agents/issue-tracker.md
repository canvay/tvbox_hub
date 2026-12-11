# Issue tracker：GitHub Issues

本仓库的 issues 以 GitHub Issues 为准：<https://github.com/canvay/tvbox_hub/issues>，用 `gh` CLI 读写。

v1 的票 01–26 已于 2026-12-11 迁入 GitHub（issue #1–#26），本地副本已删除；规格文档在 `docs/specs/v1.md`（票面里的「spec 故事 N」指向它）。

## 编号与状态

- 标题格式：`票 NN：标题`；NN 与本地票号一致（v1 的票 01–26 即 issue #1–#26）
- **open** = 待办；标签 `status:ready-for-agent` 表示可交给 agent 开工
- **closed / completed** = 已完成；**closed / not planned** = 搁置或不做（例如 v1 票 07）
- 标签 `spec:v1` 标记首版规格票；里程碑 `v1`
- 阻塞关系写在正文 `Blocked by: #N`；前置 issue 未关闭前不开工

## 常用操作

```bash
gh issue list --repo canvay/tvbox_hub --state open
gh issue view <N> --repo canvay/tvbox_hub --comments
gh issue create --repo canvay/tvbox_hub --title "票 NN：标题" --body-file <文件> \
  --label status:ready-for-agent
gh issue comment <N> --repo canvay/tvbox_hub --body "..."
gh issue close <N> --repo canvay/tvbox_hub --reason completed
gh issue edit <N> --repo canvay/tvbox_hub --add-label status:ready-for-agent
```

环境提示：`gh` 安装在 `C:\Program Files\GitHub CLI\`。若当前 Git Bash 的 PATH 还是安装前的旧值，用完整路径 `/c/Program\ Files/GitHub\ CLI/gh.exe`，或重启终端。

## 当 skill 要求「发布到 issue tracker」

用 `gh issue create` 新建 issue：正文写清背景（What to build）、验收清单、`Blocked by: #N`。票号以 GitHub 返回的 issue 号为准，不要自行编号。

## 当 skill 要求「获取相关 ticket」

用 `gh issue view <N> --comments` 读取正文与讨论历史。

## Wayfinding 操作

供 `/wayfinder` 使用。**map** 是一个 GitHub issue（标题 `[map] <effort>`，正文含 Notes / Decisions-so-far / Fog）；每张**子票**一个独立 issue。

- **子票**：正文写明问题；标签 `wayfinder:research` / `wayfinder:prototype` / `wayfinder:grilling` / `wayfinder:task` 记录类型；认领时加 `status:claimed` 标签并在评论里说明
- **阻塞**：正文 `Blocked by: #N`；所列 issue 全部关闭时该票解除阻塞
- **Frontier**：`gh issue list --state open` 后筛选出未加 `status:claimed` 标签、且 `Blocked by` 所列 issue 均已关闭的票；编号最小者优先
- **认领**：先加 `status:claimed` 标签，再开始工作
- **解决**：评论写下结论（Answer），关闭 issue，并把结论摘要（gist + issue 链接）追加到 map issue 的 Decisions-so-far
