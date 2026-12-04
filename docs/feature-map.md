# SyntaxLab: feature map

Last verified: 2026-12-04 against `origin/main` e8e2474 (same tree as `develop` 61f04e5), https://syntaxlab-lake.vercel.app and the Railway API, by Claude

Read this first. Open linked docs only when the task needs them.

Status key: **live** (deployed and reachable) · **off** (built, switched off or unrouted) · **building** (in progress, not deployed) · **planned** · **dropped**.

Paths in backticks in the Code and Proof columns are checked by `tools/check_feature_map.py`. Test paths are relative to the repo root.

## Site sections (tabs)

| Feature | Status | Code | Proof | Public description | Notes |
|---|---|---|---|---|---|
| Python Basics (`/#python`) | live (#14, #15) | `frontend/mockups/python-path/PracticePreview.jsx`, `frontend/mockups/python-path/content/foundations.js` | `frontend/mockups/python-path/tests/learning-path.test.mjs`, `frontend/mockups/python-path/tests/verify_content.py`, `docs/curriculum-audit.md` | 98 Python syntax drills plus 6 optional projects, with code that runs in the browser. | Data has 108 foundation drills: 98 show here, 10 show as prep in LeetCode Patterns. 6 projects in `content/scripts.js`. |
| LeetCode Patterns (`/` and `/#practice`) | live (#14, #15) | `frontend/src/pages/LeetCodePage.jsx`, `frontend/mockups/python-path/content/blind75Practice.js` | `frontend/mockups/python-path/tests/blind75-practice.test.mjs`, `frontend/mockups/python-path/tests/verify_blind75_practice.py` | All 75 Blind 75 problems, grouped by pattern, broken into graded steps. | 75 problems, 162 graded parts (prep steps included). Checks are authored tests, not LeetCode's judge. |
| Learning Hub (`/#learn`) | live (#14, #15) | `frontend/mockups/python-path/learning/LearningHub.jsx`, `frontend/mockups/python-path/learning/pythonGuide.js` | `frontend/mockups/python-path/tests/learning-hub.test.mjs`, `docs/learning-hub.md` | A reference of 21 short Python topics and visual walkthroughs for 15 algorithm patterns. | 21 topics, 15 pattern walkthroughs. Loads no editor or Python runtime. Old `/#interview` links land here. |
| Rapid Fire mode | live (#24, #28, #30) | `frontend/mockups/python-path/RapidFireMode.jsx`, `frontend/mockups/python-path/content/rapidFire.js` | none | Timed drills that build one small Python program step by step. | 20 concepts x 3 reps = 60 steps, in 3 levels plus a full run. Opened from the amber header button. |

## Practice workspace

| Feature | Status | Code | Proof | Public description | Notes |
|---|---|---|---|---|---|
| In-browser Python (Pyodide) | live | `frontend/mockups/python-path/python.worker.js`, `frontend/mockups/python-path/usePracticeRunner.js` | `ARCHITECTURE.md` | Python runs in your browser with Pyodide; the server never runs your code. | First run downloads Pyodide from its CDN. |
| CodeMirror editor behind `CodeSurface` | live (#24) | `frontend/mockups/python-path/CodeSurface.jsx` | `docs/decisions/0001-codemirror-editor.md`, `frontend/mockups/python-path/tests/editor-actions-browser.mjs` | Code editor built on CodeMirror 6. | New editor code goes through `CodeSurface` only. |
| Phone code drawer | live (#24, #30) | `frontend/mockups/python-path/CodeDrawer.jsx`, `frontend/mockups/python-path/codeDrawerStore.js` | `docs/mobile-code-drawer-plan.md` | On phones, the editor opens in a resizable drawer under the question. | Under 900px wide. No automated test found. |
| Progress, drafts and backup | live | `frontend/mockups/python-path/progress.js`, `frontend/mockups/python-path/practiceStore.js` | `frontend/mockups/python-path/tests/progress.test.mjs` | Progress saves in your browser with no account; you can export and import a backup. | Key `synlab_python_path_v1`; per browser and device. |
| Light and Graphite dark themes | live (#16, #17) | `frontend/src/context/ThemeContext.jsx`, `frontend/mockups/python-path/editorSupport.js` | `frontend/mockups/python-path/tests/dark-theme-browser.mjs` | Light and dark themes; the editor theme can be set separately. | Follows the OS until the learner picks one (`synlab_theme_v1`). |
| Link preview (Open Graph card) | live (#18, #20) | `frontend/index.html`, `frontend/public/og-image.png` | `docs/release-status.md` | Shared links show a title, description and preview image. | 2400x1260 image. |

## Backend and operations

| Feature | Status | Code | Proof | Public description | Notes |
|---|---|---|---|---|---|
| Questions API `GET /api/questions` | live | `backend/src/main/java/com/synlab/backend/controller/QuestionsController.java`, `backend/src/main/resources/questions.json` | `backend/src/test/java/com/synlab/backend/SynlabBackendApplicationTests.java` | A Spring Boot API that serves the original 30-question set. | 30 questions in 7 groups; Railway returned 30 on 2026-12-04. The current UI does not call it. |
| API rate limit | live | `backend/src/main/java/com/synlab/backend/config/RateLimitFilter.java` | none | The API limits each client to 100 requests per minute. | No test covers it. |
| Swagger / OpenAPI docs | live (meant to be off in prod) | `backend/src/main/resources/application-prod.properties`, `backend/pom.xml` | none | don't claim | Docs say disabled in production, but Railway `/api-docs` returned 200 on 2026-12-04. Prod profile likely not active. |
| Error tracking (Sentry) | live | `frontend/src/main.jsx` | none | Frontend errors are reported to Sentry. | Live bundle contains a Sentry ingest URL; dashboard not checked. |
| Deploy pipeline | live | `.github/workflows/production.yml`, `.github/workflows/staging.yml` | `docs/release-status.md` | GitHub Actions deploys the frontend to Vercel and the API to Railway. | Push to `develop` = staging, push to `main` = production. |
| Backend container | live | `backend/Dockerfile` | none | The API ships as a Docker image. | Railway builds it via `railway up`. |
| PR checks (feature map) | building | `tools/check_feature_map.py`, `.github/workflows/checks.yml` | none | don't claim | Checks map paths; warns when mapped code changes without a map update. |
| Pre-commit secret scan | building | `.husky/pre-commit` | none | don't claim | gitleaks on staged changes when installed; skipped with a notice otherwise. Hooks need root `npm install`. |

## Off, dropped and planned

| Feature | Status | Code | Proof | Public description | Notes |
|---|---|---|---|---|---|
| Original 30-question practice page (Monaco) | off | `frontend/src/pages/MainPage.jsx`, `frontend/src/components/CodeEditor.jsx` | none | don't claim | Unrouted. Its progress key `synlab_progress` is kept. Monaco is still a dependency. |
| Interview Prep | dropped (archived) | `archives/interview-prep/README.md` | none | don't claim | Kept for a possible separate site. |
| User accounts and cloud progress sync | planned | none | none | don't claim | Deferred in `docs/python-path-build-status.md`. |
| PostgreSQL question storage | planned | none | none | don't claim | Questions still come from a JSON file. |

## Known gaps / not built

- No CI job runs the frontend or backend tests. Deploy workflows run only on push; the only pull request check is the feature map job in `.github/workflows/checks.yml`.
- Rapid Fire, the phone code drawer, the rate limiter and Swagger have no automated tests.
- The frontend unit tests (`node --test frontend/mockups/python-path/tests/*.test.mjs`) need `npm ci` in `frontend/` first; browser checks also need Playwright.
- Swagger UI and `/api-docs` are reachable on the production API, contrary to `README.md`.
- `README.md` still lists Monaco as the editor and 30 questions in the project tree; both describe the legacy page.
- https://www.syntaxlab.work and https://syntaxlab.work timed out from Fernando's home network on 2026-12-04 (DNS resolves to Vercel; likely Spectrum Security Shield). Not proof the site is down; https://syntaxlab-lake.vercel.app returned 200 and its bundle includes Rapid Fire.
- No accounts, no server-side Python, no cross-device progress.

## Deeper docs

- [Architecture](../ARCHITECTURE.md)
- [Release status](release-status.md)
- [Curriculum audit](curriculum-audit.md)
- [Learning Hub](learning-hub.md)
- [Mobile code drawer plan](mobile-code-drawer-plan.md)
- [ADR 0001: CodeMirror editor](decisions/0001-codemirror-editor.md)
- [Workspace guide and test commands](../frontend/mockups/python-path/README.md)
- [Build status](python-path-build-status.md)
