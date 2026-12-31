# Codebase Onboarding Copilot

A repository-aware onboarding assistant with code-symbol indexing, local import links, source excerpts, exact line citations, and an evaluation set. It runs as a separate app beside Playform.

## Run locally

From the repository root, install the repository dependencies if needed, then start both the API and UI:

```bash
npm run onboarding:dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5174`; Vite selects the next available port if that one is busy). The API listens only on `127.0.0.1:3002`. By default, the server indexes the repository in its working directory. Set `CODEBASE_ROOT` in the server environment to an absolute path for another repository; the browser cannot select a filesystem path.

Without `OPENAI_API_KEY`, the app stays in **local evidence mode**: it displays indexed source locations and relevant source lines, but does not compose a natural-language code explanation. To configure OpenAI, copy the repository-root `.env.example` to `.env` and set `OPENAI_API_KEY`; the onboarding server reads the same server-only configuration. With a configured key, the OpenAI explanation option is still off until enabled for a question. Only retrieved excerpts are sent for that opted-in request. The model and request timeout use `OPENAI_MODEL` and `OPENAI_TIMEOUT_MS`, with defaults `gpt-4o-mini` and `20000`.

## Evaluate

```bash
npm run onboarding:test
npm run onboarding:typecheck
npm run onboarding:build
npm run onboarding:eval
```

The evaluation set contains six answerable repository questions and two questions whose expected evidence is absent. Its dataset is excluded from the runtime index, and the dataset plus focused fixture tests are excluded from the benchmark index, to avoid retrieving benchmark prompts as evidence. It reports expected-fact coverage as answer correctness, exact-source citation accuracy, appropriate refusal on unanswerable cases, and false refusals. The local-evidence run is a deterministic baseline. To evaluate generated answers, configure `OPENAI_API_KEY` and explicitly run:

```bash
npm run onboarding:eval -- --provider
```

That command sends retrieved excerpts to the configured OpenAI model for each answerable case and may incur provider charges. The expected-fact metric uses explicit identifier/fact checks, not a human semantic judgment; it is a reproducible regression signal, not a comprehensive quality assessment.

## Scope and limitations

- The index is built once at API startup and is not refreshed while the server is running.
- Indexing is limited to 600 supported source/config/document files, skips large and binary files, and ignores common generated/vendor directories.
- Symbol extraction uses language-specific declaration patterns; relative import resolution is strongest for JavaScript/TypeScript and Python. It is not a full compiler or call graph.
- Citation paths and line ranges refer to the indexed checkout snapshot. Locations are generated from retrieved chunks and checked against those chunks, but the system does not formally prove that every natural-language claim is entailed by its cited text.
- Without OpenAI, the app provides evidence locations and excerpts rather than a generated cross-file explanation. With OpenAI, repository excerpts leave the machine only after the user enables provider mode.
