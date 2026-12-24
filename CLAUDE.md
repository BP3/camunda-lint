# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`camunda-lint` is a Docker image (`bp3global/camunda-lint`, also `ghcr.io/bp3/camunda-lint`) that lints Camunda 8 Web Modeler projects (BPMN + DMN) in CI/CD pipelines. The JavaScript here is the runtime baked into that image; usage docs live in the [GitHub Wiki](https://github.com/BP3/camunda-lint/wiki), not in the README.

Docker Hub (`bp3global/camunda-lint`) is the official source of released versions, so user-facing references (wiki, README, examples, release notes) use that name. `ghcr.io/bp3/camunda-lint` holds the CI builds (branch tags and `main`), and the integration tests default to it.

## Commands

```bash
npm run lint                 # eslint (incl. prettier as an eslint rule)
npm run lint:fix
npm test                     # mocha ./test/**/*.spec.js  -- see "Tests" below: needs a built Docker image
npx mocha test/integration/integration.spec.js -g "bpmnlint"   # run one integration test group
./build.sh -i camunda-lint-dev:latest -t <token>               # build the image locally (npm install + SBOM + docker build)
```

- Private package `@BP3/bpmnlint-plugin-bpmn-rules` lives on GitHub Packages (see `.npmrc`). `npm install` / `npm ci` and `build.sh` need `GITHUB_TOKEN` set to a classic PAT with `read:packages`.
- CI runs `npm ci`, which fails if `package.json` and `package-lock.json` are out of sync. After editing dependencies, regenerate the lockfile with `npm install` (or `--package-lock-only`) and commit it.
- Node version: `.nvmrc` is the single source for local dev (mise reads it via `mise.toml`) and CI (`node-version-file`); keep the `FROM node:` tag in the `Dockerfile` and `engines` in `package.json` in step with it. Renovate updates `.nvmrc` and the `Dockerfile`; use the plain `-alpine` tag there, because a tag that names an Alpine version (`-alpine3.21`) stops getting new Node versions and Renovate can't move it.
- Style: prettier with `printWidth: 200`, single quotes, CommonJS. ESLint warns on `no-console`; use `logger.js` (`logger.info/debug/warn/error`) instead of `console`.

## Architecture

Two Node scripts run in sequence inside the container, plus a generated plugin:

1. **`docker-entrypoint.sh`** → if `$CI` is set it `exec`s `/bin/sh` (GitLab CI runner requirement: script commands are piped in); otherwise it runs `node lint.js "$@"`.
2. **`lint.js`** (CLI wrapper; modes `lint`, `bpmnlint`, `dmnlint`, `sbom`, `help`). For each linter type it:
   - looks for `.bpmnlintrc` / `.dmnlintrc` in the project; if missing, writes `defaultLintConfig` into the runner dir;
   - `prepareLintRunner` rewrites the rc as `<rc>Revised` in the runner dir, adds every `plugin:` entry in `extends` to the runner's `package.json` (except `BUNDLED_PLUGINS`), and runs `npm install` at runtime;
   - builds a command line from environment variables and shells out to `lint-runner.js` via `execSync`.
3. **`lint-runner.js`** (yargs CLI; the actual linting). `LINTER_CONFIGS` holds the per-type (`bpmn`/`dmn`) linter, moddle, default config and dependencies. It merges the rc file over `defaultConfig`, globs files, lints each, writes the report (`json`, `html` or `junit` via `--format`), and exits non-zero only when there are **errors** (warnings never fail the run). `severityOf()` puts every finding in exactly one of error, warning or info, and the summary line, JSON summary (`totalErrors`, `totalWarnings`, `totalInfo`) and HTML report all count with it: a crashed rule (`rule-error`) is a warning labelled "Rule error", a file that couldn't be linted (`internal-error`) is an error, and a moddle `import-warning` is info.
4. **`bp3-dynamic-rules/`**: a bpmnlint/dmnlint plugin whose `index.js` scans its own `rules/` directory at `require` time and registers every `.js` file as a rule (severity `warn`), exposed as `plugin:bp3-dynamic-rules/all`. `rules/` is generated and git-ignored: when `--custom-rules-path` is given, `prepareDynamicPlugin` copies the user's rule files in (and optionally `npm install`s their `package.json` deps), and `cleanupDynamicPlugin` removes them in a `finally`.

