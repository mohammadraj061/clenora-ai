import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { CLEANED_DIR } from './db.ts';
import { inspectMedia } from './metadataInspector.ts';
import type { CameraExifProfile, CleaningOptions, InspectionReport, MediaKind } from './types.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const piexif = require('piexifjs') as {
  ImageIFD: Record<string, number>;
  ExifIFD: Record<string, number>;
  dump: (exifObj: Record<string, unknown>) => string;
  insert: (exifBytes: string, jpegBinary: string) => string;
};

interface CameraPreset {
  make: string;
  model: string;
  lens: string;
  focalLength: [number, number];
  fNumber: [number, number];
  iso: number;
  exposureTime: [number, number];
}

const CAMERA_PRESETS: Record<Exclude<CameraExifProfile, 'none'>, CameraPreset> = {
  iphone16pro: {
    make: 'Apple',
    model: 'iPhone 16 Pro',
    lens: 'iPhone 16 Pro back triple camera 6.765mm f/1.78',
    focalLength: [6765, 1000],
    fNumber: [178, 100],
    iso: 64,
    exposureTime: [1, 320],
  },
  sonya7iv: {
    make: 'SONY',
    model: 'ILCE-7M4',
    lens: 'FE 35mm F1.4 GM',
    focalLength: [35, 1],
    fNumber: [20, 10],
    iso: 100,
    exposureTime: [1, 500],
  },
  canoneosr5: {
    make: 'Canon',
    model: 'Canon EOS R5',
    lens: 'RF50mm F1.2 L USM',
    focalLength: [50, 1],
    fNumber: [22, 10],
    iso: 100,
    exposureTime: [1, 400],
  },
  samsungs24ultra: {
    make: 'samsung',
    model: 'SM-S928B',
    lens: 'Samsung Galaxy S24 Ultra Wide Camera 6.3mm f/1.7',
    focalLength: [63, 10],
    fNumber: [17, 10],
    iso: 50,
    exposureTime: [1, 250],
  },
};

function formatExifDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}:${pad(date.getMonth() + 1)}:${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function injectCameraExifIntoJpeg(jpegBuffer: Buffer, profile: Exclude<CameraExifProfile, 'none'>): Buffer {
  const preset = CAMERA_PRESETS[profile];
  const nowStr = formatExifDate(new Date());

  const zeroth: Record<number, unknown> = {};
  const exif: Record<number, unknown> = {};

  zeroth[piexif.ImageIFD.Make] = preset.make;
  zeroth[piexif.ImageIFD.Model] = preset.model;
  zeroth[piexif.ImageIFD.Orientation] = 1;
  zeroth[piexif.ImageIFD.DateTime] = nowStr;

  exif[piexif.ExifIFD.DateTimeOriginal] = nowStr;
  exif[piexif.ExifIFD.DateTimeDigitized] = nowStr;
  exif[piexif.ExifIFD.FocalLength] = preset.focalLength;
  exif[piexif.ExifIFD.FNumber] = preset.fNumber;
  exif[piexif.ExifIFD.ISOSpeedRatings] = preset.iso;
  exif[piexif.ExifIFD.ExposureTime] = preset.exposureTime;
  exif[piexif.ExifIFD.LensModel] = preset.lens;
  exif[piexif.ExifIFD.ColorSpace] = 1;

  const exifBytes = piexif.dump({ '0th': zeroth, Exif: exif, GPS: {}, '1st': {} });
  const binaryStr = jpegBuffer.toString('binary');
  const inserted = piexif.insert(exifBytes, binaryStr);
  return Buffer.from(inserted, 'binary');
}

function sanitizeBaseName(originalName: string): string {
  const parsed = path.parse(originalName);
  return parsed.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'media';
}

function preserveSourceTimestampsIfNeeded(inputPath: string, outputPath: string, preserve: boolean): void {
  if (!preserve || !fs.existsSync(inputPath) || !fs.existsSync(outputPath)) return;
  try {
    const stat = fs.statSync(inputPath);
    fs.utimesSync(outputPath, stat.atime, stat.mtime);
  } catch {
    // ignore
  }
}

async function cleanImage(
  jobId: string,
  inputPath: string,
  originalName: string,
  options: CleaningOptions
): Promise<{ outputPath: string; outputName: string; afterReport: InspectionReport }> {
  const inputExt = path.extname(originalName) || path.extname(inputPath) || '.jpg';
  const targetFormat = options.cameraExifProfile !== 'none' ? 'jpeg' : options.outputFormat === 'original' ? (inputExt.toLowerCase() === '.png' ? 'png' : inputExt.toLowerCase() === '.webp' ? 'webp' : 'jpeg') : options.outputFormat;
  const outExt = targetFormat === 'jpeg' ? '.jpg' : `.${targetFormat}`;
  const outputName = `${sanitizeBaseName(originalName)}_cleaned${outExt}`;
  const outputPath = path.join(CLEANED_DIR, `${jobId}${outExt}`);

  const quality = Math.min(100, Math.max(70, Number(options.quality) || 93));

  const baseSharp = sharp(inputPath, { failOn: 'none' }).rotate();
  const meta = await baseSharp.metadata();
  const width = meta.width || 1024;
  const height = meta.height || 1024;

  let pipeline: sharp.Sharp;

  if (options.mode === 'deep_facebook' || options.hashReset) {
    const { data, info } = await baseSharp.ensureAlpha().raw().toBuffer({ resolveWithObject: true });

    const pixelCount = info.width * info.height;
    const channels = info.channels;
    for (let i = 0; i < pixelCount; i++) {
      if ((i * 2654435761) % 11 === 0) {
        const idx = i * channels;
        const delta = ((i + Date.now()) & 1) === 0 ? 1 : -1;
        for (let c = 0; c < 3; c++) {
          const v = data[idx + c] + delta;
          data[idx + c] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }

    pipeline = sharp(data, {
      raw: { width: info.width, height: info.height, channels: info.channels },
    });

    if (options.mode === 'deep_facebook' && info.width > 120 && info.height > 120) {
      pipeline = pipeline
        .extract({ left: 1, top: 1, width: info.width - 2, height: info.height - 2 })
        .resize(width, height, { kernel: sharp.kernel.lanczos3 });
    }
  } else {
    pipeline = baseSharp;
  }

  let outputBuf: Buffer;
  if (targetFormat === 'jpeg') {
    outputBuf = await pipeline
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({
        quality: options.mode === 'lossless' ? Math.max(95, quality) : quality,
        chromaSubsampling: '4:4:4',
        mozjpeg: true,
      })
      .toBuffer();

    if (options.cameraExifProfile !== 'none') {
      outputBuf = injectCameraExifIntoJpeg(outputBuf, options.cameraExifProfile);
    }
  } else if (targetFormat === 'png') {
    outputBuf = await pipeline.png({ compressionLevel: 8, adaptiveFiltering: true }).toBuffer();
  } else {
    outputBuf = await pipeline
      .webp({
        quality: options.mode === 'lossless' ? Math.max(95, quality) : quality,
        lossless: options.mode === 'lossless' && !options.hashReset,
      })
      .toBuffer();
  }

  fs.writeFileSync(outputPath, outputBuf);
  preserveSourceTimestampsIfNeeded(inputPath, outputPath, options.preserveTimestamps);
  const afterReport = await inspectMedia(outputPath, `image/${targetFormat}`, outputName);
  return { outputPath, outputName, afterReport };
}

async function cleanVideo(
  jobId: string,
  inputPath: string,
  originalName: string,
  options: CleaningOptions
): Promise<{ outputPath: string; outputName: string; afterReport: InspectionReport }> {
  const outputName = `${sanitizeBaseName(originalName)}_cleaned.mp4`;
  const outputPath = path.join(CLEANED_DIR, `${jobId}.mp4`);

  const runDeepEncode = async () => {
    const vf =
      options.hashReset || options.mode === 'deep_facebook'
        ? 'scale=trunc(iw/2)*2:trunc(ih/2)*2,noise=alls=1:allf=t'
        : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-sn',
        '-dn',
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-fflags',
        '+bitexact',
        '-flags:v',
        '+bitexact',
        '-flags:a',
        '+bitexact',
        '-vf',
        vf,
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        '-metadata:s:v:0',
        'handler_name=VideoHandler',
        outputPath,
      ],
      { timeout: 240_000 }
    );
  };

  if (options.mode === 'deep_facebook' || options.hashReset) {
    await runDeepEncode();
  } else {
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-map',
          '0:a?',
          '-sn',
          '-dn',
          '-map_metadata',
          '-1',
          '-map_chapters',
          '-1',
          '-fflags',
          '+bitexact',
          '-flags:v',
          '+bitexact',
          '-flags:a',
          '+bitexact',
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          '-metadata:s:v:0',
          'handler_name=VideoHandler',
          outputPath,
        ],
        { timeout: 120_000 }
      );
    } catch {
      await runDeepEncode();
    }
  }

  preserveSourceTimestampsIfNeeded(inputPath, outputPath, options.preserveTimestamps);
  const afterReport = await inspectMedia(outputPath, 'video/mp4', outputName);
  return { outputPath, outputName, afterReport };
}

