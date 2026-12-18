import { createContext, useContext, useState, type ReactNode } from "react";
import { getCookie, setCookie } from "@/lib/cookies";

/** 侧栏外观：固定默认值，不做切换 UI（见 ADR-0011）。 */
export type Collapsible = "offcanvas" | "icon" | "none";
type Variant = "inset" | "sidebar" | "floating";

const COLLAPSIBLE_COOKIE = "layout_collapsible";
const VARIANT_COOKIE = "layout_variant";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

const DEFAULT_VARIANT: Variant = "inset";
const DEFAULT_COLLAPSIBLE: Collapsible = "icon";

type LayoutContextValue = {
  collapsible: Collapsible;
  variant: Variant;
  defaultCollapsible: Collapsible;
  defaultVariant: Variant;
  setCollapsible: (value: Collapsible) => void;
  setVariant: (value: Variant) => void;
  resetLayout: () => void;
};

const LayoutContext = createContext<LayoutContextValue | null>(null);

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [collapsible, setCollapsibleState] = useState<Collapsible>(
    () => (getCookie(COLLAPSIBLE_COOKIE) as Collapsible) || DEFAULT_COLLAPSIBLE,
  );
  const [variant, setVariantState] = useState<Variant>(
    () => (getCookie(VARIANT_COOKIE) as Variant) || DEFAULT_VARIANT,
  );

  function setCollapsible(value: Collapsible) {
    setCollapsibleState(value);
    setCookie(COLLAPSIBLE_COOKIE, value, COOKIE_MAX_AGE);
  }

  function setVariant(value: Variant) {
    setVariantState(value);
    setCookie(VARIANT_COOKIE, value, COOKIE_MAX_AGE);
  }

  function resetLayout() {
    setCollapsible(DEFAULT_COLLAPSIBLE);
    setVariant(DEFAULT_VARIANT);
  }

  return (
    <LayoutContext
      value={{
        collapsible,
        variant,
        defaultCollapsible: DEFAULT_COLLAPSIBLE,
        defaultVariant: DEFAULT_VARIANT,
        setCollapsible,
        setVariant,
        resetLayout,
      }}
    >
      {children}
    </LayoutContext>
  );
}

export function useLayout() {
  const context = useContext(LayoutContext);
  if (!context) throw new Error("useLayout 必须在 LayoutProvider 内使用");
  return context;
}
