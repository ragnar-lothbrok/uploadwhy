// Opens HEIC photos in browsers that have no HEIC support for pictures but can play HEVC video.
// A HEIC photo is a set of square HEVC frames in a box file. The boxes are read here; the browser's own
// video decoder turns the frames into pixels. Nothing is bundled and nothing is loaded.

const u16 = (b, i) => (b[i] << 8) | b[i + 1];
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const name4 = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const number = (b, i, size) => { let n = 0; for (let k = 0; k < size; k++) n = n * 256 + b[i + k]; return n; };

function boxes(b, from, to) {
  const out = [];
  for (let i = from; i + 8 <= to;) {
    let len = u32(b, i), head = 8;
    if (len === 1) { len = number(b, i + 8, 8); head = 16; }
    if (len === 0) len = to - i;
    if (len < head || i + len > to) break;
    out.push({ type: name4(b, i + 4), at: i + head, end: i + len });
    i += len;
  }
  return out;
}

/** Reads the box structure: { main, tiles, columns, rows, width, height, turns, mirror, config, wide } or null. */
export function readHeic(b) {
  const meta = boxes(b, 0, b.length).find((x) => x.type === 'meta');
  if (!meta) return null;
  const parts = Object.fromEntries(boxes(b, meta.at + 4, meta.end).map((x) => [x.type, x]));
  if (!parts.pitm || !parts.iinf || !parts.iloc || !parts.iprp) return null;
  const main = b[parts.pitm.at] ? u32(b, parts.pitm.at + 4) : u16(b, parts.pitm.at + 4);

  const kinds = new Map();
  for (const x of boxes(b, parts.iinf.at + (b[parts.iinf.at] ? 8 : 6), parts.iinf.end)) {
    if (x.type !== 'infe' || b[x.at] < 2) continue;
    const long = b[x.at] > 2;
    kinds.set(long ? u32(b, x.at + 4) : u16(b, x.at + 4), name4(b, x.at + (long ? 10 : 8)));
  }

  // Where the bytes of each item are.
  const places = new Map();
  {
    let i = parts.iloc.at;
    const version = b[i], sizes = u16(b, i + 4);
    const [offset, length, base, index] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, version ? sizes & 15 : 0];
    let count = version < 2 ? u16(b, i + 6) : u32(b, i + 6);
    i += version < 2 ? 8 : 10;
    while (count-- > 0 && i < parts.iloc.end) {
      const id = version < 2 ? u16(b, i) : u32(b, i);
      i += version < 2 ? 2 : 4;
      const method = version ? u16(b, i) & 15 : 0;
      i += version ? 4 : 2;
      const start = number(b, i, base);
      const extents = u16(b, i + base);
      i += base + 2;
      const list = [];
      for (let k = 0; k < extents; k++) {
        i += index;
        list.push([start + number(b, i, offset), number(b, i + offset, length)]);
        i += offset + length;
      }
      places.set(id, { method, list });
    }
  }
  const bytesOf = (id) => {
    const p = places.get(id);
    const from = p?.method === 1 ? parts.idat?.at : 0;
    if (!p || p.method > 1 || from === undefined) return null;
    const pieces = p.list.map(([at, len]) => b.subarray(from + at, from + at + len));
    const all = new Uint8Array(pieces.reduce((n, x) => n + x.length, 0));
    pieces.reduce((n, x) => { all.set(x, n); return n + x.length; }, 0);
    return all;
  };

  const inside = boxes(b, parts.iprp.at, parts.iprp.end);
  const shelf = inside.find((x) => x.type === 'ipco');
  const properties = shelf ? boxes(b, shelf.at, shelf.end) : [];
  const owned = new Map();
  for (const x of inside.filter((y) => y.type === 'ipma')) {
    const long = b[x.at] > 0, wide = b[x.at + 3] & 1;
    let i = x.at + 8;
    for (let n = u32(b, x.at + 4); n > 0 && i < x.end; n--) {
      const id = long ? u32(b, i) : u16(b, i);
      i += long ? 4 : 2;
      const list = [];
      for (let k = b[i++]; k > 0; k--) {
        list.push(properties[(wide ? u16(b, i) & 0x7fff : b[i] & 0x7f) - 1]);
        i += wide ? 2 : 1;
      }
      owned.set(id, list.filter(Boolean));
    }
  }
  const property = (id, type) => owned.get(id)?.find((x) => x.type === type);

  const size = property(main, 'ispe');
  if (!size) return null;
  let out = { tiles: [main], columns: 1, rows: 1, width: u32(b, size.at + 4), height: u32(b, size.at + 8) };
  if (kinds.get(main) === 'grid') {
    const grid = bytesOf(main);
    const big = parts.iref && b[parts.iref.at] > 0;
    const ref = parts.iref && boxes(b, parts.iref.at + 4, parts.iref.end).find((x) => x.type === 'dimg' && (big ? u32(b, x.at) : u16(b, x.at)) === main);
    if (!grid || grid.length < 8 || !ref) return null;
    const step = big ? 4 : 2;
    const tiles = Array.from({ length: u16(b, ref.at + step) }, (_, k) => number(b, ref.at + step + 2 + k * step, step));
    const wide = grid[1] & 1;
    out = { tiles, rows: grid[2] + 1, columns: grid[3] + 1, width: wide ? u32(grid, 4) : u16(grid, 4), height: wide ? u32(grid, 8) : u16(grid, 6) };
    if (tiles.length !== out.rows * out.columns) return null;
  } else if (kinds.get(main) !== 'hvc1') return null;

  const config = property(out.tiles[0], 'hvcC');
  const tile = property(out.tiles[0], 'ispe');
  if (!config || !tile || out.tiles.some((id) => kinds.get(id) !== 'hvc1')) return null;
  const turn = property(main, 'irot'), flip = property(main, 'imir');
  const colour = property(main, 'colr') || property(out.tiles[0], 'colr');
  return {
    ...out, tileWidth: u32(b, tile.at + 4), tileHeight: u32(b, tile.at + 8),
    config: b.slice(config.at, config.end), data: out.tiles.map(bytesOf),
    turns: turn ? b[turn.at] & 3 : 0, mirror: flip ? 1 + (b[flip.at] & 1) : 0,
    // Phones save photos in the wider Display P3 colours and name that in the colour profile.
    wide: !!colour && /D.?i.?s.?p.?l.?a.?y.? .?P.?3/.test(new TextDecoder('latin1').decode(b.subarray(colour.at, Math.min(colour.end, colour.at + 4096)))),
  };
}

