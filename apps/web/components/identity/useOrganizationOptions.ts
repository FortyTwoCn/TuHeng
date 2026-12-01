'use client';
import { useEffect, useState } from 'react';
import type { TermLifecycleStatus } from '@tuheng/contracts';
import { identityRequest } from './client';
export type OrganizationOption = {
  id: string;
  name: string;
  loginId?: string;
  studentNumber?: string;
  code?: string;
  archived?: boolean;
  startsAt?: string;
  endsAt?: string;
  lifecycleStatus?: TermLifecycleStatus;
};
export type OptionKind =
  'classes' | 'teachers' | 'offerings' | 'schools' | 'class-candidates' | 'courses';
export function useOrganizationOptions({
  schoolId,
  kind,
  query,
  page,
  open,
  classId,
  unassigned,
}: {
  schoolId: string;
  kind: OptionKind;
  query: string;
  page: number;
  open: boolean;
  classId?: string;
  unassigned?: boolean;
}) {
  const [result, setResult] = useState<{
    items: OrganizationOption[];
    more: boolean;
    key: string;
    error?: string;
  }>({ items: [], more: false, key: '' });
  const params = new URLSearchParams({
    q: query,
    page: String(page),
    open: '1',
    schoolId,
    ...(kind === 'teachers' ? { kind: 'TEACHER' } : {}),
    ...(classId ? { classId } : {}),
    ...(unassigned ? { unassigned: '1' } : {}),
  });
  const path =
    (kind === 'schools'
      ? '/api/schools'
      : '/api/organization/' + (kind === 'teachers' ? 'accounts' : kind)) +
    '?' +
    params;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        let choices: (OrganizationOption & {
            title?: string;
            offering?: { term: string; course: { title: string } };
          })[],
          more: boolean;
        if (kind === 'schools') {
          const response = await fetch(path, { signal: controller.signal });
          if (!response.ok) throw new Error('学校列表暂时不可用。');
          const data = await response.json();
          choices = data.schools;
          more = data.hasMore;
        } else {
          const data = await identityRequest(path, undefined, 'STAFF', controller.signal);
          choices = data.items;
          more = (page + 1) * 20 < data.total;
        }
        if (!controller.signal.aborted)
          setResult({
            items: choices.map((i) =>
              i.offering
                ? { ...i, name: [i.name, i.offering.course.title, i.offering.term].join(' · ') }
                : { ...i, name: i.title ?? i.name },
            ),
            more,
            key: path,
          });
      } catch (e) {
        if (!controller.signal.aborted)
          setResult({ items: [], key: path, more: false, error: (e as Error).message });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, path, kind, page]);
  return result.key === path
    ? { ...result, loading: false }
    : { items: [], more: false, loading: true, error: '' };
}
