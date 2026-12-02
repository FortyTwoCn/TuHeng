import { runQuestionAI } from '@tuheng/infrastructure';
import { database } from '@tuheng/database';
import { questionAIReadiness } from '@tuheng/domain';
import { actor } from '../../../../lib/auth';
import { checkOrigin, errorResponse, limitedBody } from '../../../../lib/http';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try {
    const schoolId = new URL(request.url).searchParams.get('schoolId') ?? undefined;
    return Response.json(await questionAIReadiness(database, await actor('STAFF'), schoolId));
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const teacher = await actor('STAFF');
    return Response.json(
      await runQuestionAI(teacher, JSON.parse((await limitedBody(request, 4_500_000)).toString())),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
