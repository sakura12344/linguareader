# LinguaReader

LinguaReader is an offline-first EPUB reader for language learners, built with Expo, React Native, TypeScript, and Expo Router. It supports EPUB reading, contextual word lookup, and configurable cloud/local AI definitions.

## Run locally

```sh
npm install
npm start
```

Use Expo Go to open the app on a device, or run `npm run android` from a machine configured with Android Studio and the Android SDK. iOS native builds require macOS and Xcode.

## Phase-one features

- Import `.epub` files from the system picker and keep a private copy at `Documents/Books/{bookId}/original.epub`. Android Expo Go uses the picker's temporary SAF read grant because its shared picker cache is outside the current experience's FileSystem sandbox; other environments use `copyToCacheDirectory: true`.
- Report unreadable files, duplicate filenames, invalid ZIP headers, copy failures, and reader parse errors with actionable Chinese messages.
- Open EPUBs with `@epubjs-react-native/core` and its Expo file-system adapter.
- Display EPUB title, author, and cover metadata after the book has been opened successfully. Until then, the shelf uses the file name and a cover placeholder.
- Navigate chapters from the EPUB table of contents.
- Adjust reading font size and persist that preference.
- Persist a book's CFI reading position and page-based progress in SQLite; show `current/total` on the bookshelf and in the reader, and resume at the last saved location.
- Show actionable errors for invalid files, import failures, missing books, and reader failures.

## Phase-two features

- Tap English words in rendered EPUB text to identify contractions, possessives, and hyphenated words.
- Extract the tapped word's sentence and adjacent sentences within the same paragraph; preserve the paragraph as fallback context when sentence boundaries cannot be trusted.
- Show the word and extracted context in a dismissible bottom sheet. This stage does not translate or call an AI service.
- Keep word lookup inside the EPUB WebView and pass validated context to React Native over a typed message boundary.

AI lookups reuse the configured DeepSeek/local provider strategy and save successful sentence-level
definitions in SQLite. Entries remain separate across distinct sentences, even when the queried
expression is the same.

## Local AI phrase lookup

- Tapping one word generates sentence-local candidates of up to five tokens, including expressions in other languages and hyphenated words.
- The existing on-device Qwen request now selects a word or phrase and returns its language, part of speech, contextual definition, and context sufficiency in the same inference.
- Candidate IDs and their source text are validated before the matching EPUB CFI is highlighted. The model cannot provide character offsets or rewrite book text.
- Successful contextual definitions are persisted per book, sentence, and resolved expression rather than being merged by word alone.

## AI engine settings

- The default `AUTO` mode prefers DeepSeek (`deepseek-flash`) when enabled and configured, and falls back to the existing on-device Qwen3.5-2B Q4_K_M model on API, network, timeout, or response errors.
- `LOCAL_ONLY` never sends requests. `API_ONLY` never falls back to local inference.
- Configure the API Key, request timeout, local model, and reading preferences from the **设置** tab. The key is stored with `expo-secure-store` and is never placed in an Expo public environment variable or source code.
- The first time DeepSeek is enabled, the app explains that the selected English text and its context are sent to DeepSeek. DeepSeek is opt-in and can be disabled at any time.
- For public distribution, review the client-side API-key model and consider a backend proxy.

## Checks

```sh
npm test
npm run typecheck
npx expo install --check
npx expo export --platform android
```

See [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md) for the architecture, database plan, acceptance checklist, and current validation results. See [TODO.md](./TODO.md) for phase tracking.
