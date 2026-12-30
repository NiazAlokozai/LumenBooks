# Offline AI (Android) — build & API contract

Developer: Niaz Ur Rehman Alokozai. Android 1.2.9 (versionCode 19).

On-phone AI with **Qwen3-0.6B Q4_K_M** running in **llama.cpp b13815**
(pinned tag, commit `68ce80193ffd7c679953756ccc2c1d6486b7ad9d`) via JNI.
No internet is needed after the one-time model download, and book text
never leaves the phone in offline mode.

## Model (NOT in the APK)

| | |
|---|---|
| File | `Qwen_Qwen3-0.6B-Q4_K_M.gguf` |
| URL | https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/resolve/60b85c0e3d8fe0f6474f406922a26d12aca4550d/Qwen_Qwen3-0.6B-Q4_K_M.gguf |
| Size | 484,220,320 bytes (~462 MB) |
| SHA-256 | `9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14` |
| Licence | Apache-2.0 (Qwen3 base model) |
| Stored | app-internal `files/offline-ai/` (`.part` while downloading) |

Download starts **only on user tap**. HTTP Range resume, pause/resume,
delete, free-space check, and SHA-256 verification before install; a file
that fails the hash is deleted, never used.

## Native build (CI steps — required for release)

The APK contains one static-linked `liboffline_ai.so` (arm64-v8a only,
a few MB). llama.cpp source is fetched at build time, never committed
(`android/llama.cpp/` is gitignored).

```yaml
# GitHub Actions (ubuntu-latest has JDK 17 + Android SDK preinstalled)
- uses: actions/setup-java@v4
  with: { distribution: temurin, java-version: '17' }
- name: Install NDK + CMake
  run: |
    yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" \
      "ndk;27.2.12479018" "cmake;3.22.1" "platforms;android-35" "build-tools;35.0.0"
- name: Fetch pinned llama.cpp b13815
  run: bash scripts/fetch-llama.sh   # -> android/llama.cpp (shallow, tag b13815)
- name: Sync web assets
  run: |
    npm ci
    npx cap sync android
- name: Build release APK (fails loudly if llama.cpp fetch was skipped)
  working-directory: android
  run: ./gradlew assembleRelease -PrequireOfflineAI=true
```

Notes:

- `android/app/build.gradle` pins `ndkVersion "27.2.12479018"`, CMake
  3.22.1, `abiFilters 'arm64-v8a'`, `ANDROID_STL=c++_static`. Without
  `android/llama.cpp` a plain local build still succeeds but **without**
  the engine (plugin reports unavailable honestly); `-PrequireOfflineAI`
  turns that into a hard failure for release CI.
- arm64-only means the APK no longer installs on 32-bit-only phones
  (pre-~2017). The vivo Y27 and virtually all current phones are arm64.
- CPU baseline is armv8-a/NEON (safe on old arm64 phones). Faster option:
  `-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16` in `cpp/CMakeLists.txt`
  (excludes pre-armv8.2 CPUs — they would crash on generate).
- Context 4096 tokens, 2–4 threads, CPU only. Model+context are cached
  between calls; KV cache is cleared per prompt.

## Capacitor plugin `OfflineAI` (Java + JNI)

Registered in `MainActivity` (`registerPlugin(OfflineAIPlugin.class)`).

| Method | Returns |
|---|---|
| `status()` | `{available, state, ready, downloading, paused, bytes_downloaded, total_bytes, percent, progress, error, model{...}}` — `state`: `not_downloaded\|downloading\|paused\|verifying\|ready\|error`; `percent` 0–100, `progress` 0–1 |
| `download()` / `resume()` | status immediately; poll `status()` for progress |
| `pause()` | status; `.part` file kept |
| `deleteModel()` | status after deleting model + partial |
| `generate({prompt, maxTokens, temperature})` | `{text, model, mode:"offline-ai"}`; rejects with a human message if model/engine missing |

## JS API (`www/js/android-api.js`, same contract as PC)

- `GET /api/offline-ai/status` → status fields flattened + `offline_ai:{...}`.
  In a browser/web harness (no plugin): `available:false, state:"unavailable"`
  with an honest error message; download/pause/resume/delete reject 400.
- `POST /api/offline-ai/download|pause|resume|delete` → same shape as status.
- Summary job mode **`offline-ai`**: 3,500-char chunks, one
  `generate` per chunk (320 tokens), final combine step (900 tokens);
  saved summary `mode:"offline-ai"` with an honest on-phone note.
- `POST /api/books/{id}/ask {question, mode}` — RAG in JS: book text is
  chunked (~1,200 chars, chapter + approx. page), ranked BM25-lite,
  top passages go to the model. Returns
  `{answer, text, mode, model, citations:[{n, chapter, page_approx, location, excerpt, score}], sources}`.
- `POST /api/books/{id}/ai {action, text?, target_lang?, chapter?, days?, mode}`
  — `action`: `explain | translate | chapter-summary | flashcards | quiz |
  reading-plan`. Returns `{result, text, action, mode, model, chapter}`,
  plus parsed `flashcards:[{question, answer, front, back}]` for flashcards.
  No extra model download.
- `mode`: `"offline-ai"` forces on-phone; `"online"` uses the saved AI
  settings (Gemini/OpenAI-compatible/Local via existing `aiChat`); omitted
  = offline if the model is ready, else online if configured, else a
  clear 400 explaining both options.
