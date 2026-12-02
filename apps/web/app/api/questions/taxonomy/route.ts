import { database } from '@tuheng/database';
import { listQuestionTaxonomy, createQuestionTaxonomy } from '@tuheng/domain';
import { actor } from '../../../../lib/auth';
import { checkOrigin, errorResponse, limitedBody } from '../../../../lib/http';
export async function GET(request: Request) {
  try {
    const selected = new URL(request.url).searchParams.get('schoolId') ?? undefined;
    return Response.json(await listQuestionTaxonomy(database, await actor('STAFF'), selected));
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const teacher = await actor('STAFF');
    return Response.json(
      await createQuestionTaxonomy(
        database,
        teacher,
        JSON.parse((await limitedBody(request, 8192)).toString()),
      ),
      { status: 201 },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
