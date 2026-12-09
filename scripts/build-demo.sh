#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d "$PWD/.pages-build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/app"
cp app/*.tsx app/*.ts app/globals.css "$stage/app/"
cp package.json postcss.config.mjs tsconfig.json "$stage/"
cat > "$stage/app/page.tsx" <<'PAGE'
import Chat from "./chat-loader";
export default function Page() { return <Chat initialModel="gpt-5.4" demo />; }
PAGE
echo 'export default { output: "export", basePath: "/plain-chatbot", trailingSlash: true };' > "$stage/next.config.mjs"
node_modules/.bin/next build "$stage" --webpack
mkdir -p docs
cp -R "$stage/out/." docs/
touch docs/.nojekyll
