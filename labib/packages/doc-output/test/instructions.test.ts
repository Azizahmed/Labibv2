import { describe, expect, it } from 'vitest';
import { DOC_OUTPUT_INSTRUCTION } from '../src/instructions';

describe('DOC_OUTPUT_INSTRUCTION', () => {
  // A person who asks a cloud bot "did you use Weavon?" gets a true answer only if the bot knows what labib-doc is built on
  it('names the tools labib-doc is built on', () => {
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/built on Weavon and LibreOffice/);
  });

  it('tells the bot to read a Word, PowerPoint or Excel file with labib-doc read first, and when to make a web page', () => {
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/Word, PowerPoint or Excel file, read it first with `labib-doc read <file>`/);
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/does not read pictures or PDFs/);
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/`--to html` makes a one-file web page of a report/);
  });

  it('sends a quotation, an invoice or a letter to the ready design, once, with nothing made up', () => {
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/quotation, an invoice or a formal letter, don't design anything/);
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/labib-doc <file\.json> --to pdf/);
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/One run is enough/);
  });

  it('stays English and one paragraph', () => {
    expect(DOC_OUTPUT_INSTRUCTION).not.toMatch(/[\u0600-\u06FF]/);
    expect(DOC_OUTPUT_INSTRUCTION).not.toContain('\n');
  });
});
