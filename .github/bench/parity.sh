#!/usr/bin/env bash
# Lints the same tree with ESLint and bun lint and compares rule+location, with seeded violations
# so a silently skipped rule shows up as a difference.
set -uo pipefail
out=$1
root=$PWD
cat > apps/frontend/src/components/bench-seed.tsx <<'TSX'
'use client';
import { useEffect, useState } from 'react';
import { Box, Button, Text } from '@mantine/core';
import { unusedImport } from 'node:fs';

async function save(): Promise<number> { return 1; }

export function BenchSeed({ html, items }: { html: string; items: string[] }) {
    const [count, setCount] = useState(0);
    let neverReassigned = items.length;
    const anything: any = JSON.parse(html);
    const unsafe = anything.foo.bar;
    const key = items[0]!;
    const lookup: Record<string, unknown> = {};
    save();
    if (count == 1) console.log(lookup[key]);
    if (items) eval(html);
    useEffect(() => { setCount(count + 1); }, []);
    if (count > 2) { useState(1); }
    const pattern = new RegExp(html);
    return (
        <Box className="p-2 p-4">
            <div onClick={async () => { await save(); }}>{unsafe}{String(pattern)}</div>
            <Button radius="md" color="#ff0000">x</Button>
            <a href="/beheer" target="_blank">it's</a>
            <img src="/x.png" />
            <Text dangerouslySetInnerHTML={{ __html: html }} />
            {items.map((item) => <Text>{item}{neverReassigned}</Text>)}
        </Box>
    );
}
TSX
cat > apps/services/finance-service/src/bench-seed.ts <<'TS'
import { readFile } from 'node:fs/promises';
async function work(): Promise<void> { await Promise.resolve(); }
export function seed(input: string, map: Record<string, string>) {
    work();
    let fixed = 1;
    if (input == '1') console.warn(map[input]);
    if (input) { throw 'nope'; }
    [1].forEach(async () => { await work(); });
    await5(readFile(input));
    return fixed;
}
async function await5(value: unknown) { await 5; return value; }
TS
status=0
for dir in apps/frontend apps/services/finance-service; do
  name=$(basename "$dir")
  cd "$root/$dir"
  bunx eslint -f json -o "$out/$name-eslint.json" src
  bun lint --no-script -f json -o "$out/$name-bun.json" src
  for tool in eslint bun; do
    jq -r --arg root "$PWD/" '.[] | .filePath as $f | .messages[] | "\($f | ltrimstr($root)):\(.line):\(.column) \(.ruleId)"' \
      "$out/$name-$tool.json" | sort > "$out/$name-$tool.txt"
  done
  echo "PARITY $name eslint=$(wc -l < "$out/$name-eslint.txt") bun=$(wc -l < "$out/$name-bun.txt")"
  diff "$out/$name-eslint.txt" "$out/$name-bun.txt" && echo "PARITY $name identical" || status=1
done
exit $status
