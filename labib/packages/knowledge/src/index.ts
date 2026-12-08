/** An agent's reference files: the pure parts (words, pieces, tool table). The core side is `./host`, the bridge's `./bridge`. */
export { foldText, arabicForms, stemArabic, words, indexForm, queryTerms, ftsQuery, estimateTokens } from './normalize';
export { chunkText, headerAbove, splitLines, CHUNK_TOKENS, type Chunk, type Chunked, type Counts, type OutlineItem, type TextKind } from './chunk';
export { KNOWLEDGE_TOOLS, KNOWLEDGE_TOOL_NAMES, type KnowledgeToolName } from './spec';
