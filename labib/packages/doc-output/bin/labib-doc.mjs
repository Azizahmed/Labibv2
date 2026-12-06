#!/usr/bin/env node
// labib-doc: Markdown into a Word file or a PDF, in Arabic or English (src/cli.mjs). Installed on the cloud computer.
import { main } from '../src/cli.mjs';

process.exitCode = await main(process.argv.slice(2));
