export interface TrackMetadata {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverArtUrl?: string;
  fileName: string;
  fileSize: number;
  fileBlob: Blob;
  filePath?: string;
  formatBadge?: string;
  // Genuine source audio properties (null/undefined if unavailable, never fabricated)
  codec?: string;
  bitDepth?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  bitrateKbps?: number | null;
  isLossless?: boolean;
  sourceLabel?: string;
  needsBackendDecode?: boolean;
}

const LOSSLESS_CODECS = new Set(['FLAC', 'WAV', 'PCM', 'ALAC', 'AIFF', 'AIFC']);

export function formatSourceQualityBadge(meta: Partial<TrackMetadata>): string {
  const codec = (meta.codec || meta.formatBadge || 'AUDIO').toUpperCase();
  const parts: string[] = [codec];
  if (meta.bitDepth && meta.bitDepth > 0) {
    parts.push(`${meta.bitDepth}-bit`);
  }
  if (meta.sampleRate && meta.sampleRate > 0) {
    const khz = meta.sampleRate % 1000 === 0
      ? `${meta.sampleRate / 1000} kHz`
      : `${(meta.sampleRate / 1000).toFixed(1)} kHz`;
    parts.push(khz);
  }
  if (!meta.isLossless && meta.bitrateKbps && meta.bitrateKbps > 0) {
    parts.push(`${Math.round(meta.bitrateKbps)} kbps`);
  }
  if (meta.isLossless !== undefined) {
    parts.push(meta.isLossless ? 'LOSSLESS SOURCE' : 'LOSSY SOURCE');
  }
  return parts.join(' | ');
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(view.getUint8(i));
  }
  return out;
}

function parseFlacHeader(view: DataView): {
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  duration?: number;
  title?: string;
  artist?: string;
  album?: string;
  coverArtUrl?: string;
} {
  const result: {
    sampleRate?: number;
    channels?: number;
    bitDepth?: number;
    duration?: number;
    title?: string;
    artist?: string;
    album?: string;
    coverArtUrl?: string;
  } = {};

  if (view.byteLength < 42 || readAscii(view, 0, 4) !== 'fLaC') return result;

  let offset = 4;
  while (offset + 4 <= view.byteLength) {
    const headerByte = view.getUint8(offset);
    const isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const blockSize =
      (view.getUint8(offset + 1) << 16) |
      (view.getUint8(offset + 2) << 8) |
      view.getUint8(offset + 3);
    offset += 4;
    if (offset + blockSize > view.byteLength) break;

    if (blockType === 0 && blockSize >= 34) {
      // STREAMINFO: bytes 10..17 hold sampleRate (20b), channels-1 (3b), bps-1 (5b), totalSamples (36b)
      const b10 = view.getUint8(offset + 10);
      const b11 = view.getUint8(offset + 11);
      const b12 = view.getUint8(offset + 12);
      const b13 = view.getUint8(offset + 13);
      const b14 = view.getUint8(offset + 14);
      const b15 = view.getUint8(offset + 15);
      const b16 = view.getUint8(offset + 16);
      const b17 = view.getUint8(offset + 17);

      const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
      const channels = ((b12 >> 1) & 0x07) + 1;
      const bitDepth = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
      const totalSamplesHigh = b13 & 0x0f;
      const totalSamplesLow = (b14 * 0x1000000) + (b15 << 16) + (b16 << 8) + b17;
      const totalSamples = totalSamplesHigh * 0x100000000 + totalSamplesLow;

      if (sampleRate > 0) {
        result.sampleRate = sampleRate;
        result.channels = channels;
        result.bitDepth = bitDepth;
        if (totalSamples > 0) {
          result.duration = totalSamples / sampleRate;
        }
      }
    } else if (blockType === 4 && blockSize >= 8) {
      // VORBIS_COMMENT (little-endian lengths)
      try {
        let p = offset;
        const vendorLen = view.getUint32(p, true);
        p += 4 + vendorLen;
        if (p + 4 <= offset + blockSize) {
          const commentCount = view.getUint32(p, true);
          p += 4;
          const decoder = new TextDecoder('utf-8');
          for (let i = 0; i < commentCount && p + 4 <= offset + blockSize; i++) {
            const len = view.getUint32(p, true);
            p += 4;
            if (p + len > offset + blockSize) break;
            const entry = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + p, len));
            p += len;
            const eq = entry.indexOf('=');
            if (eq > 0) {
              const key = entry.slice(0, eq).toUpperCase();
              const val = entry.slice(eq + 1).trim();
              if (key === 'TITLE' && val) result.title = val;
              else if (key === 'ARTIST' && val) result.artist = val;
              else if (key === 'ALBUM' && val) result.album = val;
            }
          }
        }
      } catch {}
    } else if (blockType === 6 && blockSize > 32) {
      // FLAC PICTURE block
      try {
        let p = offset + 4; // skip picture type
        const mimeLen = view.getUint32(p, false);
        p += 4;
        const mime = readAscii(view, p, mimeLen) || 'image/jpeg';
        p += mimeLen;
        const descLen = view.getUint32(p, false);
        p += 4 + descLen + 16; // skip width/height/depth/colors
        if (p + 4 <= offset + blockSize) {
          const dataLen = view.getUint32(p, false);
          p += 4;
          if (dataLen > 0 && p + dataLen <= offset + blockSize) {
            const imgBytes = new Uint8Array(view.buffer, view.byteOffset + p, dataLen).slice();
            result.coverArtUrl = URL.createObjectURL(new Blob([imgBytes], { type: mime }));
          }
        }
      } catch {}
    }

    offset += blockSize;
    if (isLast) break;
  }

  return result;
}

