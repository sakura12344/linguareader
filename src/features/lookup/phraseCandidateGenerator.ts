import type { PhraseCandidateRange } from './types';

const TOKEN_PATTERN = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*/gu;
const MAX_CANDIDATE_TOKENS = 5;

export function generatePhraseCandidateRanges(
  sentence: string,
  clickedWord: string,
  clickedOffset: number,
  maxTokens = MAX_CANDIDATE_TOKENS,
  sourceOffset = 0,
): PhraseCandidateRange[] {
  if (!Number.isInteger(clickedOffset) || clickedOffset < 0 || clickedOffset > sentence.length) {
    return [];
  }

  const tokens = [...sentence.matchAll(TOKEN_PATTERN)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
  const clickedIndex = tokens.findIndex((token) =>
    token.text === clickedWord
    && clickedOffset >= token.start
    && clickedOffset <= token.end);
  if (clickedIndex < 0) return [];

  const limit = Math.max(1, Math.min(MAX_CANDIDATE_TOKENS, Math.floor(maxTokens)));
  const ranges: PhraseCandidateRange[] = [];
  for (let length = 1; length <= limit; length += 1) {
    const earliestStart = Math.max(0, clickedIndex - length + 1);
    const latestStart = Math.min(clickedIndex, tokens.length - length);
    for (let startIndex = latestStart; startIndex >= earliestStart; startIndex -= 1) {
      const endIndex = startIndex + length - 1;
      const start = tokens[startIndex].start;
      const end = tokens[endIndex].end;
      const text = sentence.slice(start, end);
      if (/[.!?]/.test(text)) continue;
      if (/[;:]/.test(sentence.slice(tokens[startIndex].end, tokens[endIndex].start))) continue;
      ranges.push({
        id: `C${String(start + sourceOffset).padStart(5, '0')}_${String(end + sourceOffset).padStart(5, '0')}`,
        text,
        start,
        end,
      });
    }
  }
  return ranges;
}
