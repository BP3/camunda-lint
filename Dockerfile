############################################################################
#
# Licensed Materials - Property of BP3
#
# Camunda Lint (camunda-lint)
#
# Copyright © BP3 Global Inc. 2025. All Rights Reserved.
# This software is subject to copyright protection under
# the laws of the United States and other countries.
#
############################################################################

# Don't name an Alpine version here (e.g. -alpine3.24): Node stops publishing tags for older Alpine versions,
# and Renovate then finds no newer tag to offer, so the Node version gets stuck.
FROM node:24.24.0-alpine

# This creates /app and sets it as the working directory
WORKDIR /app

# Add the bp3 user and group - using 1001 because node's is already using 1000 - and install the Camunda lint global packages and create /app and set folder ownership
RUN addgroup --gid 1001 bp3 && \
    adduser --uid 1001 --ingroup bp3 --home /home/bp3user --shell /bin/bash --disabled-password bp3user && \
    chown -R bp3user:bp3 /usr/local/lib/node_modules && \
    chown -R bp3user:bp3 /usr/local/bin && \
    chown -R bp3user:bp3 /app

USER bp3user

COPY --chown=bp3user:bp3 --chmod=755 .npmrc /home/bp3user/.npmrc
COPY --chown=bp3user:bp3 --chmod=755 ["docker-entrypoint.sh", "l*.js", "package*.js*", ".npmrc", "camunda-lint-sbom.json", "/app/" ]
COPY --chown=bp3user:bp3 --chmod=755 bp3-dynamic-rules/ /app/bp3-dynamic-rules/

# Leave out the devDependencies (eslint, mocha, ...): they are only for working on this repo.
# Set as an environment variable, not just a flag, so that the npm installs camunda-lint runs at lint time
# (plugins named in a project's lintrc, custom rule dependencies) leave them out too.
ENV npm_config_omit=dev

# As this is now a node workspace, this installs all the dependencies for child folders also
# NOTE: @BP3/bpmnlint-plugin-bpmn-rules is a private package, so the GH_TOKEN secret is needed for the install. Its version is pinned in package.json / package-lock.json (updated by Renovate)
RUN --mount=type=secret,id=GH_TOKEN,uid=1001 \
    export GITHUB_TOKEN=$(cat /run/secrets/GH_TOKEN | tr -d '\r\n') && \
    npm ci

WORKDIR /project

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["help"]
