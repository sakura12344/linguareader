type EpubLocation = {
  start: { location: number };
};

export type ReadingProgress = {
  estimatedPosition: number;
  totalEstimatedPositions: number;
  progress: number;
};

export function getReadingProgress(
  totalLocations: number,
  currentLocation: EpubLocation,
  progressPercent: number,
): ReadingProgress {
  const totalEstimatedPositions = Number.isFinite(totalLocations) && totalLocations > 0
    ? Math.floor(totalLocations) + 1
    : 0;
  const fallbackProgress = Number.isFinite(progressPercent)
    ? Math.min(1, Math.max(0, progressPercent / 100))
    : 0;

  if (
    totalEstimatedPositions === 0
    || !Number.isFinite(currentLocation.start.location)
    || currentLocation.start.location < 0
  ) {
    return { estimatedPosition: 0, totalEstimatedPositions, progress: fallbackProgress };
  }

  const estimatedPosition = Math.min(
    totalEstimatedPositions,
    Math.max(1, Math.floor(currentLocation.start.location) + 1),
  );
  return {
    estimatedPosition,
    totalEstimatedPositions,
    progress: estimatedPosition / totalEstimatedPositions,
  };
}
