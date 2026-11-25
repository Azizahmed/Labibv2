/** Why a file was refused: `line` is 1-based, 0 is the whole file. `source` is the file's path when it is known. */
export class CatalogueFormatError extends Error {
  readonly line: number;
  readonly what: string;
  source: string | undefined;

  constructor(line: number, what: string, source?: string) {
    super(`${source ? `${source}: ` : ''}line ${line}: ${what}`);
    this.name = 'CatalogueFormatError';
    this.line = line;
    this.what = what;
    this.source = source;
  }

  /** The same error naming the file it came from. */
  inFile(source: string): CatalogueFormatError {
    return new CatalogueFormatError(this.line, this.what, source);
  }
}

export function fail(line: number, what: string): never {
  throw new CatalogueFormatError(line, what);
}
