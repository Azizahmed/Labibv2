import { describe, expect, it } from 'vitest';
import { DOC_OUTPUT_INSTRUCTION } from '../src/instructions';

describe('DOC_OUTPUT_INSTRUCTION', () => {
  // A person who asks a cloud bot "did you use Weavon?" gets a true answer only if the bot knows what labib-doc is built on
  it('names the tools labib-doc is built on', () => {
    expect(DOC_OUTPUT_INSTRUCTION).toMatch(/built on Weavon and LibreOffice/);
  });
});
