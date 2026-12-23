/**
 * @module components/theme-toggle
 *
 * Header button that switches the shell between the light and dark
 * appearance. The icon shows where the click leads (moon while light, sun
 * while dark), and the accessible name says the same in words.
 */
import { Moon, Sun } from "lucide-react";
import { IconButton } from "@skillum/ui-kit";
import { useTheme } from "./theme-provider";

/** Props of {@link ThemeToggle}. */
export interface ThemeToggleProps {
  /**
   * Button size. The shell headers keep the default `m` with a 20 px icon; the
   * scenario editor's menu bar uses `s` with a 14 px icon, as its wireframe.
   */
  size?: "s" | "m";
}

/** Size of the icon per button size. */
const ICON_SIZE: Record<NonNullable<ThemeToggleProps["size"]>, number> = { s: 14, m: 20 };

/**
 * Appearance switch for the author and learner headers and the scenario
 * editor's menu bar.
 *
 * @param props - {@link ThemeToggleProps}.
 * @returns The icon button.
 */
export function ThemeToggle({ size = "m" }: ThemeToggleProps = {}) {
  const { theme, toggleTheme } = useTheme();
  const px = ICON_SIZE[size];
  const toDark = theme === "light";
  const label = toDark ? "Включить тёмную тему" : "Включить светлую тему";

  return (
    <IconButton
      variant="ghost"
      size={size}
      onClick={toggleTheme}
      data-testid="button-theme-toggle"
      aria-label={label}
      title={label}
      icon={toDark ? <Moon size={px} /> : <Sun size={px} />}
    />
  );
}
