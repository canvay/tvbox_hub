# Issue tracker：本地 Markdown

本仓库的 issues 与 spec 以 Markdown 文件形式存放在 `.scratch/` 目录。

## 约定

- 每个 feature 一个目录：`.scratch/<feature-slug>/`
- spec 位于 `.scratch/<feature-slug>/spec.md`
- 实现 issue 一票一文件：`.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 开始编号；不要把所有票合并在一个文件里
- triage 状态记录在每个 issue 文件顶部的 `Status:` 行
- 评论与讨论历史追加到文件底部的 `## Comments` 标题下

## 当 skill 要求「发布到 issue tracker」

在 `.scratch/<feature-slug>/` 下新建文件（目录不存在则创建）。

## 当 skill 要求「获取相关 ticket」

读取指定路径的文件。用户通常会直接给出路径或 issue 编号。

## Wayfinding 操作

供 `/wayfinder` 使用。**map** 是一个索引文件，每张**子票**一个文件。

- **Map**：`.scratch/<effort>/map.md`（正文包含 Notes / Decisions-so-far / Fog）
- **子票**：`.scratch/<effort>/issues/NN-<slug>.md`，从 `01` 开始编号，正文写明问题。`Type:` 行记录票类型（`research`/`prototype`/`grilling`/`task`）；`Status:` 行记录 `claimed`/`resolved`
- **阻塞**：文件顶部 `Blocked by: NN, NN` 行。所列文件全部 `resolved` 时该票解除阻塞
- **Frontier**：扫描 `.scratch/<effort>/issues/` 中处于打开、未阻塞、未被认领状态的票；编号最小者优先
- **认领**：先写入 `Status: claimed` 并保存，再开始工作
- **解决**：在 `## Answer` 标题下追加答案，写入 `Status: resolved`，并把结论摘要（gist + 链接）追加到 `map.md` 的 Decisions-so-far
