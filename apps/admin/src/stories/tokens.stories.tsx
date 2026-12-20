import type { CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";

/**
 * 设计 token 可视化：数值全部从 theme.css 的 CSS 变量在运行时读取，
 * 不复制定义、不硬编码色值/间距/圆角。详见 docs/adr/0009 与 0010。
 */
const readVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const semanticColors = [
  "background",
  "card",
  "popover",
  "muted",
  "muted-foreground",
  "foreground",
  "subtle-foreground",
  "border",
  "border-strong",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
] as const;

const statusColors = [
  "ok",
  "ok-soft",
  "danger",
  "danger-soft",
  "warning",
  "warning-soft",
  "ring",
] as const;

const chartColors = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;

const sidebarColors = [
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
] as const;

function Swatch({ name }: { name: string }) {
  const cssName = `--${name}`;
  return (
    <div className="flex flex-col gap-1">
      <div
        className="h-12 w-full rounded-base border border-border"
        style={{ background: `var(${cssName})` } as CSSProperties}
      />
      <div className="text-xs font-medium">{name}</div>
      <div className="text-xs text-muted-foreground tabular-nums">{readVar(cssName)}</div>
    </div>
  );
}

function ColorGroup({ title, names }: { title: string; names: readonly string[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {names.map((name) => (
          <Swatch key={name} name={name} />
        ))}
      </div>
    </section>
  );
}

const meta = {
  title: "Design/Tokens",
  tags: ["autodocs"],
  render: () => (
    <div className="flex flex-col gap-10 text-foreground">
      <div>
        <h2 className="text-lg font-semibold">设计 token</h2>
        <p className="text-sm text-muted-foreground">
          数值取自 theme.css 的 CSS 变量（运行时读取），与主题定义始终一致。
        </p>
      </div>

      <ColorGroup title="语义色" names={semanticColors} />
      <ColorGroup title="状态色" names={statusColors} />
      <ColorGroup title="图表色" names={chartColors} />
      <ColorGroup title="侧栏色" names={sidebarColors} />

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">间距（--spacing = {readVar("--spacing")}）</h3>
        <div className="flex flex-col gap-2">
          {[1, 2, 4, 8].map((n) => (
            <div key={n} className="flex items-center gap-3">
              <span className="w-20 text-xs text-muted-foreground tabular-nums">{n} × 基准</span>
              <div
                className="h-4 rounded-base bg-primary"
                style={{ width: `calc(var(--spacing) * ${n})` }}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">圆角（--radius = {readVar("--radius")}）</h3>
        <div className="flex flex-wrap gap-4">
          {[
            { label: "rounded-base", value: "var(--radius)" },
            { label: "rounded-lg", value: "calc(var(--radius) * 2)" },
            { label: "rounded-full", value: "9999px" },
          ].map((item) => (
            <div key={item.label} className="flex flex-col items-center gap-1">
              <div
                className="h-16 w-24 border border-border bg-muted"
                style={{ borderRadius: item.value }}
              />
              <span className="text-xs text-muted-foreground">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">阴影（Tailwind 语义层级）</h3>
        <div className="flex flex-wrap gap-4">
          {["shadow-sm", "shadow-md", "shadow-lg"].map((cls) => (
            <div key={cls} className="flex flex-col items-center gap-1">
              <div className={`h-16 w-24 rounded-base bg-card ${cls}`} />
              <span className="text-xs text-muted-foreground">{cls}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">层级（z-index）</h3>
        <div className="flex flex-wrap gap-6 text-sm tabular-nums">
          {["--z-overlay", "--z-popover", "--z-toast"].map((name) => (
            <div key={name} className="flex flex-col">
              <span className="text-xs text-muted-foreground">{name}</span>
              <span className="font-medium">{readVar(name)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  ),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllTokens: Story = {};

/** 深色 token 基线：数值同样从 CSS 变量运行时读取。 */
export const AllTokensDark: Story = {
  parameters: { theme: "dark" },
};
