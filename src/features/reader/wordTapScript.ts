export const WORD_TAP_INJECTION_SCRIPT = `;(function () {
  try {
    var activeRendition = typeof rendition === 'undefined' ? null : rendition;
    if (!activeRendition || typeof activeRendition.getContents !== 'function') return true;

    var stateKey = '__linguaReaderWordTapState';
    var state = window[stateKey] || (window[stateKey] = {
      bindings: new WeakMap(),
      listenerRegistered: false
    });

    function findParagraph(document, node) {
      var element = node && node.nodeType === 1 ? node : node && node.parentElement;
      if (!element) return null;

      var paragraph = element.closest('p, li, blockquote, dd, dt, td, th, figcaption, h1, h2, h3, h4, h5, h6');
      if (paragraph) return paragraph;

      while (element && element !== document.body) {
        if (
          element.tagName === 'DIV'
          && !element.querySelector('p, li, blockquote, dd, dt, td, th, figcaption, h1, h2, h3, h4, h5, h6, div')
        ) return element;
        element = element.parentElement;
      }
      return null;
    }

    function makeCaretRange(document, x, y) {
      if (typeof document.caretRangeFromPoint === 'function') {
        return document.caretRangeFromPoint(x, y);
      }
      if (typeof document.caretPositionFromPoint === 'function') {
        var position = document.caretPositionFromPoint(x, y);
        if (!position) return null;
        var range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
        return range;
      }
      return null;
    }

    function getOffsetWithin(document, root, caretRange) {
      if (!caretRange || !root.contains(caretRange.startContainer)) return null;
      var range = document.createRange();
      range.selectNodeContents(root);
      try {
        range.setEnd(caretRange.startContainer, caretRange.startOffset);
      } catch (error) {
        return null;
      }
      return range.toString().length;
    }

    function createRangeForOffsets(document, root, start, end) {
      var walker = document.createTreeWalker(root, document.defaultView.NodeFilter.SHOW_TEXT);
      var absoluteOffset = 0;
      var startNode = null;
      var startOffset = 0;
      var endNode = null;
      var endOffset = 0;
      var textNode = walker.nextNode();

      while (textNode) {
        var length = (textNode.nodeValue || '').length;
        var nextOffset = absoluteOffset + length;
        if (!startNode && start >= absoluteOffset && start < nextOffset) {
          startNode = textNode;
          startOffset = start - absoluteOffset;
        }
        if (end > absoluteOffset && end <= nextOffset) {
          endNode = textNode;
          endOffset = end - absoluteOffset;
          break;
        }
        absoluteOffset = nextOffset;
        textNode = walker.nextNode();
      }

      if (!startNode || !endNode) return null;
      var range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      return range;
    }

    function findWord(paragraphText, offset) {
      var pattern = /[\\p{L}\\p{M}]+(?:['’][\\p{L}\\p{M}]+)*(?:-[\\p{L}\\p{M}]+(?:['’][\\p{L}\\p{M}]+)*)*/gu;
      var match = pattern.exec(paragraphText);
      while (match) {
        var start = match.index;
        var end = start + match[0].length;
        if (offset >= start && offset < end) {
          return { word: match[0], start: start, end: end };
        }
        match = pattern.exec(paragraphText);
      }
      return null;
    }

    function findWordAtPoint(document, paragraph, paragraphText, caretRange, x, y) {
      if (!caretRange || caretRange.startContainer.nodeType !== 3) return null;
      var offset = getOffsetWithin(document, paragraph, caretRange);
      if (offset === null) return null;

      var characterOffsets = [offset, offset - 1];
      for (var index = 0; index < characterOffsets.length; index += 1) {
        var characterOffset = characterOffsets[index];
        if (
          characterOffset < 0
          || characterOffset >= paragraphText.length
          || !/[\\p{L}\\p{M}]/u.test(paragraphText[characterOffset])
        ) continue;

        var characterRange = createRangeForOffsets(
          document,
          paragraph,
          characterOffset,
          characterOffset + 1
        );
        if (!characterRange) continue;

        var rects = characterRange.getClientRects();
        var pointHitsCharacter = false;
        for (var rectIndex = 0; rectIndex < rects.length; rectIndex += 1) {
          var rect = rects[rectIndex];
          if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) {
            pointHitsCharacter = true;
            break;
          }
        }
        if (!pointHitsCharacter) continue;

        var word = findWord(paragraphText, characterOffset);
        if (word) return { word: word, offset: characterOffset };
      }
      return null;
    }

    function createPhraseCandidates(document, paragraph, paragraphText, word) {
      var sentenceStart = 0;
      var sentenceEnd = paragraphText.length;
      for (var index = word.start - 1; index >= 0; index -= 1) {
        if (/[.!?]/.test(paragraphText[index])) {
          sentenceStart = index + 1;
          break;
        }
      }
      for (var endIndex = word.end; endIndex < paragraphText.length; endIndex += 1) {
        if (/[.!?]/.test(paragraphText[endIndex])) {
          sentenceEnd = endIndex;
          break;
        }
      }

      var sentence = paragraphText.slice(sentenceStart, sentenceEnd);
      var pattern = /[\\p{L}\\p{M}]+(?:['’][\\p{L}\\p{M}]+)*(?:-[\\p{L}\\p{M}]+(?:['’][\\p{L}\\p{M}]+)*)*/gu;
      var tokens = [];
      var match = pattern.exec(sentence);
      while (match) {
        tokens.push({ text: match[0], start: sentenceStart + match.index, end: sentenceStart + match.index + match[0].length });
        match = pattern.exec(sentence);
      }
      var clickedIndex = -1;
      for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
        if (tokens[tokenIndex].start === word.start && tokens[tokenIndex].end === word.end) {
          clickedIndex = tokenIndex;
          break;
        }
      }
      if (clickedIndex < 0) return [];

      var candidates = [];
      for (var length = 1; length <= 5; length += 1) {
        var earliestStart = Math.max(0, clickedIndex - length + 1);
        var latestStart = Math.min(clickedIndex, tokens.length - length);
        for (var startIndex = latestStart; startIndex >= earliestStart; startIndex -= 1) {
          var endTokenIndex = startIndex + length - 1;
          var start = tokens[startIndex].start;
          var end = tokens[endTokenIndex].end;
          var text = paragraphText.slice(start, end);
          if (/[.!?;]/.test(text) || /[;:]/.test(paragraphText.slice(tokens[startIndex].end, tokens[endTokenIndex].start))) continue;
          var range = createRangeForOffsets(document, paragraph, start, end);
          if (!range) continue;
          try {
            var cfi = state.bindings.get(document).contents.cfiFromRange(range);
            if (cfi) {
              var id = 'C' + String(start).padStart(5, '0') + '_' + String(end).padStart(5, '0');
              candidates.push({ id: id, text: text, cfi: cfi });
            }
          } catch (error) {
            continue;
          }
        }
      }
      return candidates;
    }

    function bindContents(contents, section) {
      if (!contents || !contents.document) return false;
      var document = contents.document;
      var chapterHref = section && section.href;
      if (!chapterHref && typeof activeRendition.currentLocation === 'function') {
        var currentLocation = activeRendition.currentLocation();
        chapterHref = currentLocation && currentLocation.start && currentLocation.start.href;
      }
      var existing = state.bindings.get(document);
      if (existing) {
        existing.contents = contents;
        existing.chapterHref = chapterHref || existing.chapterHref;
        return false;
      }

      var binding = {
        contents: contents,
        chapterHref: chapterHref || '',
        lastTouchAt: 0,
        lastTouchHandled: false,
        touchStart: null
      };
      state.bindings.set(document, binding);

      function handleTouchStart(event) {
        var touch = event.changedTouches && event.changedTouches[0];
        binding.touchStart = touch
          ? { x: touch.clientX, y: touch.clientY }
          : null;
      }

      function handleTouchCancel() {
        binding.touchStart = null;
        binding.lastTouchAt = Date.now();
        binding.lastTouchHandled = false;
      }

      function handleTap(event) {
        var touch = event.changedTouches && event.changedTouches[0];
        var x = touch ? touch.clientX : event.clientX;
        var y = touch ? touch.clientY : event.clientY;

        if (event.type === 'touchend') {
          var start = binding.touchStart;
          binding.touchStart = null;
          binding.lastTouchAt = Date.now();
          binding.lastTouchHandled = false;
          if (!touch || !start || Math.abs(x - start.x) > 12 || Math.abs(y - start.y) > 12) {
            return;
          }
        } else if (binding.lastTouchHandled && Date.now() - binding.lastTouchAt < 500) {
          binding.lastTouchHandled = false;
          event.preventDefault();
          event.stopPropagation();
          return;
        }

        var selection = document.getSelection && document.getSelection();
        if (selection && !selection.isCollapsed) return;

        var caretRange = makeCaretRange(document, x, y);
        if (!caretRange) return;

        var paragraph = findParagraph(document, caretRange.startContainer);
        if (!paragraph) return;

        var paragraphText = paragraph.textContent || '';
        var wordHit = findWordAtPoint(document, paragraph, paragraphText, caretRange, x, y);
        if (!wordHit) return;
        var selectedWord = wordHit.word;

        var wordRange = createRangeForOffsets(
          document,
          paragraph,
          selectedWord.start,
          selectedWord.end
        );
        if (!wordRange) return;

        var cfi;
        try {
          cfi = binding.contents.cfiFromRange(wordRange);
        } catch (error) {
          return;
        }
        if (!cfi || !window.ReactNativeWebView) return;
        var candidates = createPhraseCandidates(document, paragraph, paragraphText, selectedWord);

        event.preventDefault();
        event.stopPropagation();
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'lingua.wordTap',
          word: selectedWord.word,
          paragraphText: paragraphText,
          wordOffset: wordHit.offset,
          chapterHref: binding.chapterHref,
          cfi: cfi,
          candidates: candidates
        }));
        if (event.type === 'touchend') binding.lastTouchHandled = true;
      }

      document.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true });
      document.addEventListener('touchend', handleTap, { capture: true, passive: false });
      document.addEventListener('touchcancel', handleTouchCancel, true);
      document.addEventListener('click', handleTap, true);
      return true;
    }

    if (!state.listenerRegistered) {
      state.listenerRegistered = true;
      activeRendition.on('rendered', function (section, view) {
        if (view && view.contents) {
          bindContents(view.contents, section);
        }
      });
    }

    activeRendition.getContents().forEach(function (contents) {
      bindContents(contents, contents.section);
    });
  } catch (error) {
    console.error('[LinguaReader] word tap binding failed', error);
  }
  return true;
})();`;
