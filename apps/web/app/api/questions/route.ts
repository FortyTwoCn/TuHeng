import { database } from '@tuheng/database';
import { listQuestions } from '@tuheng/domain';
import { assignmentOptions } from '../../../lib/assignment-questions';
import { actor } from '../../../lib/auth';
import { errorResponse } from '../../../lib/http';
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const rows = await listQuestions(
      database,
      await actor('STAFF'),
      params.get('schoolId') ?? undefined,
    );
    return Response.json({
      versions: params.get('summary') === '1' ? assignmentOptions(rows) : rows,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
