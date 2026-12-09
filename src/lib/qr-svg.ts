import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import QRErrorCorrectLevel from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js';

/** Light modules around the code; phones need at least 4 to find it. */
const QUIET_ZONE = 4;

/**
 * The QR code for `text` as a small SVG: black squares on white, one unit per module, scaled by the
 * viewer. Uses the encoder that ships with qrcode-terminal, so no extra package is needed.
 */
export function qrSvg(text: string): string {
  const code = new QRCode(-1, QRErrorCorrectLevel.M);
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const size = count + QUIET_ZONE * 2;
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (code.isDark(row, col)) path += `M${String(col + QUIET_ZONE)} ${String(row + QUIET_ZONE)}h1v1h-1z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(size)} ${String(size)}" shape-rendering="crispEdges">` +
    `<rect width="${String(size)}" height="${String(size)}" fill="#fff"/><path d="${path}" fill="#111"/></svg>`
  );
}
