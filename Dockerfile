# Proximity Tutor in a container: the fallback for a computer that can't run it directly.
# install.sh and install.cmd build it when the direct install can't finish, or when given --docker;
# start.sh and start.cmd run it. The AI tools are inside the image, so Claude Code and Codex need
# logging in to once inside it (./start.sh --login claude). Logins and learner data stay in the
# proximity-tutor-home volume, so a rebuilt image keeps them.

# The same installer a student runs: Node.js 24 into .node/, the packages, and the built page.
FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN ./install.sh --yes

# The server needs only Node.js, its own source, and the built page; no packages.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/.node .node
COPY --from=build /app/dist dist
COPY --from=build /app/src src
COPY --from=build /app/package.json .
ENV PATH=/app/.node/bin:$PATH

# The versions verified with the tutor (CLAUDE.md, "Headless CLI behavior").
ARG CLAUDE_CODE_VERSION=2.1.339
ARG CODEX_VERSION=0.164.0
ARG OPENCODE_VERSION=1.18.31
# npm runs a package's install script only when allowed; these two finish their setup in theirs.
RUN npm install --global --no-audit --no-fund --no-update-notifier --allow-scripts=@anthropic-ai/claude-code,opencode-ai \
      @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} @openai/codex@${CODEX_VERSION} opencode-ai@${OPENCODE_VERSION} \
    && npm cache clean --force

# Until the learner picks a tool, start on opencode: Claude Code and Codex need a login first.
ENV PROXIMITY_TUTOR_RUNNER=opencode
# The image's ordinary user; its home is the volume.
USER ubuntu
EXPOSE 4747
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts", "--host", "0.0.0.0"]
