// Recunoaște tipul unui fișier după CONȚINUT, nu după nume sau după ce declară browserul.
// Fiecare format are o „semnătură” (magic bytes) la început:
//   PDF  → %PDF-           (25 50 44 46 2D)
//   PNG  → ‰PNG\r\n␚\n     (89 50 4E 47 0D 0A 1A 0A)
//   JPEG → FF D8 FF
// Un executabil redenumit „poza.jpg” începe cu „MZ”, deci e refuzat.

const SIGNATURES = [
  { mime: 'application/pdf', ext: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: 'image/png', ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/jpeg', ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
];

/** @returns {{mime: string, ext: string} | null} */
export function detectFileType(buffer) {
  for (const sig of SIGNATURES) {
    if (buffer.length >= sig.bytes.length && sig.bytes.every((b, i) => buffer[i] === b)) {
      return { mime: sig.mime, ext: sig.ext };
    }
  }
  return null;
}

/**
 * Curăță numele trimis de utilizator, păstrat doar pentru afișare și descărcare:
 * fără foldere („../”), fără caractere de control, maximum 255 de caractere.
 */
export function sanitizeFileName(name) {
  const base = String(name ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255);
  return base || 'fisier';
}
