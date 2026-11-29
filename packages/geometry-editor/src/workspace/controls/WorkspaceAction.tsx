import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';

const variants = {
  action: { className: 'cad-action', size: 17, strokeWidth: 1.8 },
  tool: { className: 'cad-tool', size: 18, strokeWidth: 1.7 },
  mode: { className: 'cad-mode-toggle', size: 15, strokeWidth: 2 },
};

export function WorkspaceAction({
  label,
  caption = label,
  icon: Icon,
  variant = 'action',
  pressed,
  shortcut,
  title = label,
  className,
  ...button
}: Omit<ComponentProps<'button'>, 'type' | 'children'> & {
  label: string;
  caption?: string;
  icon: LucideIcon;
  variant?: keyof typeof variants;
  pressed?: boolean;
  shortcut?: string;
}) {
  const style = variants[variant];
  return (
    <button
      {...button}
      type="button"
      className={className ? style.className + ' ' + className : style.className}
      title={shortcut ? title + '（' + shortcut.replaceAll(' ', ' / ') + '）' : title}
      aria-label={label}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
    >
      <Icon size={style.size} strokeWidth={style.strokeWidth} aria-hidden="true" />
      <span>{caption}</span>
    </button>
  );
}