function parseWavHeader(view: DataView): {
  codec?: string;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  duration?: number;
} {
  if (view.byteLength < 44) return {};
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') return {};

  let offset = 12;
  let audioFormat = 1;
  let channels: number | undefined;
  let sampleRate: number | undefined;
  let byteRate: number | undefined;
  let bitDepth: number | undefined;
  let dataSize: number | undefined;

  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    offset += 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && offset + 16 <= view.byteLength) {
      audioFormat = view.getUint16(offset, true);
      channels = view.getUint16(offset + 2, true);
      sampleRate = view.getUint32(offset + 4, true);
      byteRate = view.getUint32(offset + 8, true);
      bitDepth = view.getUint16(offset + 14, true);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }

    offset += chunkSize + (chunkSize % 2);
  }

  return {
    codec: audioFormat === 3 ? 'WAV (IEEE Float)' : 'WAV',
    channels,
    sampleRate,
    bitDepth,
    duration: dataSize && byteRate && byteRate > 0 ? dataSize / byteRate : undefined,
  };
}

function parseIeee80BitFloat(view: DataView, offset: number): number {
  const expon = view.getUint16(offset, false) & 0x7fff;
  const hiMant = view.getUint32(offset + 2, false);
  const loMant = view.getUint32(offset + 6, false);
  if (expon === 0 && hiMant === 0 && loMant === 0) return 0;
  const exp = expon - 16383;
  return hiMant * Math.pow(2, exp - 31) + loMant * Math.pow(2, exp - 63);
}

function parseAiffHeader(view: DataView): {
  codec?: string;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  duration?: number;
} {
  if (view.byteLength < 38) return {};
  const form = readAscii(view, 0, 4);
  const aiffType = readAscii(view, 8, 4);
  if (form !== 'FORM' || (aiffType !== 'AIFF' && aiffType !== 'AIFC')) return {};

  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, false);
    offset += 8;

    if (chunkId === 'COMM' && chunkSize >= 18 && offset + 18 <= view.byteLength) {
      const channels = view.getUint16(offset, false);
      const numSampleFrames = view.getUint32(offset + 2, false);
      const bitDepth = view.getUint16(offset + 6, false);
      const sampleRate = Math.round(parseIeee80BitFloat(view, offset + 8));
      return {
        codec: aiffType,
        channels,
        bitDepth,
        sampleRate: sampleRate > 0 ? sampleRate : undefined,
        duration: sampleRate > 0 && numSampleFrames > 0 ? numSampleFrames / sampleRate : undefined,
      };
    }

    offset += chunkSize + (chunkSize % 2);
  }
  return {};
}

