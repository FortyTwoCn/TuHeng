import type { KeyboardEvent } from 'react';

export function navigateButtons(e: KeyboardEvent<HTMLElement>) {
  if (
    e.defaultPrevented ||
    !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ||
    !(e.target instanceof HTMLButtonElement) ||
    !e.currentTarget.contains(e.target)
  )
    return false;
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const index = buttons.indexOf(e.target);
  if (index < 0) return false;
  const next =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? buttons.length - 1
        : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  e.preventDefault();
  buttons[next].focus();
  return true;
}
