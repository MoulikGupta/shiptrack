import { THEMES, useTheme } from '../theme/ThemeContext';

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  // Names the theme it switches TO, like the mockup's "Light mode" button.
  const label = theme === THEMES.DARK ? 'Light mode' : 'Dark mode';

  return (
    <button type="button" className="topbar__button" onClick={toggleTheme}>
      {label}
    </button>
  );
}
