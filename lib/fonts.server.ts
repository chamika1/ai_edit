export function readFontFamily(data: Buffer) {
  if (data.length < 12 || !['00010000', '4f54544f', '74727565'].includes(data.toString('hex', 0, 4))) {
    throw new Error('Upload a valid TTF or OTF font.');
  }
  const tables = data.readUInt16BE(4);
  if (12 + tables * 16 > data.length) throw new Error('The font table is incomplete.');
  const names: { label: string; priority: number }[] = [];
  for (let index = 0; index < tables; index++) {
    const table = 12 + index * 16;
    if (data.toString('ascii', table, table + 4) !== 'name') continue;
    const start = data.readUInt32BE(table + 8);
    const length = data.readUInt32BE(table + 12);
    if (length < 6 || start + length > data.length) break;
    const strings = data.readUInt16BE(start + 4);
    const count = data.readUInt16BE(start + 2);
    if (count > 4000 || 6 + count * 12 > length || strings > length) break;
    for (let record = 0; record < count; record++) {
      const row = start + 6 + record * 12;
      const platform = data.readUInt16BE(row);
      const language = data.readUInt16BE(row + 4);
      const type = data.readUInt16BE(row + 6);
      if ((type !== 16 && type !== 1) || (platform !== 3 && platform !== 0 && platform !== 1)) continue;
      const size = data.readUInt16BE(row + 8);
      const offset = strings + data.readUInt16BE(row + 10);
      if (!size || offset + size > length || size > 512) continue;
      const value = data.subarray(start + offset, start + offset + size);
      if (platform !== 1 && size % 2) continue;
      const label = (platform === 1 ? value.toString('latin1') : Buffer.from(value).swap16().toString('utf16le'))
        .trim().replace(/[^\p{L}\p{M}\p{N} ._\-]/gu, '').slice(0, 100);
      if (label) names.push({ label, priority: (type === 16 ? 8 : 0) + (language === 0x0409 ? 4 : 0) + (platform === 3 ? 2 : 0) });
    }
    break;
  }
  names.sort((a, b) => b.priority - a.priority);
  if (!names[0]) throw new Error('The font has no readable family name.');
  return names[0].label;
}
