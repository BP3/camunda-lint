# Camunda Lint

Please refer to the [Wiki](https://github.com/BP3/camunda-lint/wiki) for information on how to use Camunda Lint.


# Development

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