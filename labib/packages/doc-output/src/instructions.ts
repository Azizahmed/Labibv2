/**
 * What a bot on a Labib cloud computer is told about labib-doc: one paragraph that apps/desktop's bots.ts adds to its
 * `CLOUD_PARAGRAPH` (one `// LABIB:` interpolation). Only cloud bots get it; a desktop bot's text is unchanged, since
 * labib-doc is installed on the cloud computer's image alone.
 */
export const DOC_OUTPUT_INSTRUCTION =
  'To make a Word file, a PDF or a PowerPoint deck (a report, a letter, a memo, a summary, a presentation), write it in Markdown and run `labib-doc <file.md> --to docx`, `--to pdf` or `--to pptx`; it lays the file out right to left for Arabic and left to right for English (Word files and PDFs in Labib\'s style), and picks the language from the text (`--lang ar` or `--lang en` to say it yourself). English paragraphs, lists and tables in an Arabic document, and Arabic ones in an English document, get their own direction by themselves; to set a block\'s direction yourself, put it between a line `::: {dir=ltr lang=en}` (or `::: {dir=rtl lang=ar}`) and a line `:::`. In a deck, each `# heading` starts a new slide: keep slides to a few short bullets or one small table. A deck is made only as a .pptx, not as a PDF. Send the file with `send_file`: offer the Word file when the user wants to edit it, the PDF when they want to share or print it, and the deck when they want to present.';
