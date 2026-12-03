# Development record

## Project setup

- Framework: Expo SDK 58.1.0, React Native 0.88, TypeScript, and Expo Router.
- EPUB renderer: `@epubjs-react-native/core` 1.4.9, with `@epubjs-react-native/expo-file-system` 2.0.0.
- Device APIs: Expo DocumentPicker 58.0.5, Expo FileSystem 58.0.15, Expo SQLite 58.0.18, React Native WebView 14, and Gesture Handler 3.
- State: Zustand 5.

### Compatibility research

Compatibility was checked against the official [Expo Router installation guide](https://docs.expo.dev/router/installation/), [Expo DocumentPicker docs](https://docs.expo.dev/versions/latest/sdk/document-picker/), [Expo FileSystem docs](https://docs.expo.dev/versions/latest/sdk/filesystem/), and [Expo SQLite docs](https://docs.expo.dev/versions/latest/sdk/sqlite/). Expo's `expo install` selected SDK 58 compatible native module versions. The EPUB Expo adapter's published package documentation specifies Expo SDK 54+ and `expo-file-system >=54`; the selected SDK 58 satisfies that requirement. The EPUB package README documents a WebView-based reader, `ReaderProvider`, the `Reader` component, navigation callbacks, and metadata retrieval.

The installed dependency graph passed `npm ls` with the selected top-level versions. The package manager reported three moderate audit advisories during installation; no forced or breaking dependency upgrades were applied. Review `npm audit` before release.

## EPUB import permission fix

The reported `FileSystemFile.copy` READ-permission failure was reproduced and traced on Expo Go. The installed versions are Expo `58.1.0`, `expo-document-picker` `58.0.5`, and `expo-file-system` `58.0.15`. On MuMu Android 15 with Expo Go `58.0.6`, `copyToCacheDirectory: true` returned `file:///data/user/0/host.exp.exponent/cache/DocumentPicker/...`, outside the current experience's `Paths.cache`. Expo Go's scoped FileSystem rejected reading and moving that host-level cache file with `Missing 'READ' permission`; this is not a missing whole-device storage permission.

For Android Expo Go/development-client store-client runtimes, the picker now returns the original SAF `content://` URI instead of copying to Expo Go's inaccessible shared cache. The importer opens it read-only first to verify the temporary picker-granted read access, checks the ZIP local-file signature, then immediately copies it with the SDK 58 FileSystem API to `Documents/Books/{bookId}/original.epub`. The temporary SAF URI is never stored in SQLite. iOS and standalone builds continue to request `copyToCacheDirectory: true` and require a cache file under `Paths.cache`. A case-insensitive unique index on the original filename prevents duplicate imports, with a migration for existing databases. Permission, missing-file, invalid/corrupt EPUB, duplicate-name, copy, and database failures are translated into Chinese UI messages. No broad Android storage permission or legacy FileSystem API was added.

The SDK 58 `File.pickFileAsync` alternative was also tested on this MuMu Android 15 image; its attempt to take a persistable grant crashed Expo Go because this DocumentsUI provider did not return one. The `expo-document-picker` SAF flow avoids that failure by reading and copying immediately under the temporary grant.

## Reader maximum-update-depth fix

The MuMu Expo Go log showed repeated `Maximum update depth exceeded` warnings from `Reader.js` while it called the context's `setIsLoading`. The reader screen supplied a new inline `defaultTheme` object on every render; `Reader.js` includes `defaultTheme` in the effect dependencies, and each loading-state dispatch rerenders the screen, retriggering that effect. The theme is now memoized by font size, so the effect still refreshes when the user changes reading size but remains stable across provider/loading updates. After reload, the same imported EPUB opened to the reader screen in MuMu with its title and table-of-contents controls visible; no recurring maximum-update-depth error was found in the fresh log window. Chapter navigation and progress-resume testing remain part of the broader device acceptance.

The imported sample EPUB exposes chapter hrefs beginning with `/` (for example `/text/the-adventure-of-the-western-star.xhtml`), while EPUB.js indexes the matching spine item without that leading slash. Passing the raw navigation href to `goToLocation` therefore did not resolve the section and left the reader at the previous page. The chapter selector now strips leading slashes before navigation. On MuMu Android 15 / Expo Go 58.0.6, selecting “The Adventure of the Western Star” now changes the reported location to `text/the-adventure-of-the-western-star.xhtml` and renders the story text. The EPUB body and contents are not blank in this verified flow.

## Phase-two word context

The reader injects a tap handler into each rendered EPUB chapter document. It listens to Android WebView `touchend` events and uses `click` as a fallback, ignores touch sequences that move more than 12 pixels, guards against the synthetic click following a touch, and binds each iframe document once. The existing Reader render callback and location-change callback re-inject the handler so chapter and view changes remain covered. A tap resolves its caret position to text within the nearest paragraph, maps the selected word across inline text nodes, and sends a CFI plus paragraph text to React Native. React Native validates the message before extracting the sentence and neighboring sentences; sentence parsing stays within the paragraph and retains paragraph fallback context. The reader shows the result in a dismissible bottom sheet; no translation API or model is called.

On MuMu Android 15 / Expo Go 58.0.6 with the imported *Poirot Investigates* EPUB, runtime checks passed for an ordinary word (“chooses”), an italicized word (“ami”), a curly-apostrophe contraction (“That’s”), a possessive (“Poirot’s”), a visually line-wrapped word (“preparing”), and a sentence-final word (“below”). The `preparing` result included its complete question sentence plus the previous and next sentences. A successful tap opened the context sheet without changing the displayed text; its close control dismissed the sheet, after which another word could be tapped. A vertical swipe did not open the sheet, while a subsequent tap still did. The chapter was opened through the contents list before tapping, exercising the post-navigation handler binding. Focused unit tests additionally cover straight-apostrophe contractions, possessives, hyphenated terms, punctuation, quotations, abbreviations, decimal points, paragraph fallback, and bridge validation. The remaining manual cases include all requested word forms and repeated pagination/chapter-change checks; iOS runtime validation is also pending, so phase two is not fully accepted until those checks are completed.

## Phase-three local GGUF integration (MuMu verified; acceptance pending)

- Runtime: `llama.rn@0.13.0-rc.12`, pinned to the version checked against Expo SDK 58.1.0 / React Native 0.88.1. Android is configured for ARM64 and x86_64, C++20, and CPU-first inference (`n_gpu_layers: 0`); the llama.rn iOS build configuration remains enabled.
- Test model: `SoAIHQ/Qwen3.5-2B-GGUF` / `Qwen3.5-2B-Q4_K_M.gguf`, pinned to revision `377fa65bb36aa83414de1ab3b40f6f15b0324cdc`; expected size 1,312,165,056 bytes; SHA-256 `a8b50de00b780c0f3c16f07cb041a1ecd678b6e22fd8cde91e57fe4b5031523b`; Apache-2.0. The model is not in Git, Metro assets, or EAS uploads.
- Development builds expose an explicit model download action. It stores the model under the app-private `Paths.document/models` directory, reports transfer progress, checks exact size and SHA-256, and writes version/source metadata. It tries the pinned Hugging Face URL, then `hf-mirror.com` if the first transfer fails; both candidates must match the same expected SHA-256 before installation. Inference itself has no cloud AI endpoint; offline inference still requires on-device verification.
- The model service reuses one context, serializes lookups, caps context at 2,048 tokens and output at 128 tokens, requests JSON-schema output, validates required fields, and supports explicit unload. To reliably disable Qwen3.5 thinking with this llama.rn release, it sends the model's raw ChatML prompt ending in `<think>\n\n</think>\n\n`, matching the Qwen3.5 tokenizer template. The standard chat-kwargs path still emitted thinking on MuMu; forcing Jinja caused a native `std::exception` and was reverted. The reader keeps its EPUB tap/context extraction flow.
- The definition prompt now explicitly distinguishes the literary speech sense of `ejaculate/ejaculated` from its modern physiological sense when the syntax/context supports it. The model's earlier `(动词) 射精` response to “That’s queer,” I ejaculated suddenly beneath my breath was incorrect; the updated prompt has not yet been re-tested on-device.
- The reader theme disables automatic/manual hyphenation and arbitrary word-internal wrapping so a word that does not fit moves to the next line. Runtime visual verification is pending because MuMu's ADB transport is currently offline.
- `eas.json` has an internal Android APK `development` profile. EAS build `1cc79c6c-8bfa-48af-a70e-5d4d1b137b0b` completed and its APK was installed on MuMu. The installed package reports `primaryCpuAbi=x86_64`; the Dev Client loaded the live Metro bundle and logged `Running "main"` with `fabric: true`. No reinstall or model-data wipe was needed for JS-only fixes.

MuMu runtime verification:

- The pinned GGUF was downloaded into the app-private directory, passed size/SHA-256 verification, and loaded in the installed Development Build. `RNLlama` initialized with one inference sequence; the MuMu run used CPU inference.
- A real EPUB lookup for `queer` in “That’s queer” returned `(形容词) 古怪的`; the visible diagnostics reported model load 1,434 ms, first token 2,613 ms, inference 3,943 ms, 11 generated tokens, and 8.96 tokens/s. A separate `ejaculated` lookup exposed a wrong contextual sense (`射精` instead of “突然说出/喊出”); the prompt guidance is updated, but it still needs real-model revalidation. These are MuMu measurements, not real-phone benchmarks.
- The JS popup stayed responsive and displayed the result; no app crash occurred during these spot checks. This is not a frame-time or sustained-reading test.

Not accepted yet: offline/disconnected-network inference, process peak memory and WebView/RN memory breakdown, continuous-query and long-reading stability, testing on an actual 8GB Android phone, iOS runtime validation, and the 100-context accuracy suite have not been completed. The MuMu memory figure of about 3.84 GiB is not a substitute for an 8GB phone and no 8GB compatibility claim is made. The final-install-package model-bundling strategy is also pending; development downloads are only for testing. A radio-disable attempt made the MuMu ADB transport go offline before connectivity or inference could be confirmed; the emulator needs a manual network restore/restart before further ADB testing. This is not recorded as an offline inference pass.

## Phase-four phrase lookup (implementation complete; device acceptance pending)

- A tap now derives up to five-token contiguous candidates from the clicked word within the current sentence. Tokenization accepts Unicode letters/marks, apostrophes, and hyphenated forms. Candidate ranges retain exact source text and stable source-offset IDs; the WebView associates each candidate with its own EPUB CFI.
- Native context extraction independently regenerates candidate text/ranges from its validated sentence and accepts only exact ID/text matches. Source-offset IDs remain aligned when native sentence segmentation handles abbreviations more accurately than the WebView's conservative boundary scan. If no multiword candidate survives validation, the original clicked-word CFI remains available.
- The existing single Qwen inference now receives the clicked word, full sentence and adjacent context, plus candidate IDs/text. Its strict JSON response selects the candidate, query type, source language, Chinese part of speech/definition, and `needsMoreContext`. The parser rejects unknown IDs, altered text, candidates that do not contain the clicked word, invalid word/phrase classifications, and empty fields; it derives displayed query text from the validated candidate rather than model-provided text.
- A resolved phrase is highlighted using its candidate CFI while the result sheet is open; closing the sheet removes the temporary annotation. Successful contextual definitions are persisted by book, sentence, and resolved expression rather than being merged by word alone.
- Focused tests cover every token position in the ten requested expressions, Unicode/contraction/hyphen tokenization, sentence boundaries, abbreviation-aware ID matching, exact candidate validation, model JSON validation, and prompt guidance for `looked up the word` vs `looked up at the sky`.
- The existing model target remains `SoAIHQ/Qwen3.5-2B-GGUF` / `Qwen3.5-2B-Q4_K_M.gguf` using `llama.rn@0.13.0-rc.12`. The implementation test suite does not execute Qwen inference and does not provide latency or translation accuracy measurements.
- MuMu acceptance is pending. The current development environment has no `adb` command or configured Android SDK path, so the phrase matrix, model responses, and per-case inference latency could not be collected here. Do not treat generated-candidate unit tests as model/device acceptance.

If the reader reports `Cannot read property 'install' of null`, `TurboModuleRegistry.get('RNLlama')` returned null: the installed binary does not contain llama.rn (commonly Expo Go or a development client built before adding the native dependency). Rebuild and install a new Android Development Build; redownloading the GGUF cannot fix this. The reader now preflights the module and reports this build requirement before re-hashing the model. Expo Go and the standalone development build use different app-private storage, so a GGUF downloaded in Expo Go may need to be downloaded again in the new app.

The local model service has a web-specific unsupported stub so the native llama.rn module is not selected for web. A web export attempt currently fails resolving `expo-sqlite/web/wa-sqlite/wa-sqlite.wasm`; this does not block the Android target.

## Architecture

- `app/(tabs)/_layout.tsx`: the bookshelf, contextual vocabulary, and settings bottom tabs.
- `app/(tabs)/index.tsx`: bookshelf, document picking, import feedback, and reader navigation.
- `app/(tabs)/words.tsx`: reads and manages saved contextual definitions; opening it never invokes AI.
- `app/(tabs)/settings.tsx`: SecureStore-backed DeepSeek settings, local-model controls, and reading preferences.
- `app/reader/[bookId].tsx`: EPUB presentation, chapter list, font-size controls, progress persistence, and the word-context / local-definition sheet.
- `src/features/reader/wordTapScript.ts`: per-chapter iframe tap binding and CFI message creation.
- `src/features/lookup/`: validated WebView messages and sentence/context extraction.
- `src/features/local-llm/`: pinned model metadata, app-private model download and hash verification, singleton llama.rn context, serialized inference, and strict definition parsing.
- `src/features/library/`: EPUB filename validation, import/copy flow, and Zustand bookshelf state.
- `src/data/`: SQLite schema initialization and typed repository methods.
- `SQLiteProvider` and `ReaderProvider` are initialized once in the Expo Router root layout.

### Database design

| Table | Purpose | Important fields |
| --- | --- | --- |
| `books` | Imported book and EPUB file reference | `id`, `file_uri`, unique `source_name`, `title`, `author`, `cover_uri`, `created_at`, `last_read_at` |
| `reading_positions` | Last reader location | `book_id`, `cfi`, `chapter_href`, normalized `progress`, `current_page`, `total_pages`, `updated_at` |
| `lookup_history` | Planned contextual lookup history | `book_id`, `word`, `context`, `part_of_speech`, `meaning`, `created_at` |
| `definition_cache` | Planned local definition cache | `context_key` (primary key), `word`, `context`, `part_of_speech`, `meaning`, `created_at` |
| `contextual_definitions` | Sentence-specific AI definitions | `book_id`, `sentence_hash`, `sentence_text`, `resolved_expression`, `part_of_speech`, `definition`, `created_at`, `updated_at` |
| `settings` | Reader preferences | `key`, `value` |

Foreign keys cascade book deletion to its reading position and contextual definitions. `source_name` has a case-insensitive unique index for duplicate-import checks. Existing book databases are migrated by adding the column and assigning unknown prior filenames a stable legacy identifier. Book files live under `Documents/Books/{bookId}/original.epub`. Contextual definitions use a uniqueness key of `(book_id, sentence_hash, resolved_expression)`, so identical words in different sentences remain separate entries. API keys and AI configuration are stored in SecureStore rather than these SQLite tables.

## Phase-one acceptance

| Requirement | Status | Notes |
| --- | --- | --- |
| Expo project initialization | Done | Expo Router TypeScript tabs starter was converted to a bookshelf/reader stack. |
| Bookshelf page | Done | Empty state, import action, book cards, and progress display. |
| Reader page | Done | Uses the EPUB React Native reader. |
| EPUB import | Passed on MuMu Android 15 / Expo Go 58.0.6 | Verifies the picker-granted SAF read, ZIP signature, persistent copy, and SQLite insertion; the temporary probe book and file were cleaned up. |
| Cover, title, author | Done with first-open metadata hydration | Filename and placeholder are shown immediately; EPUB metadata is read and saved after the first successful reader load. |
| EPUB body reading | Reader opened on MuMu Android 15 / Expo Go 58.0.6 | Reader title and contents UI loaded after fixing the update loop; detailed chapter navigation/reading validation remains pending. |
| Contents and chapter changes | Passed on MuMu Android 15 / Expo Go 58.0.6 | Normalizes leading slashes from navigation hrefs; selecting a story chapter changed the location and rendered its text. |
| Font-size adjustment | Done in code | 14–30 px in 2 px increments; preference is persisted in SQLite. |
| Reading-progress save/restore | Done in code | Saves EPUB CFI, chapter href, normalized progress, and a one-based location count; shows `current/total` and restores the saved CFI. |
| Reader/import error handling | Done in code | User-visible errors cover invalid extensions, file/database errors, missing books, and EPUB display errors. |
| AI integration | Not started by design | Excluded from phase one. |

## Validation record

Run the commands below from the project root. Update this record before phase-one acceptance.

| Check | Result |
| --- | --- |
| `npm test` | Passed (26 tests, including context extraction, prompt construction, model definition parsing, completion-field validation, download errors, EPUB import checks, migrations, and SQLite cascade) |
| `npm run typecheck` | Passed |
| Targeted ESLint for local-model services and tests | Passed |
| `npx expo lint` | Three pre-existing errors remain in `app/+not-found.tsx`, `components/EditScreenInfo.tsx`, and `components/useClientOnlyValue.web.ts`; no changed local-model files reported lint errors. |
| `npx expo install --check` | Passed |
| `npx expo export --platform android` | Passed after local-model changes; Android Hermes bundle exported without bundling the GGUF. |
| `npx expo export --platform web` | Blocked by the unresolved `expo-sqlite/web/wa-sqlite/wa-sqlite.wasm` package asset; web is not the local-inference target. |
| `npx expo prebuild --no-install --platform android` | Passed through an ASCII-mapped drive (`X:\es`) after direct CNG from the Chinese-character path failed; `MainApplication` was generated. |
| Android device/emulator import-read-resume test | Import, reader display, and chapter navigation passed on MuMu Android 15; progress-resume validation remains pending. |
| Android word-tap context test | Passed spot checks on MuMu Android 15 / Expo Go 58.0.6 for ordinary, italicized, curly-apostrophe, possessive, visually wrapped, and sentence-final words; sentence and adjacent context displayed correctly. Full manual matrix remains pending. |
| Android device test of READ-permission fix | Passed on MuMu Android 15 / Expo Go 58.0.6; verified SAF read grant, persistent copy, and SQLite save without broad storage permissions. |
| EAS Android Development Build | Passed; build `1cc79c6c-8bfa-48af-a70e-5d4d1b137b0b` installed on MuMu with `x86_64` ABI. |
| llama.rn native-module smoke test | Passed in the custom Development Build; native context initialized and executed CPU inference. |
| GGUF integrity and loading | Passed on MuMu; pinned file size and SHA-256 verified before loading. |
| Contextual model inference | Passed spot checks: `queer` → “形容词，古怪的” in “That’s queer”; 3,943 ms inference, 11 tokens, 8.96 tokens/s. `ejaculated` → “动词，射精”. |
| Offline inference, sustained queries, and memory peak | Pending; no disconnected-network, long-reading, continuous-query, or process-peak-memory result is available. |
| Actual 8GB Android phone / iOS runtime | Pending; MuMu results do not establish device compatibility. |
| iOS runtime validation | Pending; native iOS builds require macOS/Xcode. |

The installed Development Build proves native module loading and on-device inference on MuMu, but does not complete phase-three acceptance. Do not treat the model as verified offline or compatible with all 8GB phones until the remaining device, memory, stability, and accuracy tests are completed.
