/**
 * 复制文本到剪贴板：优先 Clipboard API，缺失或被拒绝时降级 document.execCommand('copy')。
 * 返回是否复制成功，由调用方给出可见反馈；不向调用方抛出未捕获异常。
 */
export async function copyText(value: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // 安全上下文下也可能因权限或浏览器限制被拒绝，继续尝试降级
    }
  }
  return copyTextByExecCommand(value);
}

/** 非安全上下文与浏览器限制下的剪贴板降级写入 */
function copyTextByExecCommand(value: string): boolean {
  const previousActive = document.activeElement as HTMLElement | null;
  let textarea: HTMLTextAreaElement | null = null;
  try {
    if (typeof document.execCommand !== "function") return false;
    textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    // 弹窗内焦点被 FocusScope 锁定，临时节点需挂在弹窗内才能选中文本
    const container = previousActive?.closest<HTMLElement>('[role="dialog"]') ?? document.body;
    container.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea?.remove();
    previousActive?.focus?.();
  }
}
