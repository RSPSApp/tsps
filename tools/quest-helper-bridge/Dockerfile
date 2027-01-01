# ---- Stage 1: Build the Quest Helper bridge with JDK 21 + Gradle ----
FROM eclipse-temurin:21-jdk-jammy AS builder

# git is required by build.gradle's verifyPinnedSource task
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy Gradle wrapper and bridge metadata first for better layer caching
COPY gradlew gradlew.bat build.gradle settings.gradle gradle.properties gradle.lockfile resolved-runtime.txt UPSTREAM-LICENSE README.md ./
COPY gradle ./gradle
COPY src ./src

# Clone Zoinkwiz/quest-helper at the exact pinned commit verified by build.gradle
ARG QUEST_HELPER_COMMIT=06da90f982518a093f2fe1c9cfac5547fa7053d3
RUN git init quest-helper-upstream \
    && git -C quest-helper-upstream remote add origin https://github.com/Zoinkwiz/quest-helper.git \
    && git -C quest-helper-upstream fetch --depth 1 origin "${QUEST_HELPER_COMMIT}" \
    && git -C quest-helper-upstream checkout FETCH_HEAD

# Make gradlew executable (in case it was committed/edited on Windows) and build the distribution
RUN chmod +x gradlew \
    && ./gradlew --no-daemon installDist

# ---- Stage 2: Slim JRE 21 runtime image ----
FROM eclipse-temurin:21-jre-jammy AS runtime

RUN groupadd --system bridge && useradd --system --gid bridge bridge

WORKDIR /opt/quest-helper-bridge
COPY --from=builder /app/build/install/offline-quest-helper-bridge/ ./

# Sensible defaults for shared hosting; override via environment
ENV QUEST_HELPER_PORT=16471
ENV QUEST_HELPER_BIND=0.0.0.0
ENV JAVA_TOOL_OPTIONS="-Xmx1024m -Djava.awt.headless=true"

USER bridge
EXPOSE 16471

# Fail fast if QUEST_HELPER_TOKEN is missing or shorter than 24 characters
ENTRYPOINT ["/bin/sh", "-c", "if [ -z \"${QUEST_HELPER_TOKEN:-}\" ] || [ ${#QUEST_HELPER_TOKEN} -lt 24 ]; then echo 'ERROR: QUEST_HELPER_TOKEN must be set and at least 24 characters long.' >&2; exit 1; fi; exec /opt/quest-helper-bridge/bin/offline-quest-helper-bridge"]
