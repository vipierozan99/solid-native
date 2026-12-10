// Copies the repo's docs/*.md into Starlight's content folder, so docs/ stays the one source
// that reads well on GitHub and in an editor. Per page it:
// - turns the leading "# Title" into frontmatter (title, and the first paragraph as description);
// - turns mentions of other docs ("docs/animated.md", "docs/architecture.md §6", markdown links
//   to "x.md") into links to the site's pages, with "§N" pointing at the numbered heading.
// Pages not on the site (PRIVATE) link to the file on GitHub instead. Code is left alone.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';
import { BASE, REPO } from '../site.config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../../../docs');
const out = join(here, '../src/content/docs/guide');

// Working notes and plans: kept in the repo, not published.
const PRIVATE = new Set([
  'refactor-plan',
  'devtools-plan',
  'styling-plan',
  'upstream-issues',
  'state-access-plan',
]);

const files = readdirSync(src).filter((f) => f.endsWith('.md'));
const names = new Set(files.map((f) => f.slice(0, -3)));

// For "§6" / "§6.2": the slug of the heading that starts with that number, per page.
const sections = new Map();
for (const f of files) {
  const slugger = new GithubSlugger();
  const map = new Map();
  for (const line of readFileSync(join(src, f), 'utf8').split('\n')) {
    const m = /^#{2,6}\s+(.*)$/.exec(line);
    if (!m) continue;
    const slug = slugger.slug(m[1]);
    const num = /^(\d+(?:\.\d+)*)\.?\s/.exec(m[1]);
    if (num && !map.has(num[1])) map.set(num[1], slug);
  }
  sections.set(f.slice(0, -3), map);
}

function href(name, section) {
  const anchor = section && sections.get(name)?.get(section.replace(/\.$/, ''));
  const hash = anchor ? `#${anchor}` : '';
  if (PRIVATE.has(name)) return `${REPO}/blob/main/docs/${name}.md${hash}`;
  return `${BASE}guide/${name}/${hash}`;
}

// Markdown link | inline code | a plain mention of a doc, optionally followed by "§N".
const token =
  /(\[[^\]]*\]\()((?:\.\/|docs\/)?([a-z0-9-]+)\.md(#[^)]*)?)\)|(`+)[\s\S]*?\5|(?<![\w/.-])(?:docs\/)?([a-z0-9-]+)\.md(?:(\s+§\s?)(\d+(?:\.\d+)*))?(?![\w/])/g;

function linkify(text) {
  return text.replace(token, (all, open, _target, linkName, linkHash, ticks, name, gap, section) => {
    if (open) {
      if (!names.has(linkName)) return all;
      const h = href(linkName);
      return `${open}${linkHash && !PRIVATE.has(linkName) ? h + linkHash : h})`;
    }
    if (ticks || !names.has(name)) return all;
    const label = all;
    return `[${label}](${href(name, section)})`;
  });
}

function convert(name, body) {
  const lines = body.split('\n');
  const h1 = lines.findIndex((l) => /^# /.test(l));
  const title = h1 >= 0 ? lines[h1].slice(2).trim() : name;
  const rest = h1 >= 0 ? lines.slice(h1 + 1) : lines;

  const para = [];
  for (const l of rest) {
    if (!l.trim()) { if (para.length) break; continue; }
    if (/^[#|`>-]/.test(l)) break;
    para.push(l.trim());
  }
  const description = para
    .join(' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`/g, '');

  // Linkify outside fenced code blocks only.
  const parts = rest.join('\n').split(/(^```[\s\S]*?^```)/m);
  const md = parts.map((p, i) => (i % 2 ? p : linkify(p))).join('');

  const fm = [
    '---',
    `title: ${JSON.stringify(title)}`,
    ...(description ? [`description: ${JSON.stringify(description)}`] : []),
    `editUrl: ${JSON.stringify(`${REPO}/edit/main/docs/${name}.md`)}`,
    '---',
    '',
    `<!-- Generated from docs/${name}.md by apps/docs/scripts/sync-docs.mjs. Edit that file. -->`,
  ];
  return fm.join('\n') + '\n' + md.replace(/^\n*/, '\n');
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of files) {
  const name = f.slice(0, -3);
  if (PRIVATE.has(name)) continue;
  writeFileSync(join(out, name + '.md'), convert(name, readFileSync(join(src, f), 'utf8')));
}
console.log(`synced ${files.length - PRIVATE.size} docs into src/content/docs/guide`);
