// Makes the home-screen PNG icons from public/favicon.svg.
import {readFileSync} from 'node:fs';
import sharp from 'sharp';

const svg = readFileSync('public/favicon.svg', 'utf8');
const square = svg.replace('rx="104" ', '');
const padded = square.replace('<path', '<g transform="translate(76.8 76.8) scale(.7)"><path').replace('</svg>', '</g></svg>');
for (const [name, size, src] of [['icon-192', 192, svg], ['icon-512', 512, svg], ['apple-touch-icon', 180, square], ['icon-maskable', 512, padded]])
  await sharp(Buffer.from(src)).resize(size, size).png().toFile(`public/${name}.png`);
