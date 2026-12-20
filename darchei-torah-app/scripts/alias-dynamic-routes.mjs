import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');

const aliases = [
  ['rabbis/[id].html', 'rabbis/_id.html'],
  ['categories/[id].html', 'categories/_id.html'],
  ['printable/[id].html', 'printable/_id.html'],
  ['collections/[id].html', 'collections/_id.html'],
  ['recordings/[id].html', 'recordings/_id.html'],
  ['[hotline].html', '_hotline.html'],
];

for (const [sourceRel, targetRel] of aliases) {
  const sourcePath = path.join(distDir, sourceRel);
  const targetPath = path.join(distDir, targetRel);
  if (fs.existsSync(sourcePath)) {
    fs.copyFileSync(sourcePath, targetPath);
  }
}

// Serve Shivti's styled +not-found page instead of a raw Vercel 404 on unknown paths.
const notFoundSrc = path.join(distDir, '+not-found.html');
const notFoundDst = path.join(distDir, '404.html');
if (fs.existsSync(notFoundSrc)) {
  fs.copyFileSync(notFoundSrc, notFoundDst);
}
