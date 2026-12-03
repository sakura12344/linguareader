export function createPhraseHighlightScript(cfi: string, text: string): string {
  return `;(function () {
    try {
      if (typeof rendition === 'undefined' || !rendition.annotations) return true;
      var previousCfi = window.__linguaPhraseHighlightCfi;
      if (previousCfi) rendition.annotations.remove('highlight', previousCfi);
      rendition.annotations.add(
        'highlight',
        ${JSON.stringify(cfi)},
        {},
        function () {},
        undefined,
        { fill: '#E8B94F', 'fill-opacity': '0.42' },
        ${JSON.stringify(text)}
      );
      window.__linguaPhraseHighlightCfi = ${JSON.stringify(cfi)};
    } catch (error) {
      console.error('[LinguaReader] phrase highlight failed', error);
    }
    return true;
  })();`;
}

export const CLEAR_PHRASE_HIGHLIGHT_SCRIPT = `;(function () {
  try {
    if (typeof rendition === 'undefined' || !rendition.annotations) return true;
    var cfi = window.__linguaPhraseHighlightCfi;
    if (cfi) rendition.annotations.remove('highlight', cfi);
    window.__linguaPhraseHighlightCfi = null;
  } catch (error) {
    console.error('[LinguaReader] phrase highlight cleanup failed', error);
  }
  return true;
})();`;
