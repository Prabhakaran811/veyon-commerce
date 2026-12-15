import express from "express";
import { strFromU8, unzipSync } from "fflate";
import request from "supertest";
import { expect, it } from "vitest";
import { exportRows } from "../src/modules/orders/documents";

const headings = ["Reference", "Description", "Total"];
const rows = [
  ["000045", "  ₹ தமிழ் & <quoted> \"item\"\r\n ", "149999.00"],
  ["=1+1", "@import", "-2"],
  ["_x0041_", "embedded\u0001control", "+3"],
];
const app = express();
app.get("/xlsx", (_req, res) => exportRows(res, "invoice-register", "xlsx", headings, rows));
app.get("/csv", (_req, res) => exportRows(res, "invoice-register", "csv", headings, rows));
app.get("/empty", (_req, res) => exportRows(res, "orders", "xlsx", headings, []));

it("exports a styled XLSX with literal strings, frozen headers and a filter", async () => {
  const response = await request(app).get("/xlsx").buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on("data", chunk => chunks.push(Buffer.from(chunk)));
    res.on("end", () => done(null, Buffer.concat(chunks)));
    res.on("error", done);
  }).expect(200)
    .expect("Content-Type", /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/)
    .expect("Content-Disposition", /^attachment; filename=(?:"invoice-register\.xlsx"|invoice-register\.xlsx)$/);
  const files = unzipSync(response.body);
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(strFromU8(files["xl/workbook.xml"])).toContain('name="Records"');
  expect(strFromU8(files["xl/styles.xml"])).toContain("<b/>");
  expect(sheet).toContain('r="A1" t="inlineStr" s="1"');
  expect(sheet).toContain('state="frozen"');
  expect(sheet).toContain('<autoFilter ref="A1:C1"/>');
  expect(sheet).toContain(">000045</t>");
  expect(sheet).toContain(">149999.00</t>");
  expect(sheet).toContain('  ₹ தமிழ் &amp; &lt;quoted&gt; "item"&#13;\n ');
  expect(sheet).toContain(">'=1+1</t>");
  expect(sheet).toContain(">_x005F_x0041_</t>");
  expect(sheet).toContain(">embedded_x0001_control</t>");
  expect(sheet).not.toMatch(/<f[\s>]/);
  await request(app).get("/empty").expect(200);
});

it("preserves CSV filenames, BOM, quoting and spreadsheet-formula protection", async () => {
  const response = await request(app).get("/csv").expect(200).expect("Content-Type", /text\/csv/)
    .expect("Content-Disposition", /^attachment; filename=(?:"invoice-register\.csv"|invoice-register\.csv)$/);
  expect(response.text).toBe('\uFEFF"Reference","Description","Total"\r\n'+
    '"000045","  ₹ தமிழ் & <quoted> ""item""\r\n ","149999.00"\r\n'+
    '"\'=1+1","\'@import","\'-2"\r\n'+
    '"_x0041_","embedded\u0001control","\'+3"');
});
