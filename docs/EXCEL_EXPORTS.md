# Excel exports and dependency security

The server generates CSV and XLSX for the admin order register, COD collections, COD settlements, invoice register, and GST rate, HSN and state reports. Each endpoint feeds database-derived string rows to `exportRows`. The client requests downloads and has no workbook dependency. There is no Excel import, upload parser or archive extraction in the application. The existing media upload endpoints accept their configured image or PDF types. Untrusted text saved in database records can appear in exports, where it is emitted as literal cell data.

ExcelJS 4.4.0 brought in unzipper 0.10.14, glob 7.2.3 and uuid 8.3.2. The high-severity unzipper advisory affects archive extraction. The former application code called only the in-memory workbook writer. The audited glob chain came through the archive dependencies, and application identifiers use Node's crypto APIs. Removing ExcelJS removes those dependency chains without relying on cross-major overrides for archive, glob or UUID APIs.

The replacement writes a single-sheet XLSX with fixed internal filenames using fflate's ZIP writer. It preserves string cell types, the Records sheet, a bold frozen header, column widths and the filter. CSV uses the same quoting, BOM and formula protection as before. The ZIP writer has no app route for opening incoming archives. The output is generated in memory under the existing export limits.

Verify changes from the workspace root with `npm ci`, `npm audit --omit=dev`, both workspace builds and the server tests. Use a disposable localhost `veyon_auth_test` database with current migrations to include database integration tests.