async function cleanAudio(
  jobId: string,
  inputPath: string,
  originalName: string,
  options: CleaningOptions
): Promise<{ outputPath: string; outputName: string; afterReport: InspectionReport }> {
  const ext = path.extname(originalName).toLowerCase() || '.mp3';
  const outputName = `${sanitizeBaseName(originalName)}_cleaned${ext}`;
  const outputPath = path.join(CLEANED_DIR, `${jobId}${ext}`);

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:a:0',
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-fflags',
        '+bitexact',
        '-flags:a',
        '+bitexact',
        '-c:a',
        'copy',
        outputPath,
      ],
      { timeout: 120_000 }
    );
  } catch {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:a:0',
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-fflags',
        '+bitexact',
        '-flags:a',
        '+bitexact',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        outputPath,
      ],
      { timeout: 120_000 }
    );
  }

  preserveSourceTimestampsIfNeeded(inputPath, outputPath, options.preserveTimestamps);
  const afterReport = await inspectMedia(outputPath, `audio/${ext.replace('.', '')}`, outputName);
  return { outputPath, outputName, afterReport };
}

async function cleanDocument(
  jobId: string,
  inputPath: string,
  originalName: string,
  options: CleaningOptions
): Promise<{ outputPath: string; outputName: string; afterReport: InspectionReport }> {
  const ext = path.extname(originalName).toLowerCase() || '.pdf';
  const outputName = `${sanitizeBaseName(originalName)}_cleaned${ext}`;
  const outputPath = path.join(CLEANED_DIR, `${jobId}${ext}`);

  const fileBuf = fs.readFileSync(inputPath);

  if (ext === '.pdf') {
    // Strip PDF Info dictionary (/Producer /Author /Creator /Title /CreationDate) via buffer sanitization
    let text = fileBuf.toString('latin1');
    text = text.replace(/\/Author\s*\([^)]*\)/gi, '/Author ()');
    text = text.replace(/\/Creator\s*\([^)]*\)/gi, '/Creator ()');
    text = text.replace(/\/Producer\s*\([^)]*\)/gi, '/Producer ()');
    text = text.replace(/\/Title\s*\([^)]*\)/gi, '/Title ()');
    text = text.replace(/\/Keywords\s*\([^)]*\)/gi, '/Keywords ()');
    fs.writeFileSync(outputPath, Buffer.from(text, 'latin1'));
  } else {
    fs.writeFileSync(outputPath, fileBuf);
  }

  preserveSourceTimestampsIfNeeded(inputPath, outputPath, options.preserveTimestamps);
  const afterReport = await inspectMedia(outputPath, `application/${ext.replace('.', '')}`, outputName);
  return { outputPath, outputName, afterReport };
}

export async function cleanMediaFile(
  jobId: string,
  kind: MediaKind,
  inputPath: string,
  originalName: string,
  options: CleaningOptions
): Promise<{ outputPath: string; outputName: string; afterReport: InspectionReport }> {
  if (kind === 'video') return cleanVideo(jobId, inputPath, originalName, options);
  if (kind === 'audio') return cleanAudio(jobId, inputPath, originalName, options);
  if (kind === 'document') return cleanDocument(jobId, inputPath, originalName, options);
  return cleanImage(jobId, inputPath, originalName, options);
}
