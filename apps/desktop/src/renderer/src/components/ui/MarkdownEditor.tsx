import { memo, useMemo, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { CodeFrame } from '../rare/CodeBlock';
import { markdownTokens } from './markdownTokens';
import { firstStrongDir } from '@appubot/chat-core'; // LABIB: an editor whose text sets its direction (wave 3, #3a)
import './markdownEditor.css';

/** One line of the picture under the text field: its pieces, coloured. Kept per line, so typing redraws one. */
const Line = memo(function Line({ text }: { text: string }) {
  const tokens = useMemo(() => markdownTokens(text), [text]);
  return (
    <span className="line">
      {tokens.map((t, i) => (t.kind === 'plain' ? t.text : <span key={i} data-t={t.kind}>{t.text}</span>))}
    </span>
  );
});

/**
 * Markdown you edit, in the chat's code view (Rare UI's CodeBlock frame: a label in the header, Copy, line numbers,
 * colours made from the bot's own or the accent): a bot's memory, its instructions, the instructions for every bot,
 * a skill's SKILL.md. Still a text field: a transparent `<textarea>` lies exactly over the coloured lines (same face,
 * size, line height, wrapping and indent: markdownEditor.css keeps the two in step), so the caret, selection, undo
 * and the keyboard are the field's own and the colours follow each keystroke. Long lines wrap under their own text,
 * clear of the numbers. Size it with `className` (a min and max height: the frame scrolls inside).
 */
/**
 * LABIB: the direction an editor that follows its text reads in (wave 3, #3a): the text's first strong character, as
 * `dir="auto"` decides, else its placeholder's (so «تعليمات لكل وكيل» starts at the right while the field is empty),
 * else the page's (undefined).
 */
export function editorDir(value: string, placeholder?: string): 'rtl' | 'ltr' | undefined {
  return firstStrongDir(value) ?? (placeholder ? firstStrongDir(placeholder) : null) ?? undefined;
}

export function MarkdownEditor({ value, onChange, onKeyDown, label, ariaLabel, placeholder, accent, className, lineNumbers = true, spellCheck = false, maxLength, footer, disabled, followText = false }: {
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** the header's label: the file's name, or what the text is */
  label: string;
  ariaLabel: string;
  placeholder?: string;
  /** the colour the code view's theme is made from: the bot's (outside a chat nothing sets `--ab-bot`) */
  accent?: string;
  className?: string;
  /** off for plain-language text, where a paragraph is one long wrapped line */
  lineNumbers?: boolean;
  spellCheck?: boolean;
  maxLength?: number;
  /** a row under the text, inside the frame (a count, Save) */
  footer?: ReactNode;
  disabled?: boolean;
  /**
   * LABIB: plain-language text in any language (Settings › Instructions): the field reads the way its text does, and
   * each line its own way (Arabic from the right, English from the left), the coloured lines under it in step. Only
   * without line numbers, whose gutter sits on the left.
   */
  followText?: boolean;
}) {
  const lines = useMemo(() => value.split('\n'), [value]);
  return (
    <CodeFrame
      code={value}
      label={label}
      wrap
      showLineNumbers={lineNumbers}
      data-edit
      className={className}
      style={accent ? ({ '--ab-bot': accent } as CSSProperties) : undefined}
      footer={footer}
    >
      {/* LABIB: the text's direction on both layers, so the caret stays on its words (followText) */}
      <div className="md-edit" {...(followText && !lineNumbers ? { dir: editorDir(value, placeholder), 'data-follow': '' } : {})}>
        <pre aria-hidden><code>{lines.map((l, i) => <Line key={i} text={l} />)}</code></pre>
        <textarea
          value={value}
          onChange={(e) => onChange(maxLength ? e.target.value.slice(0, maxLength) : e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={spellCheck}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={ariaLabel}
          placeholder={placeholder}
          disabled={disabled}
        />
      </div>
    </CodeFrame>
  );
}
