# Test documents

Genuine files written by real programs. The person in them is invented. Malicious files are built in `tests/support/files.ts`.

| File | Written by | Contains |
|---|---|---|
| `resume.pdf` | Microsoft Edge, print to PDF | 2 pages |
| `resume.docx` | `docx` package | Header, footer, table, line break, tracked insertion and deletion |
| `encrypted.pdf` | PDFKit | Needs the password `open-me` to open |
| `owner-password.pdf` | PDFKit | Opens without a password; only editing is restricted |
| `encrypted.docx` | `officecrypto-tool`, from `resume.docx` | Needs the password `open-me` to open |
| `blank.pdf`, `blank.docx` | PDFKit, `docx` package | No text |
| `ten-pages.pdf`, `eleven-pages.pdf` | PDFKit | At and over the page limit |
| `too-much-text.pdf` | PDFKit | 10 pages, over 60,000 characters |