Environment variables read by `lint.js`: `BPMN_REPORT_FILEPATH`, `DMN_REPORT_FILEPATH`, `REPORT_FORMAT` (default `json`), `BPMN_RULES_PATH`, `DMN_RULES_PATH` (→ `--custom-rules-path`), `CONSOLE_TABLE`; `LOG_LEVEL` is read by `logger.js`.

### Things that are easy to get wrong

- **The project directory is the process working directory** (`WORKING_DIR = process.cwd()` in `lint.js`). The image sets `WORKDIR /project`. `PROJECT_PATH` / `BPMN_PATH` / `DMN_PATH` were deliberately removed (#80) and do nothing. Mounting elsewhere requires `docker run -w <dir>`.
- "No files found" logs a warning but exits 0 and still prints "Linting completed successfully", so a wrong mount or cwd looks like a pass.
- In the image, `lint.js`, `lint-runner.js`, `logger.js`, `package*.json` and `bp3-dynamic-rules/` are copied flat into `/app` (`LINT_RUNNER_PATH` is `/app` if it exists, else the cwd). Runtime-generated files (`.bpmnlintrcRevised`, plugin installs) are written there, not into the user's project.
- **The image has no `devDependencies`.** The `Dockerfile` sets `ENV npm_config_omit=dev` and runs `npm ci`, so the build and every npm install at lint time (plugins from a project's rc, custom rule dependencies) leave them out. Anything `lint.js`, `lint-runner.js` or `bp3-dynamic-rules` `require`s must be in `dependencies`; a module that is only a dev dependency works in local runs and fails in the image. The SBOM is generated with `--omit dev` to match.
- `@BP3/bpmnlint-plugin-bpmn-rules` (source: sibling repo `BP3/bpmnlint-plugin-bpmn-rules`) is pinned in `package.json` so Renovate can track it, and installed during the image build. Rule crashes inside it surface as "Rule error" warnings in the report (`rule-error`), not as failures of this tool.

## Tests

There are no unit tests. `test/integration/integration.spec.js` runs `docker run` against an image and asserts on stdout, using `test/helper.js` (`performContainerTest`). The image is `${IMAGE_NAME:-ghcr.io/bp3/camunda-lint}:${BRANCH_NAME:-main}`, so for local runs build an image first and point the env vars at it:

```bash
IMAGE_NAME=camunda-lint-dev BRANCH_NAME=latest npm run test:integration
```

Fixtures: `test/integration/models/` (one BPMN, one DMN), `test/integration/{bpmn,dmn}-rules/` (custom-rule samples), `test/smoke-test/` (mounted at `/project` for the CI smoke test), `test/zeebe-extensions/` (a valid Camunda 8.8 model with Zeebe extension elements), `test/shared-ids/` (two BPMN and two DMN models with the same element ids), `test/import-warnings/` (a model with an unresolved reference), `test/custom-rule-deps/` (a custom rule with a `package.json`; its test installs `is-number` from npm, so it needs network access), `test/rule-error/` (a custom rule that always throws). Keep new fixtures outside `test/integration/`: some tests mount that whole folder and lint every model in it.

## CI / release

- PRs run `Build branch`: `lint.yml` (`npm ci` + `npm run lint`) then `build-image.yml`. It builds a multi-arch image (`linux/amd64` + `linux/arm64`, arm64 via QEMU on the amd64 runner) with `docker/build-push-action` and pushes it to ghcr.io tagged with the sanitised branch name. Then `test-image` runs as a matrix on native `ubuntu-latest` and `ubuntu-24.04-arm` runners: each pulls the image **by digest** (so a concurrent build of the same branch can't swap it), tags it locally, and runs the smoke test + `npm run test:integration`.
- Pushes to `main` build the image tagged `main`.
- A release is cut by publishing a GitHub Release: `release.yml` copies the existing `main` image to the release tag on GitHub Container Registry and to the release tag and `latest` on Docker Hub, with `docker buildx imagetools create` so both platforms are kept. It does not rebuild. Release tags have no `v` prefix (e.g. `1.3.1`).
- Renovate (`renovate.json`) manages dependencies. Don't name your own branches `renovate/*`; Renovate treats that prefix as its own and may overwrite or delete them. Access to the private package uses the `GH_PACKAGES_TOKEN` secret configured in the Mend portal.
