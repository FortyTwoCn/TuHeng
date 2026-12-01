import { z } from 'zod';
import { actor } from '../../../../lib/auth';
import { checkOrigin, limitedBody, errorResponse } from '../../../../lib/http';
import {
  rosterTemplate,
  RosterColumnMap,
} from '../../../../../../packages/infrastructure/src/roster-xlsx';
import {
  previewRosterImport,
  exportRosterIssues,
  mapRosterImport,
  commitRosterImport,
  rosterImportStatus,
  retryRosterImport,
} from '../../../../../../packages/infrastructure/src/roster-import';
import { xlsxDownload } from '../../../../lib/xlsx-download';
export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    checkOrigin(request);
    const a = await actor('STAFF'),
      { operation } = await context.params;
    let data: unknown;
    if (operation === 'preview' || operation === 'export-issues') {
      const url = new URL(request.url),
        bytes = await limitedBody(request, 5 * 1024 * 1024);
      const input = {
        schoolId: z
          .string()
          .min(1)
          .parse(a.kind === 'SITE_ADMIN' ? url.searchParams.get('schoolId') : a.schoolId),
        offeringId: z.string().min(1).parse(url.searchParams.get('offeringId')),
        kind: a.kind === 'TEACHER' ? ('TEACHER' as const) : ('SCHOOL' as const),
        filename: url.searchParams.get('filename') ?? '',
        bytes,
        columnMap: url.searchParams.has('columns')
          ? RosterColumnMap.parse(JSON.parse(url.searchParams.get('columns')!))
          : undefined,
      };
      if (operation === 'export-issues')
        return xlsxDownload(
          await exportRosterIssues(
            a,
            input,
            z
              .string()
              .max(100)
              .optional()
              .parse(url.searchParams.get('id') ?? undefined),
          ),
          '导入异常行清单.xlsx',
        );
      data = await previewRosterImport(a, input);
    } else {
      const body = JSON.parse((await limitedBody(request, 2 * 1024 * 1024)).toString());
      if (operation === 'retry') data = await retryRosterImport(a, z.string().parse(body.id));
      else if (operation === 'map')
        data = await mapRosterImport(a, z.string().parse(body.id), body.mapping);
      else if (operation === 'commit')
        data = await commitRosterImport(
          a,
          z
            .object({
              importBatchId: z.string(),
              fingerprint: z.string(),
              mappingVersion: z.number().int(),
              rosterVersion: z.number().int(),
            })
            .parse(body),
        );
      else return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
    }
    return Response.json({ data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function GET(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    const a = await actor('STAFF'),
      { operation } = await context.params;
    if (operation === 'template')
      return xlsxDownload(
        await rosterTemplate(a.kind === 'TEACHER' ? 'TEACHER' : 'SCHOOL'),
        'roster-template.xlsx',
      );
    return Response.json(
      {
        data: await rosterImportStatus(
          a,
          z.string().parse(new URL(request.url).searchParams.get('id')),
        ),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
