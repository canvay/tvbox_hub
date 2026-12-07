# 领域文档

工程类 skill 在探索本代码库时，应按以下规则消费本仓库的领域文档。

## 探索前先读这些

- 仓库根目录的 **`GLOSSARY.md`**
- 若根目录存在 **`GLOSSARY-MAP.md`**：它指向每个 context 一份的 `GLOSSARY.md`，读取与主题相关的那些
- **`docs/adr/`**：阅读与你即将改动的区域相关的 ADR

如果这些文件不存在，**静默继续**。不要提示它们缺失，也不要建议提前创建。`/domain-modeling` skill 会在术语或决策真正被敲定时惰性创建它们。

## 文件结构

Single-context 仓库（绝大多数仓库）：

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

Multi-context 仓库（以根目录存在 `GLOSSARY-MAP.md` 为标志）：

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← 全系统决策
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← context 级决策
    └── billing/
```

## 使用 glossary 的词汇

当你的产出需要命名某个领域概念（issue 标题、重构提案、假设、测试名）时，使用 `GLOSSARY.md` 中定义的术语。不要漂移到 glossary 明确避免使用的同义词。

如果你需要的概念还不在 glossary 里，这是一个信号：要么你在发明项目并不使用的语言（应当重新考虑），要么存在真实的概念缺口（记录下来交给 `/domain-modeling`）。

## 标记 ADR 冲突

如果你的产出与现有 ADR 矛盾，显式指出而不是静默覆盖：

> _与 ADR-0007（event-sourced orders）矛盾，但值得重新讨论，因为……_
