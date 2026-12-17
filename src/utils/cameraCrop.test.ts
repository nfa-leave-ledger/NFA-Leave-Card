import assert from 'node:assert/strict';
import test from 'node:test';
import { computeQrCoverageRatio, computeViewfinderCropRect } from './cameraCrop';

test('computeViewfinderCropRect maps centered QR square accurately on landscape video inside portrait container', () => {
  // 1280x720 landscape video shown in a 320x400 portrait container via object-cover:
  // coverScale = 400 / 720 = 0.5555...
  // renderedWidth = 711.11 -> horizontal overflow = 391.11 -> offsetX = 195.56
  // Centered 200x200 square inside 320x400: left=60, top=100, right=260, bottom=300
  // Without padding: rawSx = 255.56 / (400/720) = 460, rawEx = 455.56 / (400/720) = 820 -> sw=360
  //                  rawSy = 100 / (400/720) = 180, rawEy = 300 / (400/720) = 540 -> sh=360
  const crop = computeViewfinderCropRect({
    videoWidth: 1280,
    videoHeight: 720,
    containerWidth: 320,
    containerHeight: 400,
    frameLeft: 60,
    frameTop: 100,
    frameWidth: 200,
    frameHeight: 200,
    paddingRatio: 0,
  });

  assert.deepEqual(crop, { sx: 460, sy: 180, sw: 360, sh: 360 });
});

test('computeViewfinderCropRect maps centered card reticle on portrait 9:16 video inside landscape container', () => {
  // 720x1280 portrait video inside 400x300 container via object-cover:
  // coverScale = 400 / 720; renderedHeight = 711.11; offsetY = 205.56
  // Centered 360x200 frame: left=20, top=50
  const crop = computeViewfinderCropRect({
    videoWidth: 720,
    videoHeight: 1280,
    containerWidth: 400,
    containerHeight: 300,
    frameLeft: 20,
    frameTop: 50,
    frameWidth: 360,
    frameHeight: 200,
    paddingRatio: 0,
  });

  assert.equal(crop.sx, 36);
  assert.equal(crop.sw, 648);
  assert.equal(crop.sy, 460);
  assert.equal(crop.sh, 360);
});

test('computeViewfinderCropRect applies padding and clamps strictly inside raw video bounds', () => {
  const fullPadded = computeViewfinderCropRect({
    videoWidth: 1000,
    videoHeight: 1000,
    containerWidth: 500,
    containerHeight: 500,
    frameLeft: 0,
    frameTop: 0,
    frameWidth: 500,
    frameHeight: 500,
    paddingRatio: 0.2,
  });
  assert.deepEqual(fullPadded, { sx: 0, sy: 0, sw: 1000, sh: 1000 });

  const paddedCenter = computeViewfinderCropRect({
    videoWidth: 1000,
    videoHeight: 1000,
    containerWidth: 500,
    containerHeight: 500,
    frameLeft: 150,
    frameTop: 150,
    frameWidth: 200,
    frameHeight: 200,
    paddingRatio: 0.1,
  });
  // padded box in CSS px: [130..370] -> x2 = [260..740], size 480
  assert.deepEqual(paddedCenter, { sx: 260, sy: 260, sw: 480, sh: 480 });
});

test('computeViewfinderCropRect handles zero or invalid dimensions safely', () => {
  assert.deepEqual(
    computeViewfinderCropRect({
      videoWidth: 0,
      videoHeight: 0,
      containerWidth: 300,
      containerHeight: 300,
      frameLeft: 50,
      frameTop: 50,
      frameWidth: 200,
      frameHeight: 200,
    }),
    { sx: 0, sy: 0, sw: 0, sh: 0 },
  );

  assert.deepEqual(
    computeViewfinderCropRect({
      videoWidth: 640,
      videoHeight: 480,
      containerWidth: 0,
      containerHeight: 0,
      frameLeft: 0,
      frameTop: 0,
      frameWidth: 0,
      frameHeight: 0,
    }),
    { sx: 0, sy: 0, sw: 640, sh: 480 },
  );
});

test('computeQrCoverageRatio distinguishes standalone QR photos from small corner ID QR codes', () => {
  const standalone = computeQrCoverageRatio(
    {
      topLeftCorner: { x: 100, y: 100 },
      topRightCorner: { x: 400, y: 100 },
      bottomRightCorner: { x: 400, y: 400 },
      bottomLeftCorner: { x: 100, y: 400 },
    },
    500,
    500,
  );
  assert.ok(standalone > 0.35 && standalone < 0.37);

  const cornerBadge = computeQrCoverageRatio(
    {
      topLeftCorner: { x: 800, y: 50 },
      topRightCorner: { x: 920, y: 50 },
      bottomRightCorner: { x: 920, y: 170 },
      bottomLeftCorner: { x: 800, y: 170 },
    },
    1000,
    640,
  );
  assert.ok(cornerBadge < 0.05);
  assert.equal(
    computeQrCoverageRatio(
      {
        topLeftCorner: { x: 0, y: 0 },
        topRightCorner: { x: 10, y: 0 },
        bottomRightCorner: { x: 10, y: 10 },
        bottomLeftCorner: { x: 0, y: 10 },
      },
      0,
      0,
    ),
    0,
  );
});
