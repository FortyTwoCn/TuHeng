import ExcelJS from 'exceljs';

export async function xlsxList(
  title: string,
  headers: string[],
  rows: (string | number | boolean | Date | null)[][],
  widths: number[] = [],
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
  const header = sheet.addRow(headers);
  header.height = 22;
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF254260' } };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  sheet.columns.forEach((column, i) => {
    column.width = widths[i] ?? 22;
  });
  sheet.addRows(rows);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
