import type {
  ContextExtractionResult,
  PhraseCandidate,
  WordContext,
  WordTapMessage,
} from './types';
import { generatePhraseCandidateRanges } from './phraseCandidateGenerator.ts';

const WORD_PATTERN = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*/gu;
const MAX_PARAGRAPH_LENGTH = 20_000;
const ABBREVIATIONS = new Set([
  'dr',
  'mr',
  'mrs',
  'ms',
  'mx',
  'prof',
  'rev',
  'hon',
  'st',
  'sr',
  'jr',
  'capt',
  'col',
  'gen',
  'lt',
  'cmdr',
  'maj',
  'sgt',
  'etc',
]);
const SENTENCE_CLOSERS = new Set(['"', "'", '’', '”', '»', ')', ']', '}']);

type SentenceSegment = {
  start: number;
  end: number;
  terminated: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function findWordAtOffset(text: string, offset: number): string | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) return null;

  WORD_PATTERN.lastIndex = 0;
  let match = WORD_PATTERN.exec(text);
  while (match) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) return match[0];
    match = WORD_PATTERN.exec(text);
  }
  return null;
}

export function parseWordTapMessage(value: unknown): WordTapMessage | null {
  if (!isRecord(value) || value.type !== 'lingua.wordTap') return null;

  const { word, paragraphText, wordOffset, chapterHref, cfi } = value;
  if (
    typeof word !== 'string'
    || !/^[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*$/u.test(word)
    || typeof paragraphText !== 'string'
    || paragraphText.length === 0
    || paragraphText.length > MAX_PARAGRAPH_LENGTH
    || typeof wordOffset !== 'number'
    || !Number.isInteger(wordOffset)
    || wordOffset < 0
    || wordOffset > paragraphText.length
    || findWordAtOffset(paragraphText, wordOffset) !== word
    || typeof chapterHref !== 'string'
    || chapterHref.length === 0
    || chapterHref.length > 2_048
    || typeof cfi !== 'string'
    || cfi.length === 0
    || cfi.length > 2_048
  ) {
    return null;
  }

  let candidates: PhraseCandidate[] | undefined;
  if (Array.isArray(value.candidates)) {
    const incoming = value.candidates;
    if (incoming.length > 35) return null;
    candidates = [];
    for (const candidate of incoming) {
      if (
        !isRecord(candidate)
        || typeof candidate.id !== 'string'
        || !/^C\d{5}_\d{5}$/.test(candidate.id)
        || typeof candidate.text !== 'string'
        || !candidate.text.trim()
        || candidate.text.length > 160
        || typeof candidate.cfi !== 'string'
        || !candidate.cfi
        || candidate.cfi.length > 2_048
      ) return null;
      candidates.push({ id: candidate.id, text: candidate.text, cfi: candidate.cfi });
    }
  }

  return {
    type: 'lingua.wordTap',
    word,
    paragraphText,
    wordOffset,
    chapterHref,
    cfi,
    ...(candidates ? { candidates } : {}),
  };
}

function isAbbreviation(text: string, punctuationIndex: number): boolean {
  const before = text.slice(0, punctuationIndex);
  const token = before.match(/(?:^|\s)([A-Za-z](?:\.?[A-Za-z])*)$/)?.[1];
  if (!token) return false;

  const normalized = token.toLowerCase().replace(/\.$/, '');
  if (ABBREVIATIONS.has(normalized)) return true;
  if (/^(?:[A-Za-z]\.)+[A-Za-z]$/.test(token)) return true;

  return token.length === 1 && /^[A-Z]$/.test(token);
}

function isDecimalPoint(text: string, index: number): boolean {
  return /\d/.test(text[index - 1] ?? '') && /\d/.test(text[index + 1] ?? '');
}

function isSpeechAttribution(text: string, afterPunctuation: number): boolean {
  const rest = text.slice(afterPunctuation).trimStart();
  return /^(?:(?:he|she|they|i|we|you)\s+)?[A-Za-z][A-Za-z'-]*\s+(?:said|asked|replied|answered|whispered|cried|shouted|murmured|added|remarked)\b/.test(rest);
}

function splitSentences(text: string): SentenceSegment[] {
  const segments: SentenceSegment[] = [];
  let sentenceStart = 0;
  let index = 0;

  while (index < text.length) {
    const punctuation = text[index];
    if (punctuation !== '.' && punctuation !== '?' && punctuation !== '!') {
      index += 1;
      continue;
    }

    if (punctuation === '.' && isDecimalPoint(text, index)) {
      index += 1;
      continue;
    }

    if (punctuation === '.' && isAbbreviation(text, index)) {
      index += 1;
      continue;
    }

    let end = index + 1;
    while (text[end] === '.' || text[end] === '?' || text[end] === '!') end += 1;
    while (SENTENCE_CLOSERS.has(text[end] ?? '')) end += 1;

    if (end < text.length && !/\s/.test(text[end] ?? '')) {
      index = end;
      continue;
    }
    if ((punctuation === '?' || punctuation === '!') && isSpeechAttribution(text, end)) {
      index = end;
      continue;
    }

    if (text.slice(sentenceStart, end).trim()) {
      segments.push({ start: sentenceStart, end, terminated: true });
    }
    sentenceStart = end;
    while (/\s/.test(text[sentenceStart] ?? '')) sentenceStart += 1;
    index = sentenceStart;
  }

  if (text.slice(sentenceStart).trim()) {
    segments.push({ start: sentenceStart, end: text.length, terminated: false });
  }

  return segments;
}

function segmentText(text: string, segment: SentenceSegment): string {
  return text.slice(segment.start, segment.end).trim();
}

export function extractWordContext(
  message: WordTapMessage,
  bookId: string,
): ContextExtractionResult {
  if (!bookId.trim()) {
    return { word: message.word, status: 'unavailable', context: null };
  }

  const paragraph = message.paragraphText.trim();
  if (!paragraph || findWordAtOffset(message.paragraphText, message.wordOffset) !== message.word) {
    return { word: message.word, status: 'unavailable', context: null };
  }

  const segments = splitSentences(message.paragraphText);
  const activeIndex = segments.findIndex(
    (segment) => message.wordOffset >= segment.start && message.wordOffset <= segment.end,
  );
  if (activeIndex < 0) return { word: message.word, status: 'unavailable', context: null };

  const activeSegment = segments[activeIndex];
  const sentence = segmentText(message.paragraphText, activeSegment);
  if (!sentence) return { word: message.word, status: 'unavailable', context: null };

  const sentenceLeadingWhitespace = message.paragraphText
    .slice(activeSegment.start, activeSegment.end)
    .search(/\S/);
  const sentenceOffset = message.wordOffset - activeSegment.start - sentenceLeadingWhitespace;
  const generatedRanges = generatePhraseCandidateRanges(
    sentence,
    message.word,
    sentenceOffset,
    undefined,
    activeSegment.start + sentenceLeadingWhitespace,
  );
  const candidateRanges: PhraseCandidate[] = [];
  for (const range of generatedRanges) {
    const candidate = message.candidates?.find((item) =>
      item.id === range.id && item.text === range.text);
    if (candidate) candidateRanges.push(candidate);
  }
  if (!candidateRanges.some((candidate) => candidate.text === message.word)) {
    candidateRanges.unshift({ id: 'C01', text: message.word, cfi: message.cfi });
  }

  const context: WordContext = {
    word: message.word,
    sentence,
    candidates: candidateRanges,
    previousSentence: activeIndex > 0
      ? segmentText(message.paragraphText, segments[activeIndex - 1])
      : undefined,
    nextSentence: activeIndex < segments.length - 1
      ? segmentText(message.paragraphText, segments[activeIndex + 1])
      : undefined,
    bookId,
    chapterHref: message.chapterHref,
    cfi: message.cfi,
  };

  if (!activeSegment.terminated) {
    context.paragraphContext = paragraph;
    return { word: message.word, status: 'paragraph-fallback', context };
  }
  return { word: message.word, status: 'ready', context };
}

export function createWordContextFromMessage(
  value: unknown,
  bookId: string,
): ContextExtractionResult | null {
  const message = parseWordTapMessage(value);
  return message ? extractWordContext(message, bookId) : null;
}
