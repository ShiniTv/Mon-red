import { Moon as MoonIcon, Sun as SunIcon } from 'lucide';
import { MorphIconToggle } from './MorphIconToggle';

export function ThemeToggleButton({
  dark,
  onToggle,
  className = '',
}: {
  dark: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      onClick={onToggle}
      aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      title={dark ? 'Tema claro' : 'Tema oscuro'}
    >
      <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={18} />
    </button>
  );
}
