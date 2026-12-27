#!/bin/sh
set -eu
cd "$(dirname "$0")/../formal"
jar="${TLA_JAR:-$HOME/Downloads/tla2tools.jar}"
java="${JAVA_HOME:+$JAVA_HOME/bin/}java"
if [ -z "${JAVA_HOME:-}" ] && [ -x /opt/homebrew/opt/openjdk/bin/java ]; then
  java=/opt/homebrew/opt/openjdk/bin/java
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for model in Checkpoint Game; do
  "$java" -Xmx768m -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 2 -noGenerateSpecTE -metadir "$work/$model" "$model.tla"
done
