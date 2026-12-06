--[[
labib-direction.lua: Labib's direction filter for Weavon (Pandoc's Lua filter API; Weavon runs it in its Pandoc 3.13 mode).

In an Arabic (right-to-left) document, a block written in English is laid out left to right; in an English document, a
block written in Arabic is laid out right to left. Without this, every block of an Arabic document runs right to left,
an English paragraph included (right aligned, its full stop on the left).

The rule for a block (a paragraph, heading, list, table, quote or figure, each taken as a whole):
  * it switches when its first letter is in the other script and more than half of its letters are;
  * anything else keeps the document's direction: mixed text, text with no letters at all;
  * a code block is always left to right;
  * a direction the author set (a `dir` on the block or on a Div around it) is never changed.
Letters inside inline code, math and raw markup do not count.

How the direction reaches the file:
  * Word and every other format: the block is wrapped in `::: {dir=ltr lang=en}` or `::: {dir=rtl lang=ar}`, which
    Weavon writes as the paragraphs' direction.
  * PowerPoint: Weavon writes no direction into a deck, and a heading inside a Div no longer starts a slide. So nothing
    is wrapped; instead each paragraph of a block that switches (or that the author set) starts with an invisible
    Unicode mark, RIGHT-TO-LEFT MARK (U+200F) or LEFT-TO-RIGHT MARK (U+200E). labib-doc's post-processor (src/ooxml.mjs)
    reads the mark and writes the paragraph's direction; a paragraph without one takes the deck's direction. The marks
    are the Unicode way to state a paragraph's direction and stay in the file.

The document's direction comes from the metadata `dir` (rtl or ltr), else from `lang` (ar… is right to left).
labib-doc passes both (-M lang=ar-SA -M dir=rtl, or lang=en-US dir=ltr).

Only the documented filter API is used (Pandoc, Div, Attr, Str, walk, utils.stringify, FORMAT), so a new Weavon
release that keeps Pandoc compatibility keeps this working; test/golden.test.ts runs it against the pinned Weavon.
]]

--- the strong direction of one code point: 'rtl', 'ltr', or nil for digits, marks, punctuation and spaces
local function strong(cp)
  if cp < 0x41 then return nil end
  if cp <= 0x5A or (cp >= 0x61 and cp <= 0x7A) then return 'ltr' end
  if cp >= 0xC0 and cp <= 0x24F then
    if cp == 0xD7 or cp == 0xF7 then return nil end
    return 'ltr'
  end
  if cp >= 0x370 and cp <= 0x52F then return 'ltr' end -- Greek, Cyrillic
  if cp >= 0x1E00 and cp <= 0x1FFF then return 'ltr' end -- Latin Extended Additional, Greek Extended
  if cp >= 0x5D0 and cp <= 0x5F2 then return 'rtl' end -- Hebrew letters
  if cp >= 0x600 and cp <= 0x8FF then
    -- Arabic signs, punctuation, tatweel, harakat, digits, Quranic marks: not letters
    if cp <= 0x61F or cp == 0x640 or (cp >= 0x64B and cp <= 0x66D) or cp == 0x670
      or (cp >= 0x6D6 and cp <= 0x6ED) or (cp >= 0x6F0 and cp <= 0x6F9) then
      return nil
    end
    return 'rtl'
  end
  if cp >= 0xFB1D and cp <= 0xFDFF then return 'rtl' end -- Hebrew and Arabic presentation forms
  if cp >= 0xFE70 and cp <= 0xFEFC then return 'rtl' end
  return nil
end

--- counts the letters of each direction in a string, and the direction of the first one
local function count(text)
  local rtl, ltr, first = 0, 0, nil
  local ok = pcall(function()
    for _, cp in utf8.codes(text) do
      local d = strong(cp)
      if d == 'rtl' then rtl = rtl + 1 elseif d == 'ltr' then ltr = ltr + 1 end
      if d and not first then first = d end
    end
  end)
  if not ok then return 0, 0, nil end
  return rtl, ltr, first
end

--- the direction a text is written in: 'rtl', 'ltr', or nil when it is mixed or has no letters
local function text_direction(text)
  local rtl, ltr, first = count(text)
  if first == 'rtl' and rtl > ltr then return 'rtl' end
  if first == 'ltr' and ltr > rtl then return 'ltr' end
  return nil
