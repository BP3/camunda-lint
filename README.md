# Camunda Lint

**Automated quality checks for Camunda process and decision models.**

camunda-lint checks your BPMN and DMN models against a configurable set of rules, in your CI/CD pipeline or on your own machine. It finds structural mistakes, unclear naming and Camunda-specific problems before a model is deployed.

## Why use it?

- **Find problems early.** Get feedback on every change, before testing or production.
- **Apply one standard.** Use the same rules across projects and teams.
- **Free up reviewers.** Let automation handle the routine checks, so reviews can focus on business logic.

## What's included

- [bpmnlint](https://github.com/bpmn-io/bpmnlint) and [dmnlint](https://github.com/bpmn-io/dmnlint) in one Docker image, for amd64 and arm64
- [BP3's BPMN rules](https://github.com/BP3/bpmnlint-plugin-bpmn-rules/wiki) for Camunda, on by default
- [Camunda's compatibility rules](https://github.com/camunda/bpmnlint-plugin-camunda-compat), which you turn on for your Camunda version
- Support for your own rules
- Reports in JSON, HTML or JUnit format
- A software bill of materials (SBOM) for security and compliance reviews

## Quick start

From the root folder of your project, run:

```shell
docker run -it --rm \
    --mount type=bind,src="$PWD",dst=/project \
        bp3global/camunda-lint lint
```

This checks every `.bpmn` and `.dmn` file in the project. The run fails if it finds errors; warnings are reported but don't fail it.

See the [Wiki](https://github.com/BP3/camunda-lint/wiki) to configure rules, add your own and choose report formats.

## Development

### NPM Registry
1. Create a [Personal Access Token (classic)](https://github.com/settings/tokens) with `read:packages` access
2. Edit your `~/.npmrc` file and add your token as `//npm.pkg.github.com/:_authToken=<TOKEN>`

[GitHub docs about npm registry access](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry)

### Build the image
`build.sh` installs the dependencies, generates the SBOM (`camunda-lint-sbom.json`, which the image needs) and builds the image. It reads the token from `GITHUB_TOKEN`, or pass it with `-t <TOKEN>`.

```shell
./build.sh -i camunda-lint-dev:latest
```

```shell
docker run -it --rm camunda-lint-dev:latest help
```
