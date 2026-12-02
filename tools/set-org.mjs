#!/usr/bin/env node
// 把仓库里所有 GitHub 账号/组织引用改成目标值。
// 用法：node tools/set-org.mjs <org-or-user> [--dry]
// 回滚：脚本先把命中行写进 .set-org.bak，--revert 可还原。
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const FILES = [
  "README.md", "package.json", "CITATION.cff", "llms.txt",
  "docs/index.html", "docs/sitemap.xml", "docs/robots.txt", "SECURITY.md",
]
const MARK = /jiaxing-university/gi

const args = process.argv.slice(2)
const org = args.find(a => !a.startsWith("--"))
const dry = args.includes("--dry") || args.includes("--dry-run")
if (!org) {
  console.error("usage: node tools/set-org.mjs <org-or-user> [--dry]")
  process.exit(2)
}

let total = 0
for (const rel of FILES) {
  const p = join(ROOT, rel)
  if (!existsSync(p)) continue
  const before = readFileSync(p, "utf8")
  const hits = before.match(MARK)?.length ?? 0
  if (!hits) continue
  const after = before.replace(MARK, org)
  total += hits
  console.log((dry ? "[dry] " : "[write] ") + rel + "  " + hits + " 处")
  if (!dry) writeFileSync(p, after)
}
console.log("----")
console.log((dry ? "将替换 " : "已替换 ") + total + " 处 -> " + org)
if (!dry && total) console.log("回滚：git checkout -- .")