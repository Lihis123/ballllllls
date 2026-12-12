// Generates docs/BLOCK_CATALOGUE.md from src/blocks.js (source of truth).
import { writeFileSync, mkdirSync } from 'node:fs';
import { BLOCKS } from '../src/blocks.js';

let md = '# BALLLLLLLS! — The 100 Blocks\n\n';
md += 'Every block type in the game, generated from `src/blocks.js`. Mirrors, portals and gates (ids 31–60) are indestructible utilities: they do not need to be destroyed to win a level — every other block does.\n\n';
md += '| # | Name | Family | HP | Score | Effect |\n|---|---|---|---|---|---|\n';
for (const b of BLOCKS) {
  const hp = b.utility ? '∞ (utility)' : `${b.hp}${b.fx.shield ? ` + ${b.fx.shield} shield` : ''}`;
  md += `| ${b.id} | ${b.name.replace(/\\/g, '\\\\')} | ${b.family} | ${hp} | ${b.utility ? '—' : b.score} | ${b.desc} |\n`;
}
mkdirSync(new URL('../docs', import.meta.url), { recursive: true });
writeFileSync(new URL('../docs/BLOCK_CATALOGUE.md', import.meta.url), md);
writeFileSync(new URL('./blocks_export.json', import.meta.url), JSON.stringify(BLOCKS));
console.log(`wrote docs/BLOCK_CATALOGUE.md + tools/blocks_export.json (${BLOCKS.length} blocks)`);
