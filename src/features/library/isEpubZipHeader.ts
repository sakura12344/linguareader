export function isEpubZipHeader(header: Uint8Array): boolean {
  return header.length >= 4
    && header[0] === 0x50
    && header[1] === 0x4b
    && header[2] === 0x03
    && header[3] === 0x04;
}
