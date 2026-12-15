import { strToU8, zipSync } from "fflate";

const sheetNamespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const documentRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const xml = (content: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + content);
const escapeText = (value: string) => value
  .replace(/_x[0-9a-f]{4}_/gi, match => "_x005F_" + match.slice(1))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, char =>
    "_x" + char.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase() + "_")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;");

function columnName(index: number): string {
  const remainder = index % 26;
  const letter = String.fromCharCode(65 + remainder);
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

export function writeRecordsWorkbook(headings: string[], rows: string[][]) {
  const columns = headings.map((heading, index) =>
    `<col min="${index+1}" max="${index+1}" width="${Math.min(34,Math.max(16,heading.length+3))}" customWidth="1"/>`).join("");
  const data = [headings,...rows].map((row,index) => {
    const position = index + 1;
    const cells = row.map((value,column) =>
      `<c r="${columnName(column)}${position}" t="inlineStr"${index===0?' s="1"':""}><is><t xml:space="preserve">${escapeText(value)}</t></is></c>`).join("");
    return `<row r="${position}">${cells}</row>`;
  }).join("");
  const filter = headings.length ? `<autoFilter ref="A1:${columnName(headings.length-1)}1"/>` : "";
  return zipSync({
    "[Content_Types].xml": xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    "_rels/.rels": xml(`<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": xml(`<workbook xmlns="${sheetNamespace}" xmlns:r="${documentRelationships}"><bookViews><workbookView/></bookViews><sheets><sheet name="Records" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": xml(`<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${documentRelationships}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${documentRelationships}/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": xml(`<styleSheet xmlns="${sheetNamespace}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    "xl/worksheets/sheet1.xml": xml(`<worksheet xmlns="${sheetNamespace}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${columns?`<cols>${columns}</cols>`:""}<sheetData>${data}</sheetData>${filter}</worksheet>`),
  }, {level: 1});
}