function parseOggHeader(view: DataView): {
  codec?: string;
  sampleRate?: number;
  channels?: number;
  bitrateKbps?: number;
} {
  if (view.byteLength < 36 || readAscii(view, 0, 4) !== 'OggS') return {};
  const segCount = view.getUint8(26);
  const payloadOffset = 27 + segCount;
  if (payloadOffset + 19 > view.byteLength) return {};

  const sig8 = readAscii(view, payloadOffset, 8);
  if (sig8 === 'OpusHead') {
    const channels = view.getUint8(payloadOffset + 9);
    const origSr = view.getUint32(payloadOffset + 12, true);
    return {
      codec: 'OPUS',
      channels,
      sampleRate: origSr > 0 ? origSr : 48000,
    };
  }
  if (readAscii(view, payloadOffset + 1, 6) === 'vorbis' && payloadOffset + 28 <= view.byteLength) {
    const channels = view.getUint8(payloadOffset + 11);
    const sampleRate = view.getUint32(payloadOffset + 12, true);
    const bitrateNominal = view.getInt32(payloadOffset + 20, true);
    return {
      codec: 'OGG',
      channels,
      sampleRate: sampleRate > 0 ? sampleRate : undefined,
      bitrateKbps: bitrateNominal > 0 ? Math.round(bitrateNominal / 1000) : undefined,
    };
  }
  return {};
}

function scanMp4ForAudioCodec(view: DataView): {
  codec?: string;
  isLossless?: boolean;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number | null;
} {
  if (view.byteLength < 24) return {};
  // Scan buffer for 'alac' or 'mp4a' sample description atoms safely
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  for (let i = 4; i < bytes.length - 32; i++) {
    // 'alac' atom
    if (bytes[i] === 0x61 && bytes[i + 1] === 0x6c && bytes[i + 2] === 0x61 && bytes[i + 3] === 0x63) {
      // Sample entry header: 4-byte size before 'alac', 6 reserved + 2 data_ref_idx + 8 reserved + 2 channels + 2 sampleSize + 4 predef + 4 sampleRate(16.16)
      const entryStart = i - 4;
      if (entryStart >= 0 && entryStart + 36 <= view.byteLength) {
        const channels = view.getUint16(entryStart + 24, false);
        const sampleSize = view.getUint16(entryStart + 26, false);
        const srFixed = view.getUint32(entryStart + 32, false) >>> 16;
        // Also check inner 'alac' magic cookie if present
        let bitDepth = sampleSize || undefined;
        let sampleRate = srFixed || undefined;
        let ch = channels || undefined;
        if (entryStart + 72 <= view.byteLength && readAscii(view, entryStart + 40, 4) === 'alac') {
          const cookieBitDepth = view.getUint8(entryStart + 53);
          const cookieChannels = view.getUint8(entryStart + 57);
          const cookieSr = view.getUint32(entryStart + 68, false);
          if (cookieBitDepth === 16 || cookieBitDepth === 24 || cookieBitDepth === 32) bitDepth = cookieBitDepth;
          if (cookieChannels > 0 && cookieChannels <= 8) ch = cookieChannels;
          if (cookieSr >= 8000 && cookieSr <= 384000) sampleRate = cookieSr;
        }
        return {
          codec: 'ALAC',
          isLossless: true,
          bitDepth,
          channels: ch,
          sampleRate,
        };
      }
      return { codec: 'ALAC', isLossless: true };
    }
    // 'mp4a' atom
    if (bytes[i] === 0x6d && bytes[i + 1] === 0x70 && bytes[i + 2] === 0x34 && bytes[i + 3] === 0x61) {
      const entryStart = i - 4;
      if (entryStart >= 0 && entryStart + 36 <= view.byteLength) {
        const channels = view.getUint16(entryStart + 24, false);
        const srFixed = view.getUint32(entryStart + 32, false) >>> 16;
        return {
          codec: 'AAC',
          isLossless: false,
          bitDepth: null,
          channels: channels > 0 && channels <= 8 ? channels : 2,
          sampleRate: srFixed >= 8000 && srFixed <= 192000 ? srFixed : undefined,
        };
      }
      return { codec: 'AAC', isLossless: false, bitDepth: null };
    }
  }
  return {};
}

