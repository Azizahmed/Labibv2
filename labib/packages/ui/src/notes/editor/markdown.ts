/**
 * What the Markdown parser reads beyond CommonMark and GitHub's tables, task lists and strikethrough (from the owner's
 * gonote, src/editor/markdownExt.ts): `$math$` inside a line and `$$` blocks.
 */
import type { MarkdownConfig } from '@lezer/markdown';
import { tags as t } from '@lezer/highlight';

const InlineMath: MarkdownConfig = {
  defineNodes: [{ name: 'InlineMath', style: t.special(t.string) }, { name: 'InlineMathMark', style: t.processingInstruction }],
  parseInline: [
    {
      name: 'InlineMath',
      parse(cx, next, pos) {
        if (next !== 36 /* $ */ || cx.char(pos + 1) === 36) return -1;
        const first = cx.char(pos + 1);
        if (first === 32 || first === -1 || first === 10) return -1;
        for (let i = pos + 2; i < cx.end; i++) {
          const c = cx.char(i);
          if (c === 10) return -1;
          if (c === 36 && cx.char(i - 1) !== 32 && cx.char(i - 1) !== 92) {
            const after = cx.char(i + 1);
            if (after >= 48 && after <= 57) return -1; // "$5 and $6"
            return cx.addElement(cx.elt('InlineMath', pos, i + 1, [cx.elt('InlineMathMark', pos, pos + 1), cx.elt('InlineMathMark', i, i + 1)]));
          }
        }
        return -1;
      },
    },
  ],
};

const MathBlock: MarkdownConfig = {
  defineNodes: [{ name: 'MathBlock', block: true }, { name: 'MathBlockMark', style: t.processingInstruction }],
  parseBlock: [
    {
      name: 'MathBlock',
      before: 'FencedCode',
      parse(cx, line) {
        if (line.text.trim() !== '$$') return false;
        const start = cx.lineStart;
        const marks = [cx.elt('MathBlockMark', start, start + line.text.length)];
        let end = -1;
        while (cx.nextLine()) {
          if (line.text.trim() === '$$') {
            marks.push(cx.elt('MathBlockMark', cx.lineStart, cx.lineStart + line.text.length));
            end = cx.lineStart + line.text.length;
            cx.nextLine();
            break;
          }
        }
        if (end === -1) end = cx.prevLineEnd();
        cx.addElement(cx.elt('MathBlock', start, end, marks));
        return true;
      },
    },
  ],
};

export const markdownExtensions = [InlineMath, MathBlock];
