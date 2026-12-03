export function downloadFailure(error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error);
  if (
    /enospc|no space left|not enough (?:free )?space|insufficient (?:storage|disk space)|disk is full|storage is full|no room left/i
      .test(detail)
  ) {
    return new Error(
      'MuMu 可用存储空间不足。模型文件约 1.31 GB，请至少预留 1.5 GB 可用空间后重试。',
    );
  }
  if (/failed to connect|unknownhost|unable to resolve|network request failed|timed out/i.test(detail)) {
    return new Error(
      '无法连接 Hugging Face 下载源或备用镜像。请检查 MuMu 的网络、DNS、代理/VPN 后重试。',
    );
  }
  if (/sha-256|unexpected file size/i.test(detail)) {
    return new Error('模型文件完整性校验失败，未安装该文件。请检查网络后重新下载。');
  }
  return error instanceof Error ? error : new Error(detail);
}
