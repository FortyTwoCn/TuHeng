export const adminSchoolCookie = 'tuheng_admin_school';
export const schoolSections = [
  'users',
  'organization',
  'classes',
  'imports',
  'delivery',
  'questions',
  'assignments',
];
export function schoolContextTarget(value: string | null) {
  if (!value?.startsWith('/admin/') || value.includes('\\') || /[\r\n]/.test(value)) return null;
  const url = new URL(value, 'http://local.invalid');
  const [, area, section] = url.pathname.split('/');
  return area === 'admin' && schoolSections.includes(section) ? url : null;
}
