--[[
labib-html.lua: Labib's web-page filter for Weavon (Pandoc's Lua filter API), used by `labib-doc <file.md> --to html`
after the direction filter (labib-direction.lua).

The page labib-doc makes is one file that fetches nothing: Weavon embeds local pictures in it (--embed-resources). This
filter deals with the pictures it cannot embed:
  * a picture on the web (http, https, or //) is left out, and the note "(image left out: <alt>)" stands in its place;
  * a local picture that is not there is left out the same way, with "(image missing: <path>)".
A data: picture stays as it is. Each table is put in a `<div class="labib-table">` that scrolls sideways on its own when
the table is wider than a phone, so the page itself never does. It also gives the page a title, the first heading's
text, when the document has none, so the browser tab and a bookmark have a name.
]]

local stringify = pandoc.utils.stringify

local function note(text)
  return pandoc.Span({ pandoc.Str(text) }, pandoc.Attr('', { 'labib-note' }))
end

local function exists(path)
  local f = io.open(path, 'rb')
  if f then f:close() return true end
  return false
end

local function Image(img)
  local src = img.src
  local alt = stringify(img.caption)
  local label = alt ~= '' and alt or src
  if src:match('^[%a][%w+.-]*://') or src:match('^//') then
    return note('(image left out: ' .. label .. ')')
  end
  if src:match('^data:') then return nil end
  local path = src:gsub('%%20', ' ')
  if not exists(path) then return note('(image missing: ' .. src .. ')') end
  return nil
end

local function Table(t)
  return pandoc.Div({ t }, pandoc.Attr('', { 'labib-table' }))
end

function Pandoc(doc)
  doc = doc:walk({ Image = Image, Table = Table })
  if not doc.meta.title and not doc.meta.pagetitle then
    for _, b in ipairs(doc.blocks) do
      local found = nil
      pandoc.Blocks({ b }):walk({ Header = function(h) if not found then found = stringify(h.content) end end })
      if found and found ~= '' then
        doc.meta.pagetitle = found
        break
      end
    end
  end
  return doc
end
