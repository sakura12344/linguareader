export function isEpubFileName(fileName: string): boolean {
  return /\.epub$/i.test(fileName.trim());
}
