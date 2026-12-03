# TODO

## Phase one — project and reader

- [x] Initialize Expo Router and TypeScript.
- [x] Build the bookshelf and empty state.
- [x] Import `.epub` files into app-local storage.
- [x] Read EPUB metadata after opening and show it on the bookshelf.
- [x] Render EPUB content and navigate the table of contents.
- [x] Adjust and persist font size.
- [x] Save and restore reading position.
- [x] Stabilize EPUB Reader props to prevent loading-effect update loops.
- [x] Add SQLite schema, user-visible error states, and focused unit tests.
- [x] Run focused tests, TypeScript validation, Expo dependency check, and Android JS export.
- [ ] Resolve Android native prebuild's missing `MainApplication` assertion.
- [ ] Complete on-device import/read/resume acceptance.
- [ ] Record final phase-one acceptance results before beginning phase two.

## Phase two — word context

- [x] Handle tap events in rendered EPUB chapter documents without duplicate listeners.
- [x] Ignore swipe gestures so they do not open the word-context sheet.
- [x] Recognize English words with contractions, possessives, and hyphenation.
- [x] Extract sentence and same-paragraph adjacent context; retain paragraph fallback.
- [x] Validate WebView messages and show a dismissible context sheet.
- [x] Add focused context parsing tests and verify word taps on MuMu Android / Expo Go.
- [ ] Complete the full manual acceptance matrix across sentence edges, punctuation, word forms, navigation, and close/resume behavior.

## Phase three/four — local AI and phrase lookup

- [x] Integrate llama.rn with an on-device GGUF model; keep inference offline.
- [x] Generate multilingual, sentence-local phrase candidates of up to five tokens from a word tap.
- [x] Resolve word/phrase, source language, and contextual meaning in one local model request.
- [x] Validate model candidate IDs and source text; highlight the selected phrase and clear it when the sheet closes.
- [x] Add focused candidate, bridge-validation, prompt, and model-response tests.
- [ ] Run the phrase test matrix against the Qwen model on MuMu and record actual results and inference latency.
- [x] Implement the sentence-specific contextual definition cache and bookshelf vocabulary view.
- [ ] Implement separate lookup-history tracking.
- [ ] Profile performance and validate model packaging.
- [ ] Verify iOS compatibility.
