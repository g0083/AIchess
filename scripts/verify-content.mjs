/**
 * Content verifier.
 *
 * 1. Text integrity. Long Japanese prose is easy to corrupt, so mechanical
 *    checks guard the shipped copy:
 *      - no Unicode replacement character (U+FFFD)
 *      - no kana immediately followed by a long Latin run, which is the
 *        signature of a stray machine word pasted into a Japanese sentence
 *      - no emoji or star symbols (U+2605/U+2606)
 * 2. Chess validity: every FEN parses, every lesson/puzzle/opening/glossary
 *    move sequence is legal and matches SAN strictly.
 *
 * Diagnostics are ASCII-only on purpose: the Windows console mangles Japanese.
 * Run:  npm run verify:content
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const srcDir = resolve(root, 'src');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(srcDir);
const errors = [];

/* ------------------------------------------------------ 1. text integrity */

/** Kana (or any CJK) glued directly to a 4+ letter Latin word. */
const STRAY_LATIN = /[぀-ヿ一-鿿][A-Za-z]{4,}[A-Za-z]*/g;
/** Latin word glued to the start of CJK, e.g. "uidます". */
const STRAY_LATIN2 = /[A-Za-z]{4,}[A-Za-z]*[぀-ヿ]/g;
/** Banned emoji and star symbols (U+2605/U+2606). */
const BANNED_GLYPH = /[\u2605\u2606]|\p{Extended_Pictographic}/gu;

for (const file of files) {
  const rel = relative(root, file);
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const at = `${rel}:${i + 1}`;
      if (line.includes('\uFFFD')) errors.push(`${at} contains U+FFFD`);
      for (const m of line.matchAll(STRAY_LATIN)) {
        errors.push(`${at} stray Latin in Japanese: "${m[0]}"`);
      }
      for (const m of line.matchAll(STRAY_LATIN2)) {
        errors.push(`${at} stray Latin in Japanese: "${m[0]}"`);
      }
      for (const m of line.matchAll(BANNED_GLYPH)) {
        const cp = m[0].codePointAt(0).toString(16).toUpperCase();
        errors.push(`${at} banned emoji/star symbol: U+${cp}`);
      }
    });
}
/* ------------------------------------------------------ 2. chess validity */
async function loadTs(path) {
  const compiled = await build({
    entryPoints: [path],
    bundle: true,
    format: 'esm',
    write: false,
    target: 'es2022',
    platform: 'neutral',
    external: ['chess.js', 'react', 'react-dom'],
  });
  return import(
    'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64')
  );
}

/** Validate LESSONS FENs and strict mv.san === san for task.accept. */
async function checkLessons(modulePath) {
  const abs = join(srcDir, modulePath);
  let mod;
  try {
    mod = await loadTs(abs);
  } catch (e) {
    errors.push(`${modulePath}: failed to load (${e.message})`);
    return;
  }
  const { Chess } = await import('chess.js');
  for (const lesson of mod.LESSONS ?? []) {
    if (!lesson.task) continue;
    let c;
    try {
      c = new Chess(lesson.task.fen);
    } catch {
      errors.push(`${modulePath} lesson ${lesson.id}: bad FEN "${lesson.task.fen}"`);
      continue;
    }
    if (!Array.isArray(lesson.task.accept) || lesson.task.accept.length === 0) {
      errors.push(`${modulePath} lesson ${lesson.id}: empty task.accept`);
      continue;
    }
    for (const san of lesson.task.accept) {
      let mv = null;
      try {
        mv = c.move(san);
      } catch {
        mv = null;
      }
      if (!mv) {
        errors.push(`${modulePath} lesson ${lesson.id}: illegal task.accept "${san}" from ${lesson.task.fen}`);
      } else {
        if (mv.san !== san) {
          errors.push(`${modulePath} lesson ${lesson.id}: task.accept SAN mismatch "${san}" !== "${mv.san}"`);
        }
        c.undo();
      }
    }
  }
}

