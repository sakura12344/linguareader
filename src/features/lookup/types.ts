export type WordContext = {
  word: string;
  sentence: string;
  candidates?: PhraseCandidate[];
  previousSentence?: string;
  nextSentence?: string;
  paragraphContext?: string;
  bookId: string;
  chapterHref: string;
  cfi: string;
};

export type PhraseCandidate = {
  id: string;
  text: string;
  cfi: string;
};

export type PhraseCandidateRange = {
  id: string;
  text: string;
  start: number;
  end: number;
};

export type WordTapMessage = {
  type: 'lingua.wordTap';
  word: string;
  paragraphText: string;
  wordOffset: number;
  chapterHref: string;
  cfi: string;
  candidates?: PhraseCandidate[];
};

export type ContextExtractionStatus = 'ready' | 'paragraph-fallback' | 'unavailable';

export type ContextExtractionResult = {
  word: string;
  status: ContextExtractionStatus;
  context: WordContext | null;
};
