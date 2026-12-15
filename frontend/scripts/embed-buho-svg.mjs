import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brand = path.join(root, 'public', 'brand');
const pub = path.join(root, 'public');

function writeEmbedded(pngPath, svgPath, size) {
  const b64 = fs.readFileSync(pngPath).toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="BUHO">
  <image href="data:image/png;base64,${b64}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>
</svg>
`;
  fs.writeFileSync(svgPath, svg);
  console.log('wrote', path.relative(root, svgPath), fs.statSync(svgPath).size);
}

writeEmbedded(path.join(brand, 'buho-mark.png'), path.join(brand, 'buho-mark.svg'), 1024);
writeEmbedded(path.join(brand, 'buho-icon-64.png'), path.join(pub, 'favicon.svg'), 64);
