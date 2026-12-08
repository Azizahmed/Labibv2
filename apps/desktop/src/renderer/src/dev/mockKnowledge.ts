// LABIB: an agent's reference files (labib/packages/knowledge) in the preview: Appu has five, one of each state the Files
// panel shows (searchable and pinned, searchable, being read, image-only, too large); a file added from the panel is read
// for a moment, then searchable (a PDF stays not searchable, as on the desktop). `?knowledge=empty` starts with none.
// The agent's own tools answer from a tiny made-up index, so a mock chat can show a search.
import { KNOWLEDGE_LIMITS, type FileAttachment, type KnowledgeFile } from '@appubot/protocol';
import { GatewayError } from '../lib/gateway';
import { IDS } from './mockIds';

const DAY = 86_400_000;
const OK = { ok: true as const };

function seed(now: number): Map<string, KnowledgeFile[]> {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('knowledge') === 'empty') return new Map();
  const at = (days: number) => now - days * DAY;
  return new Map([[IDS.appu, [
    { fileId: 'kf_policy', name: 'سياسة الموارد البشرية 2025.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 412_000, addedAt: at(9), reference: true, pinned: true, status: 'ready', counts: { headings: 64, lines: 1051 } },
    { fileId: 'kf_budget', name: 'Budget 2025.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 88_000, addedAt: at(2), reference: true, pinned: false, status: 'ready', counts: { sheets: 3, lines: 554 } },
    { fileId: 'kf_deck', name: 'Q3 review.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', size: 2_400_000, addedAt: at(0.01), reference: true, pinned: false, status: 'indexing' },
    { fileId: 'kf_scan', name: 'عقد الإيجار (مسح ضوئي).pdf', mimeType: 'application/pdf', size: 3_100_000, addedAt: at(5), reference: true, pinned: false, status: 'image_only', counts: { pages: 6 } },
    { fileId: 'kf_video', name: 'Onboarding recording.mp4', mimeType: 'video/mp4', size: 180_000_000, addedAt: at(12), reference: true, pinned: false, status: 'too_large' },
  ] satisfies KnowledgeFile[]]]);
}

export function createKnowledgeHandlers(g: { files: FileAttachment[]; emit: (name: 'knowledge.changed', p: { at: number; botId: string }) => void }) {
  const books = seed(Date.now());
  const of = (botId: string) => { let l = books.get(botId); if (!l) books.set(botId, (l = [])); return l; };
  const sorted = (l: KnowledgeFile[]) => [...l].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.addedAt - a.addedAt).map((x) => ({ ...x }));
  const changed = (botId: string) => g.emit('knowledge.changed', { at: Date.now(), botId });
  const find = (botId: string, fileId: string) => {
    const f = of(botId).find((x) => x.fileId === fileId);
    if (!f) throw new GatewayError('not_found', `No reference file ${fileId}.`);
    return f;
  };
  return {
    'knowledge.list': (p: { botId: string }) => ({ items: sorted(of(p.botId)) }),
    'knowledge.add': (p: { botId: string; fileIds: string[] }) => {
      const l = of(p.botId);
      if (l.length + p.fileIds.length > KNOWLEDGE_LIMITS.filesPerAgent) throw new GatewayError('limit', `An agent keeps at most ${KNOWLEDGE_LIMITS.filesPerAgent} reference files.`);
      for (const id of p.fileIds) {
        const rec = g.files.find((x) => x.id === id);
        if (!rec) throw new GatewayError('not_found', `No file ${id}.`);
        const had = l.find((x) => x.fileId === id);
        if (had) { had.reference = true; continue; }
        const big = rec.size > KNOWLEDGE_LIMITS.fileBytesMax;
        const item: KnowledgeFile = { fileId: id, name: rec.name, mimeType: rec.mimeType, size: rec.size, addedAt: Date.now(), reference: true, pinned: false, status: big ? 'too_large' : 'indexing' };
        l.push(item);
        if (!big) setTimeout(() => { item.status = /\.pdf$/i.test(rec.name) ? 'unsupported' : 'ready'; if (item.status === 'ready') item.counts = { headings: 12, lines: 240 }; changed(p.botId); }, 1500);
      }
      changed(p.botId);
      return { items: sorted(l) };
    },
    'knowledge.pin': (p: { botId: string; fileId: string; pinned: boolean }) => { find(p.botId, p.fileId).pinned = p.pinned; changed(p.botId); return OK; },
    'knowledge.remove': (p: { botId: string; fileId: string }) => {
      const l = of(p.botId);
      const i = l.findIndex((x) => x.fileId === p.fileId);
      if (i < 0) throw new GatewayError('not_found', `No reference file ${p.fileId}.`);
      l.splice(i, 1);
      changed(p.botId);
      return OK;
    },
    'knowledge.reindex': (p: { botId: string; fileId?: string }) => { changed(p.botId); return OK; },
    // the agent's tools: the preview has no agent of its own, so they answer from the budget sheet only
    'agent.knowledge.search': () => ({
      hits: [{ fileId: 'kf_budget', name: 'Budget 2025.xlsx', heading: 'Sheet 2: Training', startLine: 212, endLine: 230, snippet: '| Jeddah | Leadership programme | 2025 | 184,500 SAR |' }],
      indexing: 1,
    }),
    'agent.knowledge.outline': (p: { fileId: string }) => ({
      fileId: p.fileId, name: 'Budget 2025.xlsx', status: 'ready' as const, lines: 554,
      items: [
        { kind: 'sheet' as const, level: 1, title: 'Sheet 1: Summary', startLine: 1, endLine: 40 },
        { kind: 'sheet' as const, level: 1, title: 'Sheet 2: Training', startLine: 41, endLine: 300 },
        { kind: 'sheet' as const, level: 1, title: 'Sheet 3: Travel', startLine: 301, endLine: 554 },
      ],
    }),
    'agent.knowledge.read': (p: { fileId: string; startLine: number; endLine: number }) => ({
      fileId: p.fileId, name: 'Budget 2025.xlsx', startLine: p.startLine, endLine: p.startLine, lines: 554,
      text: '| Jeddah | Leadership programme | 2025 | 184,500 SAR |', header: '| City | Programme | Year | Amount |', cut: false,
    }),
  };
}
