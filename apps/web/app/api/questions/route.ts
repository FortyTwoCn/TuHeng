import { database } from '@tuheng/database';
import { listQuestions } from '@tuheng/domain';
import { actor } from '../../../lib/auth';
import { errorResponse } from '../../../lib/http';
export async function GET(request: Request) {
  try {
    return Response.json({
      versions: await listQuestions(
        database,
        await actor('STAFF'),
        new URL(request.url).searchParams.get('schoolId') ?? undefined,
      ),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
