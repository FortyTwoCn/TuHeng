import { cookies } from 'next/headers';
import { ensure } from '@tuheng/domain';
import { resolveAdminSchool } from '../../../../../../packages/infrastructure/src/admin-school-context';
import { actor } from '../../../../lib/auth';
import { checkOrigin, errorResponse } from '../../../../lib/http';
import { adminSchoolCookie, schoolContextTarget } from '../../../../lib/admin-school';
async function sync(request: Request, navigate: boolean) {
  try {
    if (navigate)
      ensure(request.headers.get('sec-fetch-site') !== 'cross-site', 'ORIGIN_FORBIDDEN', 403);
    else checkOrigin(request);
    const target = schoolContextTarget(new URL(request.url).searchParams.get('returnTo'));
    ensure(target, 'INVALID_DESTINATION');
    const a = await actor('STAFF'),
      jar = await cookies();
    const { cookie } = await resolveAdminSchool(
      a,
      target.searchParams.get('schoolId') ?? undefined,
      target.searchParams.get('choose') === '1',
      jar.get(adminSchoolCookie)?.value,
    );
    jar.set(adminSchoolCookie, cookie ?? '', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NEXTAUTH_URL?.startsWith('https://'),
      maxAge: cookie ? 30 * 86400 : 0,
    });
    return new Response(null, {
      status: navigate ? 303 : 204,
      headers: {
        ...(navigate ? { Location: target.pathname + target.search } : {}),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export const GET = (request: Request) => sync(request, true);
export const POST = (request: Request) => sync(request, false);
