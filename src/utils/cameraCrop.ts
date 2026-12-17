export interface VideoCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface ViewfinderCropInput {
  videoWidth: number;
  videoHeight: number;
  containerWidth: number;
  containerHeight: number;
  frameLeft: number;
  frameTop: number;
  frameWidth: number;
  frameHeight: number;
  paddingRatio?: number;
}

export interface QrCornerPoint {
  x: number;
  y: number;
}

export interface QrLocationCorners {
  topLeftCorner: QrCornerPoint;
  topRightCorner: QrCornerPoint;
  bottomRightCorner: QrCornerPoint;
  bottomLeftCorner: QrCornerPoint;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Projects a viewfinder guide rectangle (in CSS pixels relative to an
 * `object-cover` video container) into exact integer source coordinates inside
 * the raw video stream (`videoWidth × videoHeight`).
 */
export function computeViewfinderCropRect(input: ViewfinderCropInput): VideoCropRect {
  const videoWidth = Math.max(0, Math.round(input.videoWidth));
  const videoHeight = Math.max(0, Math.round(input.videoHeight));
  if (videoWidth === 0 || videoHeight === 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }

  const { containerWidth, containerHeight, frameWidth, frameHeight } = input;
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight) ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }

  // CSS object-cover scales the video uniformly so it completely fills the container,
  // centering and cropping any overflow on either the X or Y axis.
  const coverScale = Math.max(containerWidth / videoWidth, containerHeight / videoHeight);
  const renderedWidth = videoWidth * coverScale;
  const renderedHeight = videoHeight * coverScale;
  const offsetX = (renderedWidth - containerWidth) / 2;
  const offsetY = (renderedHeight - containerHeight) / 2;

  const paddingRatio = clamp(input.paddingRatio ?? 0.02, 0, 0.5);
  const padX = frameWidth * paddingRatio;
  const padY = frameHeight * paddingRatio;

  const paddedLeft = clamp(input.frameLeft - padX, 0, containerWidth);
  const paddedTop = clamp(input.frameTop - padY, 0, containerHeight);
  const paddedRight = clamp(input.frameLeft + frameWidth + padX, paddedLeft, containerWidth);
  const paddedBottom = clamp(input.frameTop + frameHeight + padY, paddedTop, containerHeight);

  const rawSx = (paddedLeft + offsetX) / coverScale;
  const rawSy = (paddedTop + offsetY) / coverScale;
  const rawEx = (paddedRight + offsetX) / coverScale;
  const rawEy = (paddedBottom + offsetY) / coverScale;

  const sx = clamp(Math.round(rawSx), 0, Math.max(0, videoWidth - 1));
  const sy = clamp(Math.round(rawSy), 0, Math.max(0, videoHeight - 1));
  const ex = clamp(Math.round(rawEx), sx + 1, videoWidth);
  const ey = clamp(Math.round(rawEy), sy + 1, videoHeight);

  return {
    sx,
    sy,
    sw: ex - sx,
    sh: ey - sy,
  };
}

/**
 * Estimates the fraction of an image's area covered by a detected QR code's
 * axis-aligned bounding box (0..1). Used to tell standalone QR screenshots apart
 * from a tiny corner QR printed on a government ID card.
 */
export function computeQrCoverageRatio(
  location: QrLocationCorners,
  imageWidth: number,
  imageHeight: number,
): number {
  if (imageWidth <= 0 || imageHeight <= 0) return 0;
  const xs = [
    location.topLeftCorner.x,
    location.topRightCorner.x,
    location.bottomRightCorner.x,
    location.bottomLeftCorner.x,
  ];
  const ys = [
    location.topLeftCorner.y,
    location.topRightCorner.y,
    location.bottomRightCorner.y,
    location.bottomLeftCorner.y,
  ];
  const minX = clamp(Math.min(...xs), 0, imageWidth);
  const maxX = clamp(Math.max(...xs), 0, imageWidth);
  const minY = clamp(Math.min(...ys), 0, imageHeight);
  const maxY = clamp(Math.max(...ys), 0, imageHeight);
  return clamp(((maxX - minX) * (maxY - minY)) / (imageWidth * imageHeight), 0, 1);
}
