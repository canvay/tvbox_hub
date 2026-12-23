# ADR-0012：共同组件采用挂靠式对齐而非替换实现

- 状态：Accepted
- 日期：2026-12-18
- 相关：`docs/specs/ui-components-shadcn-alignment.md`、ADR-0009、ADR-0010、ADR-0011
- 后续修订（ADR-0010）：下文「配色仍由『锌灰极简』基座决定」的表述已被取代——配色与背景令牌后由 ADR-0010 改为照搬 shadcn-admin 的 slate 系 OKLCH 精确色值；挂靠式对齐与保留本地 API / 语义变体的决策不变。

管理端 24 个与 `shadcn-admin` 同名的 UI 组件采用**挂靠式对齐**——保留本地 `forwardRef` API、自定义语义变体（button `link-danger`/`icon-sm`、badge 状态色、alert 状态变体、avatar `size`/`AvatarBadge`）、紧凑尺寸与 outline 焦点环，只把内部 class 与结构标记改成参照物的语义形式并挂靠既有 token 别名；配色仍由「锌灰极简」基座决定，`radix-ui` 统一包不变，调用方零改动。理由：token 基座是刻意保留自有色值的映射式对齐（ADR-0009），照搬参照物源码会推翻基座、删除大量在用的业务语义变体、把改动扩散到几十处页面与 story；而样式与交互层面完全可以在不换 API 的前提下贴近参照物。

## Considered Options

- **完全替换实现**：直接采用参照物组件源码（函数组件 + `data-slot` + 原生变体）。放弃——会丢失本地变体、改变尺寸与焦点体系、要求调用方同步改，且与已对齐的 token 基座冲突。
- **仅换 class、不动结构**：改动最小，但 `data-slot` 与状态标记仍与参照物不一致，对齐档位太低。选挂靠式：class、结构标记、状态样式一起对齐，API 与业务变体保留。
- **切回分散 `@radix-ui/react-*` 包**：与参照物依赖完全一致，但要动 lockfile 且零收益；保留统一包。

## Consequences

- 组件实现与参照物源码仍不完全相同，后续对照维护以「语义 class + 结构标记」为准，而非逐字 diff。
- 自定义变体继续存在，需持续在 smart-merge 时保留（ADR-0009 已有此约定）。
- 全局 base 与 token 基座不在本次范围，焦点环仍是 outline，与参照物的 ring 有差异——这是有意保留。
