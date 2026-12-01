export const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function xlsxDownload(bytes: Uint8Array, filename: string) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': xlsxMime,
      'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
      'Cache-Control': 'private, no-store',
    },
  });
}
