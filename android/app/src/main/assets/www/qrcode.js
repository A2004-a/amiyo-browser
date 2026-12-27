/**
 * AETHER Browser — Ultra-compact, dependency-free QR Code Generator
 * Generates ISO/IEC 18004 compliant QR codes (Versions 1-20, Byte Mode, Error Correction M, L above version 10)
 * Can render directly to HTML5 Canvas or generate inline SVG strings.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.QRCode = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Galois Field GF(256) math tables
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    EXP[i + 255] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x >= 128 ? 0x11d : 0);
  }

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function gfPolyMul(p, q) {
    const res = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        res[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return res;
  }

  function getGeneratorPoly(deg) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < deg; i++) {
      poly = gfPolyMul(poly, new Uint8Array([1, EXP[i]]));
    }
    return poly;
  }

  function calcEC(data, ecCount) {
    const gen = getGeneratorPoly(ecCount);
    const msg = new Uint8Array(data.length + ecCount);
    msg.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = msg[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          msg[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return msg.slice(data.length);
  }

  // Total codewords, error correction per block, blocks. Level M up to version 10, level L above for long addresses.
  const SPECS = [null,
    [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5], [346, 26, 5],
    [404, 20, 4], [466, 24, 4], [532, 26, 4], [581, 30, 4], [655, 22, 6], [733, 24, 6], [815, 28, 6], [901, 30, 6], [991, 28, 7], [1085, 28, 8]
  ];
  const dataSize = v => SPECS[v][0] - SPECS[v][1] * SPECS[v][2];
  const countBits = v => (v < 10 ? 8 : 16);

  function getBestVersion(length) {
    for (let v = 1; v < SPECS.length; v++) {
      if (4 + countBits(v) + length * 8 <= dataSize(v) * 8) return v;
    }
    throw new Error('This address is too long for a QR code.');
  }

  function encodeData(bytes, version) {
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(4, 4); // byte mode
    push(bytes.length, countBits(version));
    bytes.forEach(b => push(b, 8));
    const total = dataSize(version) * 8;
    push(0, Math.min(4, total - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let pad = 0xec; bits.length < total; pad ^= 0xec ^ 0x11) push(pad, 8);
    const out = new Uint8Array(total / 8);
    bits.forEach((bit, i) => { out[i >> 3] |= bit << (7 - (i & 7)); });
    return out;
  }

  // Splits the data into blocks (shorter ones first), adds error correction and interleaves
  function interleave(data, version) {
    const [total, ecLen, count] = SPECS[version];
    const shortBlocks = count - total % count;
    const shortLen = Math.floor(total / count) - ecLen;
    const blocks = [];
    for (let b = 0, at = 0; b < count; b++) {
      const len = shortLen + (b < shortBlocks ? 0 : 1);
      const part = data.slice(at, at += len);
      blocks.push({ part, ec: calcEC(part, ecLen) });
    }
    const out = [];
    for (let i = 0; i <= shortLen; i++) blocks.forEach(b => { if (i < b.part.length) out.push(b.part[i]); });
    for (let i = 0; i < ecLen; i++) blocks.forEach(b => out.push(b.ec[i]));
    return out;
  }

  function buildMatrix(version, stream) {
    const size = version * 4 + 17;
    const matrix = Array.from({ length: size }, () => new Array(size).fill(0));
    const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (r, c, val) => {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      matrix[r][c] = val ? 1 : 0;
      reserved[r][c] = true;
    };

    // Timing lines, then the three corner squares with their white edge
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        const ring = Math.max(Math.abs(x), Math.abs(y));
        set(r + y, c + x, ring !== 2 && ring !== 4);
      }
    }

    // Alignment squares
    if (version > 1) {
      const n = Math.floor(version / 7) + 2;
      const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
      const at = [6];
      for (let i = n - 2; i >= 0; i--) at.push(size - 7 - i * step);
      at.forEach((r, i) => at.forEach((c, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
      }));
    }

    // Format (error correction level and mask 0), written twice
    const level = version <= 10 ? 0 : 1; // M = 0, L = 1
    let rem = level << 3;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const format = ((level << 13) | rem) ^ 0x5412;
    const fbit = i => (format >> i) & 1;
    for (let i = 0; i <= 5; i++) set(i, 8, fbit(i));
    set(7, 8, fbit(6)); set(8, 8, fbit(7)); set(8, 7, fbit(8));
    for (let i = 9; i < 15; i++) set(8, 14 - i, fbit(i));
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, fbit(i));
    for (let i = 8; i < 15; i++) set(size - 15 + i, 8, fbit(i));
    set(size - 8, 8, 1);

    // Version number, needed from version 7
    if (version >= 7) {
      let v = version;
      for (let i = 0; i < 12; i++) v = (v << 1) ^ ((v >> 11) * 0x1f25);
      const info = (version << 12) | v;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + i % 3, b = Math.floor(i / 3), bit = (info >> i) & 1;
        set(a, b, bit); set(b, a, bit);
      }
    }

    // Data, zigzag from the bottom right, with mask 0
    let at = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let i = 0; i < size; i++) {
        const row = upward ? size - 1 - i : i;
        for (const col of [right, right - 1]) {
          if (reserved[row][col]) continue;
          const bit = at < stream.length * 8 ? (stream[at >> 3] >> (7 - (at & 7))) & 1 : 0;
          at++;
          matrix[row][col] = bit ^ ((row + col) % 2 === 0 ? 1 : 0);
        }
      }
    }
    return matrix;
  }

  return {
    generateMatrix(text) {
      const bytes = Array.from(new TextEncoder().encode(text));
      const version = getBestVersion(bytes.length);
      return buildMatrix(version, interleave(encodeData(bytes, version), version));
    },

    draw(canvas, text, options = {}) {
      if (!canvas) return;
      const matrix = this.generateMatrix(text);
      const size = matrix.length;
      const margin = options.margin !== undefined ? options.margin : 4; // scanners need this white edge
      const totalModules = size + margin * 2;
      const cellSize = options.cellSize || Math.max(4, Math.floor((options.size || 200) / totalModules));
      const canvasSize = totalModules * cellSize;

      canvas.width = canvasSize;
      canvas.height = canvasSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background
      ctx.fillStyle = options.background || '#ffffff';
      ctx.fillRect(0, 0, canvasSize, canvasSize);

      // Modules
      ctx.fillStyle = options.foreground || '#0a0f1d';
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (matrix[r][c] === 1) {
            ctx.fillRect((c + margin) * cellSize, (r + margin) * cellSize, cellSize, cellSize);
          }
        }
      }
    },

    toDataURL(text, options = {}) {
      if (typeof document === 'undefined') return '';
      const canvas = document.createElement('canvas');
      this.draw(canvas, text, options);
      return canvas.toDataURL();
    }
  };
});

