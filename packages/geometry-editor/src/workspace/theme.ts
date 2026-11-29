export type EditorTheme = 'light' | 'dark';

export function themeValue(style: CSSStyleDeclaration, name: string) {
  return style.getPropertyValue('--cad-' + name).trim();
}
