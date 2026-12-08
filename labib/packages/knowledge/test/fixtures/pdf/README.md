# PDF golden fixtures

`policy-ar.html` and `policy-en.html` printed to PDF by two producers, so the reading-order test covers both:

- `*.chrome.pdf`: Google Chrome, `--headless=new --print-to-pdf` (Skia), Arabic set in Noto Naskh Arabic.
- `*.libreoffice.pdf`: LibreOffice Writer (`libreoffice-writer-nogui` on Debian trixie, the cloud computer's own
  PDF maker), `soffice --headless --convert-to pdf:writer_web_pdf_Export`, with `fonts-noto-core`.

`test/pdf.golden.test.ts` reads them with the cloud computer's `pdftotext` (when it is on PATH) and checks the
sentences come out whole and in reading order.
