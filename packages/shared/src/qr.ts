import qrcode from 'qrcode-generator';

/**
 * QR code of a report link as rows of dark and light modules. The app draws it with
 * react-native-svg, the PDF and the web page as inline SVG, so no image has to be fetched.
 */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => qr.isDark(row, col)));
}

/** Self-contained SVG with a quiet zone of `margin` modules. */
export function qrSvg(text: string, options: { sizePx?: number; margin?: number; color?: string; background?: string } = {}): string {
  const { sizePx = 132, margin = 2, color = '#111827', background = '#FFFFFF' } = options;
  const matrix = qrMatrix(text);
  const total = matrix.length + margin * 2;
  let path = '';
  matrix.forEach((cells, row) => {
    let col = 0;
    while (col < cells.length) {
      if (!cells[col]) {
        col++;
        continue;
      }
      let end = col;
      while (end < cells.length && cells[end]) end++;
      path += `M${col + margin} ${row + margin}h${end - col}v1h-${end - col}z`;
      col = end;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img"><rect width="${total}" height="${total}" fill="${background}"/><path d="${path}" fill="${color}"/></svg>`;
}
