import JsonView, { type JsonViewProps } from "@uiw/react-json-view";
import { lightTheme } from "@uiw/react-json-view/light";
import { darkTheme } from "@uiw/react-json-view/dark";
import { useTheme } from "@/context/theme-provider";

/** JSON 预览：语法主题跟随当前 light/dark，背景透明由页面容器决定。 */
export function JsonViewThemed(props: JsonViewProps<object>) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? darkTheme : lightTheme;
  return (
    <JsonView
      {...props}
      style={{ ...theme, backgroundColor: "transparent", fontSize: 12, ...props.style }}
    />
  );
}
