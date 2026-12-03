export type ImportUriDiagnostics = {
  scheme: string;
  underCacheDirectory: boolean;
  parentUri: string;
};

export type ImportSourceAccess = 'app-cache' | 'saf-grant';

export function getImportUriDiagnostics(
  uri: string,
  cacheDirectoryUri: string,
): ImportUriDiagnostics {
  const schemeSeparator = uri.indexOf(':');
  const scheme = schemeSeparator > 0 ? uri.slice(0, schemeSeparator).toLowerCase() : 'unknown';
  const cacheDirectory = cacheDirectoryUri.endsWith('/')
    ? cacheDirectoryUri
    : `${cacheDirectoryUri}/`;
  const uriWithoutQuery = uri.split(/[?#]/, 1)[0] ?? '';
  const normalizedUri = uriWithoutQuery.replace(/\/+$/, '');
  const parentSeparator = normalizedUri.lastIndexOf('/');

  return {
    scheme,
    underCacheDirectory: scheme === 'file' && uri.startsWith(cacheDirectory),
    parentUri:
      parentSeparator >= 0 ? `${normalizedUri.slice(0, parentSeparator + 1)}<redacted>/` : '',
  };
}

export function isImportSourceAllowed(
  diagnostics: ImportUriDiagnostics,
  sourceAccess: ImportSourceAccess,
): boolean {
  if (sourceAccess === 'saf-grant') {
    return diagnostics.scheme === 'content' || diagnostics.underCacheDirectory;
  }
  return diagnostics.scheme === 'file' && diagnostics.underCacheDirectory;
}
