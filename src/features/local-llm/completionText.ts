function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getCompletionText(result: unknown): string {
  if (!isRecord(result)) {
    throw new Error('The local model returned no completion result.');
  }

  const content = typeof result.content === 'string' ? result.content.trim() : '';
  if (content) return content;

  const text = typeof result.text === 'string' ? result.text.trim() : '';
  if (text) return text;

  throw new Error('The local model returned no text for the word definition.');
}
