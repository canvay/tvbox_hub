import type { Meta, StoryObj } from "@storybook/react-vite";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";

const meta = {
  title: "UI/Toaster",
  component: Toaster,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  render: () => (
    <>
      <Toaster />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => toast("默认通知")}>
          默认
        </Button>
        <Button variant="secondary" onClick={() => toast.success("保存成功")}>
          成功
        </Button>
        <Button variant="secondary" onClick={() => toast.error("保存失败")}>
          失败
        </Button>
        <Button variant="secondary" onClick={() => toast.warning("请注意")}>
          警告
        </Button>
        <Button variant="secondary" onClick={() => toast.info("提示信息")}>
          信息
        </Button>
        <Button variant="secondary" onClick={() => toast.loading("加载中…")}>
          加载
        </Button>
      </div>
    </>
  ),
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