const MP3_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MP3_SAMPLERATES_V1 = [44100, 48000, 32000, 0];

function parseMp3FrameHeader(view: DataView, startOffset: number): {
  sampleRate?: number;
  bitrateKbps?: number;
  channels?: number;
} {
  const limit = Math.min(view.byteLength - 4, startOffset + 16384);
  for (let i = startOffset; i < limit; i++) {
    if (view.getUint8(i) === 0xff && (view.getUint8(i + 1) & 0xe0) === 0xe0) {
      const b1 = view.getUint8(i + 1);
      const b2 = view.getUint8(i + 2);
      const b3 = view.getUint8(i + 3);
      const versionBits = (b1 >> 3) & 0x03;
      const layerBits = (b1 >> 1) & 0x03;
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const srIdx = (b2 >> 2) & 0x03;
      const chMode = (b3 >> 6) & 0x03;
      if (versionBits === 3 && layerBits === 1 && bitrateIdx > 0 && bitrateIdx < 15 && srIdx < 3) {
        return {
          bitrateKbps: MP3_BITRATES_V1_L3[bitrateIdx],
          sampleRate: MP3_SAMPLERATES_V1[srIdx],
          channels: chMode === 3 ? 1 : 2,
        };
      }
    }
  }
  return {};
}

/**
 * Lightweight streaming-slice audio metadata & lossless header parser.
 * Reads at most 128 KB from head (plus 64 KB tail only for MP4/M4A moov atoms),
 * never loading large 80-200 MB lossless files into JS memory.
 */
