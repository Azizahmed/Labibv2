/**
 * What an agent reads to answer from its files: with the three tools, against reading whole files (the owner's
 * condition 5, 2026-12-08). Three realistic tasks over sample documents built here (an Arabic and English budget
 * workbook, a long Arabic Word policy, a long English handbook), each run through the real host and the bridge's own
 * tool output, so the text counted is exactly what the agent would get back.
 *
 *   pnpm -C labib/packages/knowledge exec tsx bench/measure.ts
 *   KNOWLEDGE_BENCH_TOKENIZER=<path to gpt-tokenizer's encoding module> … (counts with a real BPE instead of the estimate)
 *
 * The documents are synthetic (no one's data); the numbers go in the report, not in a test.
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// labib-doc's own ZIP writer, to make the Word and Excel files
import { writeZip } from '../../doc-output/src/zip.mjs';
import { runKnowledgeTool } from '../src/bridge';
import { createKnowledgeHost, type StoredFile } from '../src/host';
import { estimateTokens } from '../src/normalize';
import { extractFile } from '../src/extract';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---- documents ------------------------------------------------------------------------------------------------------

function docx(paras: { style?: string; text: string }[]): Buffer {
  const body = paras.map((p) => `<w:p>${p.style ? `<w:pPr><w:pStyle w:val="${p.style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${esc(p.text)}</w:t></w:r></w:p>`).join('');
  const styles = `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${[1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/></w:style>`).join('')}</w:styles>`;
  return writeZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`],
    ['word/styles.xml', styles],
  ]);
}

function xlsx(sheets: { name: string; rows: (string | number)[][] }[]): Buffer {
  const col = (i: number) => String.fromCharCode(65 + i);
  const sheetXml = (rows: (string | number)[][]) => `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => typeof v === 'number' ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return writeZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)] as [string, string]),
  ]);
}

const BRANCHES = ['الرياض', 'جدة', 'الدمام', 'مكة المكرمة', 'المدينة المنورة', 'أبها', 'تبوك', 'حائل', 'القصيم', 'جازان', 'نجران', 'الطائف'];
const ITEMS = ['الرواتب', 'التدريب', 'التسويق', 'الإيجار', 'الصيانة', 'السفر', 'التقنية', 'الاستشارات', 'المرافق', 'الأمن', 'التأمين', 'الضيافة', 'النقل', 'المكتبية', 'الاتصالات'];
const EN_ITEMS = ['Salaries', 'Training', 'Marketing', 'Rent', 'Maintenance', 'Travel', 'Technology', 'Consulting', 'Utilities', 'Security', 'Insurance', 'Hospitality', 'Transport', 'Office supplies', 'Telecoms'];

function budgetWorkbook(): Buffer {
  const rows = (year: number) => {
    const out: (string | number)[][] = [['الفرع / Branch', 'البند / Item', 'الميزانية المعتمدة (ريال)', 'المصروف الفعلي (ريال)', 'نسبة الصرف', 'ملاحظات']];
    BRANCHES.forEach((b, bi) => ITEMS.forEach((it, ii) => {
      const budget = 50_000 + ((bi * 37 + ii * 91 + year) % 97) * 12_500;
      const spent = Math.round(budget * (0.55 + (((bi + ii + year) % 40) / 100)));
      out.push([b, `${it} / ${EN_ITEMS[ii]}`, budget, spent, `${Math.round((spent / budget) * 100)}%`, ii % 4 === 0 ? 'يُراجع في الربع القادم' : '']);
    }));
    return out;
  };
  return xlsx([{ name: 'ميزانية 2024', rows: rows(2024) }, { name: 'ميزانية 2025', rows: rows(2025) }, { name: 'ميزانية 2026', rows: rows(2026) }]);
}

const POLICY_TOPICS = ['الإجازة السنوية', 'الإجازة المرضية', 'إجازة الأمومة', 'العمل عن بعد', 'ساعات العمل', 'العمل الإضافي', 'الانتداب والسفر', 'التدريب والتطوير', 'تقييم الأداء', 'الترقيات', 'المكافآت', 'السلوك المهني', 'تضارب المصالح', 'سرية المعلومات', 'استخدام الأجهزة', 'الصحة والسلامة', 'الشكاوى والتظلمات', 'الجزاءات', 'إنهاء الخدمة', 'مكافأة نهاية الخدمة', 'التأمين الطبي', 'بدل السكن', 'بدل النقل', 'الاستقالة', 'التوظيف'];

function policyDoc(): Buffer {
  const paras: { style?: string; text: string }[] = [{ style: 'Heading1', text: 'دليل سياسات الموارد البشرية' }];
  POLICY_TOPICS.forEach((topic, ti) => {
    paras.push({ style: 'Heading2', text: `${ti + 1}. سياسة ${topic}` });
    for (const [si, sub] of ['الغرض والنطاق', 'الأحكام', 'الإجراءات', 'الاستثناءات'].entries()) {
      paras.push({ style: 'Heading3', text: `${ti + 1}.${si + 1} ${sub}` });
      for (let k = 0; k < 4; k++) {
        const days = topic === 'الإجازة المرضية' && sub === 'الأحكام' && k === 1
          ? 'يستحق الموظف إجازة مرضية بأجر كامل مدتها ثلاثون يوماً في السنة، تليها ستون يوماً بثلاثة أرباع الأجر، ثم ثلاثون يوماً دون أجر، بشرط تقديم تقرير طبي معتمد خلال ثلاثة أيام عمل.'
          : `تنظم هذه المادة ${sub} الخاصة بـ${topic} في الجهة، وتسري على جميع الموظفين السعوديين وغير السعوديين المعينين على الوظائف الدائمة والمؤقتة، ويلتزم المدير المباشر بتطبيقها وفق الصلاحيات المعتمدة في مصفوفة الصلاحيات، مع مراعاة ما يرد في نظام العمل ولائحته التنفيذية والتعاميم الصادرة من الوزارة (البند ${ti + 1}.${si + 1}.${k + 1}).`;
        paras.push({ text: days });
      }
    }
  });
  return docx(paras);
}

const HANDBOOK = ['Purpose', 'Working hours', 'Remote work', 'Travel', 'Expenses', 'Procurement', 'Information security', 'Data protection', 'Code of conduct', 'Conflicts of interest', 'Gifts and hospitality', 'Performance reviews', 'Learning and development', 'Health and safety', 'Equipment', 'Communications', 'Social media', 'Complaints', 'Disciplinary process', 'Leaving the company'];

function handbookDoc(): Buffer {
  const paras: { style?: string; text: string }[] = [{ style: 'Heading1', text: 'Employee Handbook' }];
  HANDBOOK.forEach((topic, ti) => {
    paras.push({ style: 'Heading2', text: `${ti + 1}. ${topic}` });
    const special: Record<string, string[]> = {
      'Remote work': ['Employees may work remotely up to two days a week with their manager\'s approval.', 'Remote work is not available during the first three months of employment or for roles that require presence on site.', 'The company provides a laptop and a monthly internet allowance of SAR 200 for approved remote workers.'],
      Travel: ['Business travel must be approved in advance by the department head.', 'Flights under six hours are booked in economy class; longer flights may be booked in business class.', 'The daily allowance for domestic travel is SAR 450 and for international travel SAR 900.'],
    };
    for (let k = 0; k < 10; k++) {
      paras.push({ text: special[topic]?.[k] ?? `This section explains how ${topic.toLowerCase()} works across all departments and offices, what managers and employees are each responsible for, and where to find the forms and contacts they need (section ${ti + 1}.${k + 1}). Exceptions are approved in writing by Human Resources.` });
    }
  });
  return docx(paras);
}

// ---- counting -------------------------------------------------------------------------------------------------------

type Counter = (s: string) => number;
async function counter(): Promise<{ name: string; count: Counter }> {
  const path = process.env.KNOWLEDGE_BENCH_TOKENIZER;
  if (!path) return { name: 'estimate (Arabic 2.5, other 4 characters a token)', count: estimateTokens };
  const mod = await import(path) as { encode: (s: string) => number[] };
  return { name: `BPE (${path.split('/').slice(-3).join('/')})`, count: (s) => mod.encode(s).length };
}

// ---- the tasks ------------------------------------------------------------------------------------------------------

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-bench-'));
  const files = new Map<string, StoredFile>();
  const put = (id: string, name: string, buf: Buffer) => {
    const sha256 = createHash('sha256').update(buf).digest('hex');
    mkdirSync(join(dir, 'files', '_blobs'), { recursive: true });
    writeFileSync(join(dir, 'files', '_blobs', sha256), buf);
    mkdirSync(join(dir, 'files', id), { recursive: true });
    const storedPath = join(dir, 'files', id, name);
    writeFileSync(storedPath, buf);
    files.set(id, { id, name, mimeType: 'application/octet-stream', size: buf.length, storedPath, sha256 });
    return storedPath;
  };
  const docs = {
    file_budget: put('file_budget', 'الميزانية التشغيلية 2024-2026.xlsx', budgetWorkbook()),
    file_policy: put('file_policy', 'دليل سياسات الموارد البشرية.docx', policyDoc()),
    file_handbook: put('file_handbook', 'Employee Handbook.docx', handbookDoc()),
  };
  const host = createKnowledgeHost({
    paths: { dataDir: dir, filesDir: join(dir, 'files') }, bus: { emit: () => {} }, log: { warn: console.warn },
    s: { files: { record: (id) => files.get(id) }, bots: { get: (id) => ({ id }) } },
  }, { fail: (c, m) => new Error(`${c}: ${m}`), extractor: 'desktop' });
  await host.add({ botId: 'bot', fileIds: Object.keys(docs) });
  await host.idle();
  const call = async (method: string, params: Record<string, unknown>) => {
    if (method === 'agent.knowledge.search') return host.search('bot', params as never);
    if (method === 'agent.knowledge.outline') return host.outline('bot', params as never);
    return host.read('bot', params as never);
  };
  const { name: how, count } = await counter();
  const whole: Record<string, string> = {};
  for (const [id, path] of Object.entries(docs)) whole[id] = (await extractFile(path, files.get(id)!.name, { extractor: 'desktop' })).text;

  type Step = { tool: 'file_search' | 'file_outline' | 'file_read_section'; args: Record<string, unknown> };
  const tasks: { name: string; files: string[]; steps: (prev: string[]) => Step | null; check: RegExp }[] = [
    {
      name: '1. A figure in a budget sheet: the approved training budget of the Jeddah branch for 2025',
      files: ['file_budget'],
      check: /جدة \| التدريب \/ Training \| \d+/,
      steps: (prev) => {
        if (prev.length === 0) return { tool: 'file_search', args: { query: 'ميزانية التدريب جدة 2025', limit: 3 } };
        if (prev.length === 1) {
          // the agent reads the lines of the hit in the 2025 sheet
          const m = /file_budget · .* › Sheet 2: ميزانية 2025 · lines (\d+)-(\d+)/.exec(prev[0]!);
          return m ? { tool: 'file_read_section', args: { file_id: 'file_budget', start_line: Number(m[1]), end_line: Number(m[2]) } } : null;
        }
        return null;
      },
    },
    {
      name: '2. A policy question from a long Word file: how long is sick leave on full pay',
      files: ['file_policy'],
      check: /ثلاثون يوماً/,
      steps: (prev) => {
        if (prev.length === 0) return { tool: 'file_search', args: { query: 'الإجازة المرضية بأجر كامل', limit: 3 } };
        if (prev.length === 1) {
          const m = /lines (\d+)-(\d+)/.exec(prev[0]!);
          return m ? { tool: 'file_read_section', args: { file_id: 'file_policy', start_line: Number(m[1]), end_line: Number(m[2]) } } : null;
        }
        return null;
      },
    },
    {
      name: '3. Compare two sections: Remote work against Travel in the English handbook',
      files: ['file_handbook'],
      check: /two days a week[\s\S]*economy class/,
      steps: (prev) => {
        if (prev.length === 0) return { tool: 'file_outline', args: { file_id: 'file_handbook' } };
        const line = (t: string) => new RegExp(`- \\d+\\. ${t} · lines (\\d+)-(\\d+)`).exec(prev[0]!);
        if (prev.length === 1) { const m = line('Remote work')!; return { tool: 'file_read_section', args: { file_id: 'file_handbook', start_line: Number(m[1]), end_line: Number(m[2]) } }; }
        if (prev.length === 2) { const m = line('Travel')!; return { tool: 'file_read_section', args: { file_id: 'file_handbook', start_line: Number(m[1]), end_line: Number(m[2]) } }; }
        return null;
      },
    },
  ];

  const preface = host.preface('bot') ?? '';
  const rows: string[] = [];
  let sumTools = 0;
  let sumWhole = 0;
  for (const t of tasks) {
    const outs: string[] = [];
    let calls = '';
    for (let s = t.steps(outs); s; s = t.steps(outs)) {
      const out = await runKnowledgeTool(s.tool, { limit: 5, ...s.args }, call as never);
      calls += JSON.stringify({ name: s.tool, input: s.args });
      outs.push(out);
    }
    const withTools = count(outs.join('\n')) + count(calls);
    const wholeTokens = t.files.reduce((n, f) => n + count(whole[f]!), 0);
    const answered = t.check.test(outs.join('\n'));
    sumTools += withTools;
    sumWhole += wholeTokens;
    rows.push(`| ${t.name} | ${outs.length} | ${withTools.toLocaleString('en')} | ${wholeTokens.toLocaleString('en')} | ${(wholeTokens / withTools).toFixed(1)}× | ${answered ? 'yes' : 'NO'} |`);
  }
  console.log(`Counted with: ${how}`);
  console.log(`Documents: ${Object.entries(whole).map(([id, t]) => `${files.get(id)!.name} (${t.split('\n').length} lines, ${count(t).toLocaleString('en')} tokens whole)`).join('; ')}`);
  console.log('');
  console.log('| task | tool calls | tokens read with the tools | tokens reading the whole file | saving | answer in what was read |');
  console.log('|---|---|---|---|---|---|');
  for (const r of rows) console.log(r);
  console.log(`| all three | | ${sumTools.toLocaleString('en')} | ${sumWhole.toLocaleString('en')} | ${(sumWhole / sumTools).toFixed(1)}× | |`);
  console.log('');
  console.log(`Fixed cost per new chat: the list of reference files, ${count(preface)} tokens; the three tools' descriptions and inputs are sent with every request (counted separately in the report).`);
  host.stop();
}

void main();
