'use client';
import { useEffect, useState } from 'react';
import { OrganizationSelect } from '../identity/OrganizationSelect';
export function SchoolSwitcher({ path, kind }: { path: string; kind?: string }) {
  return (
    <OrganizationSelect
      kind="schools"
      schoolId=""
      label="快速切换学校"
      name="switchSchool"
      empty="搜索学校名称或编号"
      onSelect={(id) => {
        if (id)
          window.location.assign(
            path + '?' + new URLSearchParams({ schoolId: id, ...(kind ? { kind } : {}) }),
          );
      }}
    />
  );
}

export function RememberAdminSchool({ returnTo }: { returnTo: string }) {
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/school-context?' + new URLSearchParams({ returnTo }), {
      method: 'POST',
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok && !controller.signal.aborted) setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [returnTo]);
  return error ? <p role="alert">学校偏好保存失败，刷新页面可重试。</p> : null;
}
