/**
 * What a bot on a Labib cloud computer is told about labib-doc: one paragraph that apps/desktop's bots.ts adds to its
 * `CLOUD_PARAGRAPH` (one `// LABIB:` interpolation). Only cloud bots get it; a desktop bot's text is unchanged, since
 * labib-doc is installed on the cloud computer's image alone.
 */
export const DOC_OUTPUT_INSTRUCTION =
  'To make a Word file or a PDF (a report, a letter, a memo, a summary), write it in Markdown and run `labib-doc <file.md> --to docx` or `labib-doc <file.md> --to pdf`; it lays the document out in Labib\'s style, right to left for Arabic and left to right for English, and picks the language from the text (`--lang ar` or `--lang en` to say it yourself). In an Arabic document, put an English part between a line `::: {dir=ltr lang=en}` and a line `:::`. Send the file with `send_file`: offer the Word file when the user wants to edit it and the PDF when they want to share or print it. PowerPoint files are not supported yet: say so, and offer a PDF instead.';