export async function parseAudioMetadata(file: File): Promise<TrackMetadata> {
  const fallbackTitle = file.name.replace(/\.[^/.]+$/, '');
  const id = `track_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

  let title = fallbackTitle;
  let artist = 'Unknown Artist';
  let album = 'Local Studio Audio';
  let coverArtUrl: string | undefined = undefined;
  let id3PayloadEnd = 0;

  const headSliceSize = Math.min(file.size, 128 * 1024);
  const buffer = await file.slice(0, headSliceSize).arrayBuffer();
  const view = new DataView(buffer);

  try {
    // Check for 'ID3' header
    if (
      view.byteLength >= 10 &&
      view.getUint8(0) === 0x49 &&
      view.getUint8(1) === 0x44 &&
      view.getUint8(2) === 0x33
    ) {
      let offset = 10;
      const tagSize =
        ((view.getUint8(6) & 0x7f) << 21) |
        ((view.getUint8(7) & 0x7f) << 14) |
        ((view.getUint8(8) & 0x7f) << 7) |
        (view.getUint8(9) & 0x7f);
      id3PayloadEnd = Math.min(buffer.byteLength, offset + tagSize);

      while (offset < id3PayloadEnd - 10) {
        const frameId = String.fromCharCode(
          view.getUint8(offset),
          view.getUint8(offset + 1),
          view.getUint8(offset + 2),
          view.getUint8(offset + 3)
        );
        if (frameId.charCodeAt(0) === 0) break;

        const frameSize = view.getUint32(offset + 4);
        if (frameSize <= 0 || offset + 10 + frameSize > buffer.byteLength) break;

        const frameDataOffset = offset + 10;
        if (frameId === 'TIT2') {
          title = decodeTextFrame(view, frameDataOffset, frameSize) || title;
        } else if (frameId === 'TPE1') {
          artist = decodeTextFrame(view, frameDataOffset, frameSize) || artist;
        } else if (frameId === 'TALB') {
          album = decodeTextFrame(view, frameDataOffset, frameSize) || album;
        } else if (frameId === 'APIC') {
          coverArtUrl = extractApicCover(view, frameDataOffset, frameSize);
        }
        offset += 10 + frameSize;
      }
    }
  } catch (err) {
    console.warn('ID3 tag parse notice:', err);
  }

  const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
  const supportedExts = ['FLAC', 'WAV', 'ALAC', 'AIFF', 'AIF', 'M4A', 'AAC', 'MP3', 'OGG', 'OPUS'];
  const formatBadge = supportedExts.includes(ext) ? (ext === 'AIF' ? 'AIFF' : ext) : 'AUDIO';

  let codec = formatBadge;
  let bitDepth: number | null = null;
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let bitrateKbps: number | null = null;
  let headerDuration: number | undefined;
  let isLossless = LOSSLESS_CODECS.has(formatBadge);

  if (formatBadge === 'FLAC' || readAscii(view, 0, 4) === 'fLaC') {
    const flac = parseFlacHeader(view);
    codec = 'FLAC';
    isLossless = true;
    sampleRate = flac.sampleRate ?? null;
    channels = flac.channels ?? null;
    bitDepth = flac.bitDepth ?? null;
    headerDuration = flac.duration;
    if (flac.title) title = flac.title;
    if (flac.artist) artist = flac.artist;
    if (flac.album) album = flac.album;
    if (flac.coverArtUrl && !coverArtUrl) coverArtUrl = flac.coverArtUrl;
  } else if (formatBadge === 'WAV' || readAscii(view, 0, 4) === 'RIFF') {
    const wav = parseWavHeader(view);
    codec = wav.codec || 'WAV';
    isLossless = true;
    sampleRate = wav.sampleRate ?? null;
    channels = wav.channels ?? null;
    bitDepth = wav.bitDepth ?? null;
    headerDuration = wav.duration;
  } else if (formatBadge === 'AIFF' || readAscii(view, 0, 4) === 'FORM') {
    const aiff = parseAiffHeader(view);
    codec = aiff.codec || 'AIFF';
    isLossless = true;
    sampleRate = aiff.sampleRate ?? null;
    channels = aiff.channels ?? null;
    bitDepth = aiff.bitDepth ?? null;
    headerDuration = aiff.duration;
  } else if (formatBadge === 'OGG' || formatBadge === 'OPUS' || readAscii(view, 0, 4) === 'OggS') {
    const ogg = parseOggHeader(view);
    codec = ogg.codec || formatBadge;
    isLossless = false;
    sampleRate = ogg.sampleRate ?? null;
    channels = ogg.channels ?? null;
    bitrateKbps = ogg.bitrateKbps ?? null;
  } else if (formatBadge === 'M4A' || formatBadge === 'ALAC' || formatBadge === 'AAC') {
    let mp4Info = scanMp4ForAudioCodec(view);
    if (!mp4Info.codec && file.size > headSliceSize) {
      try {
        const tailStart = Math.max(0, file.size - 64 * 1024);
        const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
        mp4Info = scanMp4ForAudioCodec(new DataView(tailBuf));
      } catch {}
    }
    codec = mp4Info.codec || (formatBadge === 'ALAC' ? 'ALAC' : 'AAC');
    isLossless = mp4Info.isLossless ?? (codec === 'ALAC');
    bitDepth = mp4Info.bitDepth ?? null;
    sampleRate = mp4Info.sampleRate ?? null;
    channels = mp4Info.channels ?? null;
  } else if (formatBadge === 'MP3') {
    const mp3 = parseMp3FrameHeader(view, id3PayloadEnd);
    codec = 'MP3';
    isLossless = false;
    sampleRate = mp3.sampleRate ?? null;
    channels = mp3.channels ?? null;
    bitrateKbps = mp3.bitrateKbps ?? null;
  }

  // Get duration via Audio element (and immediately revoke temporary URL to avoid memory leaks!)
  let duration = headerDuration && Number.isFinite(headerDuration) && headerDuration > 0 ? headerDuration : 0;
  let needsBackendDecode = false;
  if (duration === 0 || codec === 'ALAC' || codec === 'AIFF' || codec === 'AIFC') {
    const audioObjUrl = URL.createObjectURL(file);
    try {
      const probe = await probeAudioElement(audioObjUrl);
      if (duration === 0 && probe.duration > 0) {
        duration = probe.duration;
      }
      if (probe.decodeFailed) {
        needsBackendDecode = true;
      }
    } finally {
      URL.revokeObjectURL(audioObjUrl);
    }
  }

  if (!bitrateKbps && duration > 0 && file.size > 0) {
    bitrateKbps = Math.round((file.size * 8) / (duration * 1000));
  }

  const filePath = (file as unknown as { path?: string }).path || undefined;
  const sourceLabel = formatSourceQualityBadge({
    codec,
    formatBadge,
    bitDepth,
    sampleRate,
    bitrateKbps,
    isLossless,
  });

  return {
    id,
    title,
    artist,
    album,
    duration,
    coverArtUrl,
    fileName: file.name,
    fileSize: file.size,
    fileBlob: file,
    filePath,
    formatBadge: codec === 'ALAC' ? 'ALAC' : formatBadge,
    codec,
    bitDepth,
    sampleRate,
    channels,
    bitrateKbps,
    isLossless,
    sourceLabel,
    needsBackendDecode,
  };
}

function decodeTextFrame(view: DataView, offset: number, size: number): string {
  if (size <= 1) return '';
  const encoding = view.getUint8(offset);
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset + 1, size - 1);

  if (encoding === 0 || encoding === 3) {
    return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
  } else if (encoding === 1 || encoding === 2) {
    return new TextDecoder('utf-16').decode(bytes).replace(/\0/g, '').trim();
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
}

function extractApicCover(view: DataView, offset: number, size: number): string | undefined {
  try {
    const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, size);
    let mimeEnd = 1;
    while (mimeEnd < bytes.length && bytes[mimeEnd] !== 0) {
      mimeEnd++;
    }
    const mime = new TextDecoder('ascii').decode(bytes.slice(1, mimeEnd)) || 'image/jpeg';

    let imgStart = mimeEnd + 2;
    while (imgStart < bytes.length && bytes[imgStart] !== 0) {
      imgStart++;
    }
    imgStart++;

    if (imgStart < bytes.length) {
      const imgBytes = bytes.slice(imgStart);
      const blob = new Blob([imgBytes], { type: mime });
      return URL.createObjectURL(blob);
    }
  } catch (err) {
    console.warn('APIC art extraction note:', err);
  }
  return undefined;
}

function probeAudioElement(url: string): Promise<{ duration: number; decodeFailed: boolean }> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve({ duration: 0, decodeFailed: false });
      return;
    }
    const tempAudio = new Audio();
    tempAudio.preload = 'metadata';
    let settled = false;
    const finish = (duration: number, decodeFailed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      tempAudio.onloadedmetadata = null;
      tempAudio.onerror = null;
      try {
        tempAudio.src = '';
        tempAudio.removeAttribute('src');
        tempAudio.load();
      } catch {}
      resolve({ duration, decodeFailed });
    };
    const timer = setTimeout(() => finish(0, false), 1500);
    tempAudio.onloadedmetadata = () => {
      finish(Number.isFinite(tempAudio.duration) ? tempAudio.duration : 0, false);
    };
    tempAudio.onerror = () => {
      finish(0, tempAudio.error?.code === 4);
    };
    tempAudio.src = url;
  });
}