/** Validate OPENINGS move lines are legal from the starting position. */
async function checkOpenings(modulePath) {
  const abs = join(srcDir, modulePath);
  let mod;
  try {
    mod = await loadTs(abs);
  } catch (e) {
    errors.push(`${modulePath}: failed to load (${e.message})`);
    return;
  }
  const { Chess } = await import('chess.js');
  for (const opening of mod.OPENINGS ?? []) {
    for (let li = 0; li < (opening.lines ?? []).length; li++) {
      const line = opening.lines[li];
      const c = new Chess();
      for (const san of line.moves ?? []) {
        const before = c.fen();
        let mv = null;
        try {
          mv = c.move(san);
        } catch {
          mv = null;
        }
        if (!mv) {
          errors.push(`${modulePath} opening ${opening.id}[${li}]: illegal move "${san}" from ${before}`);
          break;
        }
        if (mv.san !== san) {
          errors.push(`${modulePath} opening ${opening.id}[${li}]: SAN mismatch "${san}" !== "${mv.san}"`);
        }
      }
    }
  }
}

/** Validate GLOSSARY example FENs and solutions. */
async function checkGlossary(modulePath) {
  const abs = join(srcDir, modulePath);
  let mod;
  try {
    mod = await loadTs(abs);
  } catch (e) {
    errors.push(`${modulePath}: failed to load (${e.message})`);
    return;
  }
  const { Chess } = await import('chess.js');
  for (const item of mod.GLOSSARY ?? []) {
    if (!item.example) continue;
    let c;
    try {
      c = new Chess(item.example.fen);
    } catch {
      errors.push(`${modulePath} glossary ${item.en}: bad example.fen "${item.example.fen}"`);
      continue;
    }
    if (typeof item.example.solution === 'string' && item.example.solution.length > 0) {
      let mv = null;
      try {
        mv = c.move(item.example.solution);
      } catch {
        mv = null;
      }
      if (!mv) {
        errors.push(`${modulePath} glossary ${item.en}: illegal example.solution "${item.example.solution}"`);
      } else if (mv.san !== item.example.solution) {
        errors.push(
          `${modulePath} glossary ${item.en}: example.solution SAN mismatch "${item.example.solution}" !== "${mv.san}"`,
        );
      }
    }
  }
}

/** Every puzzle solution (and altSolutions) must be legal and match SAN strictly. */
async function checkPuzzles(modulePath) {
  const abs = join(srcDir, modulePath);
  let mod;
  try {
    mod = await loadTs(abs);
  } catch (e) {
    errors.push(`${modulePath}: failed to load (${e.message})`);
    return;
  }
  const { Chess } = await import('chess.js');
  for (const p of mod.PUZZLES ?? []) {
    let c;
    try {
      c = new Chess(p.fen);
    } catch {
      errors.push(`${modulePath} puzzle ${p.id}: bad FEN "${p.fen}"`);
      continue;
    }
    if (!Array.isArray(p.solution) || p.solution.length === 0) {
      errors.push(`${modulePath} puzzle ${p.id}: empty solution`);
      continue;
    }
    for (const san of p.solution) {
      const before = c.fen();
      let mv = null;
      try {
        mv = c.move(san);
      } catch {
        mv = null;
      }
      if (!mv) {
        errors.push(`${modulePath} puzzle ${p.id}: illegal move "${san}" from ${before}`);
        break;
      }
      if (mv.san !== san) {
        errors.push(`${modulePath} puzzle ${p.id}: SAN mismatch "${san}" !== "${mv.san}"`);
      }
    }
    for (const alt of p.altSolutions ?? []) {
      const altBoard = new Chess(p.fen);
      let mv = null;
      try {
        mv = altBoard.move(alt);
      } catch {
        mv = null;
      }
      if (!mv) {
        errors.push(`${modulePath} puzzle ${p.id}: illegal altSolution "${alt}" from ${p.fen}`);
      } else if (mv.san !== alt) {
        errors.push(`${modulePath} puzzle ${p.id}: altSolution SAN mismatch "${alt}" !== "${mv.san}"`);
      }
    }
  }
}

await checkGlossary('content/glossary.ts');
await checkLessons('content/lessons.ts');
await checkOpenings('content/openings.ts');
await checkPuzzles('content/puzzles.ts');

/* ----------------------------------------------------------------- report */
if (errors.length) {
  console.error(`\n[verify:content] ${errors.length} problem(s)\n`);
  for (const e of errors.slice(0, 60)) console.error('  ' + e);
  if (errors.length > 60) console.error(`  ... and ${errors.length - 60} more`);
  process.exit(1);
}
console.log(`[verify:content] OK - ${files.length} files checked`);