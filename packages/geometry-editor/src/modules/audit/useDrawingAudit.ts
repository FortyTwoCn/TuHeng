import { useState } from 'react';
import type { DrawingAuditReport } from '@tuheng/geometry-core';

export function useDrawingAudit(
  report: DrawingAuditReport | undefined,
  revision: string,
  open: boolean,
) {
  const [issue, setIssue] = useState<{ revision: string; id: string }>();
  return {
    report,
    selected:
      open && issue?.revision === revision
        ? report?.checks.find(({ id }) => id === issue.id)
        : undefined,
    select: (id: string) => setIssue({ revision, id }),
  };
}
