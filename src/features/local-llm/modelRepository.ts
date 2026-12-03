import { Directory, File, Paths } from 'expo-file-system';
import { LOCAL_MODEL } from './modelCatalog';

export type InstalledModel = {
  path: string;
  downloadedAt: string;
  downloadSource: string;
};

type ModelRecord = {
  id: string;
  repository: string;
  revision: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  downloadSource: string;
  downloadedAt: string;
};

export class ModelRepositoryError extends Error {}
class ModelIntegrityError extends ModelRepositoryError {}

const modelDirectory = new Directory(Paths.document, 'models');
const modelFile = new File(modelDirectory, LOCAL_MODEL.fileName);
const partialFile = new File(modelDirectory, `${LOCAL_MODEL.fileName}.download`);
const recordFile = new File(modelDirectory, 'model.json');

function ensureDirectory(): void {
  if (!modelDirectory.exists) modelDirectory.create({ intermediates: true });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRecord(raw: string): ModelRecord {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ModelRepositoryError('The installed model metadata is invalid. Download the model again.');
  }
  if (!isRecord(value)) {
    throw new ModelRepositoryError('The installed model metadata is invalid. Download the model again.');
  }

  const record = value;
  const downloadSource = LOCAL_MODEL.downloadSources.find(
    (source) => source.host === record.downloadSource,
  )?.host;
  if (
    record.id !== LOCAL_MODEL.id
    || record.repository !== LOCAL_MODEL.repository
    || record.revision !== LOCAL_MODEL.revision
    || record.fileName !== LOCAL_MODEL.fileName
    || record.sizeBytes !== LOCAL_MODEL.sizeBytes
    || record.sha256 !== LOCAL_MODEL.sha256
    || record.license !== LOCAL_MODEL.license
    || !downloadSource
    || typeof record.downloadedAt !== 'string'
  ) {
    throw new ModelRepositoryError('The installed model metadata is invalid. Download the model again.');
  }
  return {
    id: LOCAL_MODEL.id,
    repository: LOCAL_MODEL.repository,
    revision: LOCAL_MODEL.revision,
    fileName: LOCAL_MODEL.fileName,
    sizeBytes: LOCAL_MODEL.sizeBytes,
    sha256: LOCAL_MODEL.sha256,
    license: LOCAL_MODEL.license,
    downloadSource,
    downloadedAt: record.downloadedAt,
  };
}

export async function inspectInstalledModel(): Promise<InstalledModel | null> {
  const hasModel = modelFile.exists;
  const hasRecord = recordFile.exists;
  if (!hasModel && !hasRecord) return null;
  if (!hasModel || !hasRecord || modelFile.size !== LOCAL_MODEL.sizeBytes) {
    throw new ModelRepositoryError('The installed model is incomplete. Download the model again.');
  }

  const record = parseRecord(await recordFile.text());
  return {
    path: modelFile.uri,
    downloadedAt: record.downloadedAt,
    downloadSource: record.downloadSource,
  };
}

export async function verifyInstalledModel(): Promise<InstalledModel> {
  const installed = await inspectInstalledModel();
  if (!installed) throw new Error('The test model is not installed.');

  const digest = await modelFile.digest('SHA-256');
  if (digest.toLowerCase() !== LOCAL_MODEL.sha256) {
    throw new ModelIntegrityError('The model SHA-256 does not match the verified release.');
  }
  return installed;
}

export async function downloadModel(
  onProgress: (progress: number) => void,
): Promise<InstalledModel> {
  ensureDirectory();

  let current: InstalledModel | null;
  try {
    current = await inspectInstalledModel();
  } catch (error) {
    if (!(error instanceof ModelRepositoryError)) throw error;
    current = null;
  }
  if (current) {
    try {
      current = await verifyInstalledModel();
    } catch (error) {
      if (!(error instanceof ModelIntegrityError)) throw error;
      current = null;
    }
  }

  if (current) {
    onProgress(1);
    return current;
  }

  if (modelFile.exists) modelFile.delete();
  if (recordFile.exists) recordFile.delete();
  if (partialFile.exists) partialFile.delete();

  try {
    let downloaded: File | null = null;
    let downloadSource: string | null = null;
    const sourceErrors: string[] = [];

    for (const source of LOCAL_MODEL.downloadSources) {
      if (partialFile.exists) partialFile.delete();
      try {
        const task = File.createDownloadTask(source.url, partialFile, {
          onProgress: ({ bytesWritten, totalBytes }) => {
            if (totalBytes > 0) {
              onProgress(Math.max(0, Math.min(1, bytesWritten / totalBytes)));
            }
          },
        });
        const candidate = await task.downloadAsync();
        if (!candidate) throw new Error('The download did not complete.');
        if (candidate.size !== LOCAL_MODEL.sizeBytes) {
          throw new ModelIntegrityError(`Unexpected file size: ${candidate.size} bytes.`);
        }

        const digest = await candidate.digest('SHA-256');
        if (digest.toLowerCase() !== LOCAL_MODEL.sha256) {
          throw new ModelIntegrityError('The downloaded file failed SHA-256 verification.');
        }
        downloaded = candidate;
        downloadSource = source.host;
        break;
      } catch (error) {
        if (partialFile.exists) partialFile.delete();
        sourceErrors.push(`${source.host}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (!downloaded || !downloadSource) {
      throw new Error(`All model download sources failed. ${sourceErrors.join(' | ')}`);
    }
    const downloadedAt = new Date().toISOString();
    await downloaded.move(modelFile, { overwrite: true });
    const record: ModelRecord = {
      id: LOCAL_MODEL.id,
      repository: LOCAL_MODEL.repository,
      revision: LOCAL_MODEL.revision,
      fileName: LOCAL_MODEL.fileName,
      sizeBytes: LOCAL_MODEL.sizeBytes,
      sha256: LOCAL_MODEL.sha256,
      license: LOCAL_MODEL.license,
      downloadSource,
      downloadedAt,
    };
    recordFile.create({ intermediates: true, overwrite: true });
    await recordFile.write(JSON.stringify(record));
    onProgress(1);
    return { path: modelFile.uri, downloadedAt, downloadSource };
  } catch (error) {
    if (partialFile.exists) partialFile.delete();
    if (!recordFile.exists && modelFile.exists) modelFile.delete();
    throw error;
  }
}

export function deleteInstalledModel(): void {
  if (partialFile.exists) partialFile.delete();
  if (recordFile.exists) recordFile.delete();
  if (modelFile.exists) modelFile.delete();
}
