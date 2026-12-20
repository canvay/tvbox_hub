# Triage 标签

工程 skill 用五个标准状态角色描述 issue 的分诊状态。本文件把这些角色映射到本仓库 issue tracker（GitHub Issues）实际使用的标签字符串。

| mattpocock/skills 中的角色 | 本仓库的标签      | 含义                        |
| -------------------------- | ----------------- | --------------------------- |
| `needs-triage`             | `needs-triage`    | 维护者需要评估该 issue      |
| `needs-info`               | `needs-info`      | 等待报告者补充信息          |
| `ready-for-agent`          | `ready-for-agent` | 规格完整，可交给 agent 开工 |
| `ready-for-human`          | `ready-for-human` | 需要人工实现                |
| `wontfix`                  | `wontfix`         | 不处理                      |

当 skill 提到某个角色时，使用本表中对应的标签字符串。

注：`triage` 还使用 `bug` / `enhancement` 两个类别角色，本仓库已有同名标签，无需映射。