/** The name a browser knows this kind of HEVC by, such as hvc1.3.70.L90.b0. */
export function codecName(c) {
  let flags = u32(c, 2), turned = 0;
  for (let i = 0; i < 32; i++) { turned = ((turned << 1) | (flags & 1)) >>> 0; flags >>>= 1; }
  const limits = [...c.subarray(6, 12)];
  while (limits.length && !limits.at(-1)) limits.pop();
  return ['hvc1', `${['', 'A', 'B', 'C'][c[1] >> 6]}${c[1] & 31}`, turned.toString(16), `${c[1] & 32 ? 'H' : 'L'}${c[12]}`, ...limits.map((x) => x.toString(16))].join('.');
}

/** Returns an ImageBitmap the right way up, or null when this browser cannot do it. */
export async function decodeHeic(bytes) {
  if (!globalThis.VideoDecoder) return null;
  let decoder;
  try {
    const h = readHeic(bytes);
    if (!h || h.width * h.height > 2e8 || h.data.some((x) => !x?.length)) return null;
    const settings = { codec: codecName(h.config), description: h.config, codedWidth: h.tileWidth, codedHeight: h.tileHeight };
    const wanted = (await Promise.all(['prefer-hardware', 'no-preference'].map(async (hardwareAcceleration) => {
      const config = { ...settings, hardwareAcceleration };
      return (await VideoDecoder.isConfigSupported(config)).supported ? config : null;
    }))).find(Boolean);
    if (!wanted) return null;

    const canvas = new OffscreenCanvas(h.width, h.height);
    const x = canvas.getContext('2d', { colorSpace: h.wide ? 'display-p3' : 'srgb' });
    let drawn = 0;
    await new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error('timeout')), 20000);
      const end = (then) => (v) => { clearTimeout(late); then(v); };
      decoder = new VideoDecoder({
        output: (frame) => {
          const n = frame.timestamp;
          x.drawImage(frame, (n % h.columns) * h.tileWidth, Math.floor(n / h.columns) * h.tileHeight);
          frame.close();
          drawn++;
        },
        error: end(reject),
      });
      decoder.configure(wanted);
      h.data.forEach((data, timestamp) => decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp, data })));
      decoder.flush().then(end(resolve), end(reject));
    });
    if (drawn !== h.data.length) return null;
    if (!h.turns && !h.mirror) return await createImageBitmap(canvas);

    // Quarter turns go to the left. Phones store only a turn. A mirror, if there is one, comes first.
    const side = h.turns & 1;
    const upright = new OffscreenCanvas(side ? h.height : h.width, side ? h.width : h.height);
    const y = upright.getContext('2d', { colorSpace: h.wide ? 'display-p3' : 'srgb' });
    y.translate(upright.width / 2, upright.height / 2);
    y.rotate((-h.turns * Math.PI) / 2);
    if (h.mirror) y.scale(h.mirror === 2 ? 1 : -1, h.mirror === 2 ? -1 : 1);
    y.drawImage(canvas, -h.width / 2, -h.height / 2);
    return await createImageBitmap(upright);
  } catch {
    return null;
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close();
  }
}