end

local EMPTY = pandoc.Str('')
local SKIP = {
  Code = function() return EMPTY end,
  Math = function() return EMPTY end,
  RawInline = function() return EMPTY end,
  RawBlock = function() return pandoc.Plain({}) end,
  CodeBlock = function() return pandoc.Plain({}) end,
}

--- the prose of a block, without code, math or raw markup
local function prose(block)
  return pandoc.utils.stringify(block:walk(SKIP))
end

--- blocks whose language decides their direction
local JUDGED = {
  Para = true, Plain = true, Header = true, BulletList = true, OrderedList = true, DefinitionList = true,
  Table = true, BlockQuote = true, LineBlock = true, Figure = true,
}

local function has_dir(block)
  local attr = block.attr
  return attr ~= nil and attr.attributes ~= nil and attr.attributes.dir ~= nil
end

--- the direction this block should take, or nil to leave it as the document has it
local function wanted(block, doc_dir)
  if has_dir(block) then return nil end
  if block.t == 'CodeBlock' then return doc_dir == 'rtl' and 'ltr' or nil end
  if not JUDGED[block.t] then return nil end
  local d = text_direction(prose(block))
  if d and d ~= doc_dir then return d end
  return nil
end

local RLM, LRM = '\u{200F}', '\u{200E}'

--- PowerPoint: starts every paragraph and heading of a block with the mark of its direction (once)
local function mark(block, dir)
  local m = dir == 'rtl' and RLM or LRM
  local function lead(el)
    local first = el.content[1]
    if first and first.t == 'Str' and (first.text:sub(1, 3) == RLM or first.text:sub(1, 3) == LRM) then return nil end
    table.insert(el.content, 1, pandoc.Str(m))
    return el
  end
  if block.t == 'Para' or block.t == 'Plain' or block.t == 'Header' then return lead(block) or block end
  return block:walk({ Para = lead, Plain = lead, Header = lead })
end

local function wrap(blocks, dir)
  -- a list of pairs keeps the attributes in this order
  local attributes = { { 'dir', dir } }
  if dir == 'ltr' then
    -- a code block alone is not English, so it gets no language
    local only_code = true
    for _, b in ipairs(blocks) do if b.t ~= 'CodeBlock' then only_code = false end end
    if not only_code then table.insert(attributes, { 'lang', 'en' }) end
  else
    table.insert(attributes, { 'lang', 'ar' })
  end
  return pandoc.Div(blocks, pandoc.Attr('', {}, attributes))
end

local SLIDES = FORMAT == 'pptx'

--- walks a list of blocks in a document running `doc_dir`; neighbours that switch the same way share one Div
local function fix(blocks, doc_dir)
  local out, run, run_dir = {}, {}, nil
  local function flush()
    if #run > 0 then table.insert(out, wrap(run, run_dir)) end
    run, run_dir = {}, nil
  end
  for _, b in ipairs(blocks) do
    local d = nil
    if has_dir(b) then
      -- the author's direction: kept as it is; a deck needs it spelt out, since Weavon drops it
      if SLIDES then
        local dir = tostring(b.attr.attributes.dir):lower()
        if dir == 'rtl' or dir == 'ltr' then b = mark(b, dir) end
      end
    elseif b.t == 'Div' then
      b.content = fix(b.content, doc_dir)
    else
      d = wanted(b, doc_dir)
    end
    if d and SLIDES then
      table.insert(out, mark(b, d))
    elseif d then
      if run_dir and run_dir ~= d then flush() end
      run_dir = d
      table.insert(run, b)
    else
      flush()
      table.insert(out, b)
    end
  end
  flush()
  return out
end

--- the document's direction from its metadata
local function document_direction(meta)
  local dir = meta.dir and pandoc.utils.stringify(meta.dir):lower() or ''
  if dir == 'rtl' or dir == 'ltr' then return dir end
  local lang = meta.lang and pandoc.utils.stringify(meta.lang):lower() or ''
  if lang:match('^ar') or lang:match('^he') or lang:match('^fa') or lang:match('^ur') then return 'rtl' end
  return 'ltr'
end

function Pandoc(doc)
  doc.blocks = fix(doc.blocks, document_direction(doc.meta))
  return doc
end
