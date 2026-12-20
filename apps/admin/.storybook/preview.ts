import { createElement } from "react";
import type { Preview, Decorator } from "@storybook/react-vite";
import { ThemeProvider } from "../src/context/theme-provider";
import "../src/styles/index.css";

/** story 可通过 parameters.theme = 'dark' 切到深色；默认浅色。 */
const withTheme: Decorator = (Story, context) => {
  const theme: "light" | "dark" = context.parameters.theme === "dark" ? "dark" : "light";
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }
  return createElement(ThemeProvider, { defaultTheme: theme }, createElement(Story));
};

const preview: Preview = {
  decorators: [withTheme],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
