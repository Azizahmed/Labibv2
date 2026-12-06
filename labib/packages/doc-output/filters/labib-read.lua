--[[
labib-read.lua: Labib's reading filter for Weavon (Pandoc's Lua filter API), used by `labib-doc read`.

`labib-doc read` asks Weavon for GitHub-flavoured Markdown, which an agent reads well. This filter makes what Weavon
read from a Word, PowerPoint or Excel file (or ODT, RTF, EPUB, HTML, CSV) plain enough for that:

  * slides and sheets: Weavon starts each slide with a heading whose id is `slide-N`, and each sheet with one whose id
    is `sheet-N`; the heading becomes "Slide N: <title>" or "Sheet N: <name>", so the order is plain to see;
  * speaker notes (a Div with class `notes`) become a quote starting with "Speaker notes:";
  * images are not read: each one becomes the text "(image, not read: <alt text>)", never the picture or its data;
  * every table becomes one a pipe table can hold: a merged cell is spread over the cells it covered (its text in the
    first, the others empty), a cell with several paragraphs has them on one line, separated by " / ", and a caption
    becomes a paragraph before the table. Otherwise GitHub Markdown falls back to an HTML table;
  * in a sheet, a whole number that Excel stores as 12.0 reads 12;
  * a Word file's title, subtitle, author and date (kept as metadata) are put back at the top;
  * raw HTML or LaTeX found in the input is dropped.

Only the documented filter API is used; test/golden.test.ts runs it against the pinned Weavon. Text is never changed
letter by letter, so Arabic comes out exactly as it was stored (in logical order).
]]

local stringify = pandoc.utils.stringify

local function plain_text(inlines)
  return stringify(inlines)
end

--- the cell's blocks as one line of inlines (paragraphs separated by " / ")
local function one_line(blocks)
  local out = pandoc.Inlines({})
  for _, b in ipairs(blocks) do
    local inl
    if b.t == 'Para' or b.t == 'Plain' or b.t == 'Header' then
      inl = b.content
    elseif b.t == 'LineBlock' then
      inl = pandoc.Inlines({})
      for i, line in ipairs(b.content) do
        if i > 1 then inl:insert(pandoc.Str(' / ')) end
        inl:extend(line)
      end
    else
      inl = pandoc.Inlines({ pandoc.Str(stringify(b)) })
    end
    if #inl > 0 then
      if #out > 0 then out:insert(pandoc.Str(' / ')) end
      out:extend(inl)
    end
  end
  -- a line break inside a cell would end the row
  return out:walk({
    LineBreak = function() return pandoc.Str(' / ') end,
    SoftBreak = function() return pandoc.Space() end,
  })
end

local function empty_cell()
  return pandoc.Cell({})
end

--- rows with every merged cell spread out and every cell one line
local function flatten_rows(rows, ncols, pending)
  for _, row in ipairs(rows) do
    local cells = {}
    local col = 1
    local function fill_pending()
      while pending[col] and pending[col] > 0 do
        pending[col] = pending[col] - 1
        table.insert(cells, empty_cell())
        col = col + 1
      end
    end
    for _, cell in ipairs(row.cells) do
      fill_pending()
      local span, rspan = cell.col_span or 1, cell.row_span or 1
      local c = pandoc.Cell({ pandoc.Plain(one_line(cell.contents)) }, cell.alignment)
      table.insert(cells, c)
      if rspan > 1 then pending[col] = rspan - 1 end
      col = col + 1
      for _ = 2, span do
        if rspan > 1 then pending[col] = rspan - 1 end
        table.insert(cells, empty_cell())
        col = col + 1
      end
    end
    fill_pending()
    while #cells < ncols do table.insert(cells, empty_cell()) end
    row.cells = cells
  end
  return rows
end

local in_sheet = false

local WHOLE = '^(%-?%d+)%.0$'

local function Table(t)
  local ncols = #t.colspecs
  for i, spec in ipairs(t.colspecs) do t.colspecs[i] = { spec[1], pandoc.ColWidthDefault } end
  local pending = {}
  t.head.rows = flatten_rows(t.head.rows, ncols, pending)
  for _, body in ipairs(t.bodies) do
    body.head = flatten_rows(body.head, ncols, pending)
    body.body = flatten_rows(body.body, ncols, pending)
  end
  t.foot.rows = flatten_rows(t.foot.rows, ncols, pending)
  if in_sheet then
    t = t:walk({ Str = function(s)
      local whole = s.text:match(WHOLE)
      if whole then return pandoc.Str(whole) end
    end })
  end
  local caption = t.caption and t.caption.long and stringify(t.caption.long) or ''
  t.caption = pandoc.Caption()
  if caption ~= '' then return { pandoc.Para({ pandoc.Strong({ pandoc.Str(caption) }) }), t } end
  return t
end

local function Image(img)
  local alt = plain_text(img.caption)
  if alt == '' and img.title and img.title ~= '' and not img.title:match('^Picture %d+$') then alt = img.title end
  if alt ~= '' then return pandoc.Emph({ pandoc.Str('(image, not read: ' .. alt .. ')') }) end
  return pandoc.Emph({ pandoc.Str('(image, not read)') })
end

local function Header(h)
  local slide = h.identifier:match('^slide%-(%d+)$')
  local sheet = h.identifier:match('^sheet%-(%d+)$')
  local label, n = nil, slide or sheet
  if slide then label = 'Slide ' .. slide elseif sheet then label = 'Sheet ' .. sheet end
  if not label then return nil end
  in_sheet = sheet ~= nil
  local title = plain_text(h.content)
  h.attributes = {}
  if title == '' or title == label then
    h.content = pandoc.Inlines({ pandoc.Str(label) })
  else
    local content = pandoc.Inlines({ pandoc.Str(label .. ':'), pandoc.Space() })
    content:extend(h.content)
    h.content = content
  end
  return h
end

local function Div(d)
  if d.classes:includes('notes') then
    local blocks = pandoc.Blocks({ pandoc.Para({ pandoc.Strong({ pandoc.Str('Speaker notes:') }) }) })
    blocks:extend(d.content)
    return pandoc.BlockQuote(blocks)
  end
  return nil
end

local DROP_INLINE = function() return {} end
local DROP_BLOCK = function() return {} end

--- the title block a Word file keeps as metadata, back at the top
local function title_block(meta)
  local blocks = pandoc.Blocks({})
  if meta.title then blocks:insert(pandoc.Header(1, pandoc.Inlines({ pandoc.Str(stringify(meta.title)) }))) end
  for _, key in ipairs({ 'subtitle', 'author', 'date' }) do
    local v = meta[key]
    if v then
      local text
      if type(v) == 'table' and v[1] ~= nil and pandoc.utils.type(v) == 'List' then
        local parts = {}
        for _, x in ipairs(v) do table.insert(parts, stringify(x)) end
        text = table.concat(parts, ', ')
      else
        text = stringify(v)
      end
      if text ~= '' then blocks:insert(pandoc.Para({ pandoc.Str(text) })) end
    end
  end
  return blocks
end

function Pandoc(doc)
  -- walk block by block, in order, so a table knows whether it is on a sheet
  local out = pandoc.Blocks(title_block(doc.meta))
  for _, b in ipairs(doc.blocks) do
    if b.t == 'Header' then b = Header(b) or b end
    local walked = pandoc.Blocks({ b }):walk({
      Image = Image,
      RawInline = DROP_INLINE,
      RawBlock = DROP_BLOCK,
      Div = Div,
    })
    walked = walked:walk({ Table = Table })
    out:extend(walked)
  end
  doc.blocks = out
  return doc
end
