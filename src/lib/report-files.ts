import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import ExcelJS from "exceljs";
export type Report = {
  name: string;
  day: string;
  sections: { name: string; headers: string[]; rows: (string | number)[][] }[];
};
export async function workbook(report: Report) {
  const book = new ExcelJS.Workbook();
  for (const section of report.sections) {
    const sheet = book.addWorksheet(section.name, {
      views: [{ state: "frozen", ySplit: 3 }],
    });
    sheet.addRow(["RajBuild OS", report.name, report.day]);
    sheet.addRow([]);
    sheet.addRow(section.headers);
    for (const row of section.rows) sheet.addRow(row);
    sheet.columns.forEach((col, i) => {
      col.width = i === 0 || i === 1 ? 32 : 23;
      col.alignment = { vertical: "top", wrapText: true };
    });
    for (const index of [1, 3]) {
      const row = sheet.getRow(index);
      row.font = { bold: true, color: { argb: "FFFFFFFF" } };
      row.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: index === 1 ? "FF122C47" : "FF087660" },
      };
      row.height = 24;
    }
    sheet.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: section.headers.length },
    };
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
export async function pdf(report: Report) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const chars = new Set(font.getCharacterSet());
  const safe = (s: string) =>
    Array.from(s.replace(/\s+/g, " "))
      .map((c) => (chars.has(c.codePointAt(0)!) ? c : "?"))
      .join("");
  const navy = rgb(0.07, 0.17, 0.27),
    green = rgb(0.03, 0.43, 0.35);
  function next() {
    const page = doc.addPage([842, 595]);
    page.drawRectangle({ x: 0, y: 533, width: 842, height: 62, color: navy });
    page.drawText(
      "RAJBUILD OS    /    DAILY PROGRESS REPORT     " + report.day,
      { x: 32, y: 569, font: bold, size: 11, color: rgb(1, 1, 1) },
    );
    page.drawText(safe(report.name).slice(0, 90), {
      x: 32,
      y: 546,
      font,
      size: 13,
      color: rgb(1, 1, 1),
    });
    page.drawText("Site records · IST     /     " + doc.getPageCount(), {
      x: 32,
      y: 18,
      font,
      size: 9,
      color: navy,
    });
    return page;
  }
  let page = next(),
    y = 507;
  for (const s of report.sections) {
    const width = 778 / s.headers.length;
    function header() {
      page.drawText(s.name, { x: 32, y, font: bold, size: 13, color: green });
      y -= 23;
      s.headers.forEach((h, i) =>
        page.drawText(h, {
          x: 32 + width * i,
          y,
          font: bold,
          size: 9,
          color: navy,
        }),
      );
      y -= 16;
    }
    if (y < 100) {
      page = next();
      y = 507;
    }
    header();
    for (const row of s.rows.length ? s.rows : [["No entries"]]) {
      const lines = row.map((v) => {
        const result: string[] = [];
        let current = "";
        for (const c of safe(String(v))) {
          if (font.widthOfTextAtSize(current + c, 9) > width - 8) {
            result.push(current);
            current = "";
          }
          current += c;
        }
        return [...result, current];
      });
      for (let j = 0; j < Math.max(...lines.map((l) => l.length)); j++) {
        if (y < 42) {
          page = next();
          y = 507;
          header();
        }
        lines.forEach((col, i) =>
          page.drawText(col[j] ?? "", {
            x: 32 + width * i,
            y,
            font,
            size: 9,
            color: navy,
          }),
        );
        y -= 12;
      }
      y -= 7;
    }
    y -= 12;
  }
  return new Uint8Array(await doc.save());
}
