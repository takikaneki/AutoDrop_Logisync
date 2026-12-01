const path = require("path");
const multer = require("multer");

const ALLOWED_VIDEO_MIMES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-msvideo",
  "video/mpeg",
];

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".avi", ".mpeg", ".mpg", ".m4v"]);

const MAX_VIDEO_SIZE_BYTES = Number(process.env.MAX_VIDEO_SIZE_MB || 50) * 1024 * 1024;
const MAX_PROOF_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Verifies real binary magic bytes for supported video container formats so spoofed
 * MIME types or disguised executables/scripts cannot be uploaded.
 */
function validateVideoBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, message: "Uploaded video file is empty or corrupted." };
  }

  // MP4 / MOV / M4V: ISO Base Media File Format ('ftyp' at bytes 4..7)
  const boxType = buffer.slice(4, 8).toString("ascii");
  if (boxType === "ftyp" || boxType === "moov" || boxType === "wide" || boxType === "mdat") {
    return { valid: true };
  }

  // WebM / Matroska: EBML header 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { valid: true };
  }

  // AVI: 'RIFF' .... 'AVI '
  if (
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "AVI "
  ) {
    return { valid: true };
  }

  // MPEG Program/Elementary Stream: 00 00 01 BA or 00 00 01 B3
  if (
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    buffer[2] === 0x01 &&
    (buffer[3] === 0xba || buffer[3] === 0xb3)
  ) {
    return { valid: true };
  }

  return {
    valid: false,
    message: "Invalid video file signature. Please upload a genuine MP4, WebM, MOV, AVI, or MPEG video.",
  };
}

/**
 * Validates rider delivery proof photo payloads (base64 JPEG/PNG/WebP data URI or Cloudinary HTTPS URL).
 * Blocks SVG/HTML/JS payloads and oversized data URIs.
 */
function validateDeliveryProofImage(proof) {
  if (!proof) return { valid: true };
  if (typeof proof !== "string") {
    return { valid: false, message: "Invalid delivery proof image format." };
  }

  const trimmed = proof.trim();
  if (!trimmed) return { valid: true };

  // Allow verified Cloudinary HTTPS image URLs
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" && parsed.hostname === "res.cloudinary.com") {
        return { valid: true };
      }
    } catch {
      /* fall through */
    }
    return { valid: false, message: "Delivery proof image URL must originate from trusted storage." };
  }

  // Allow safe raster image data URIs only (explicitly excludes image/svg+xml)
  const match = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      valid: false,
      message: "Delivery proof must be a valid JPEG, PNG, or WebP image.",
    };
  }

  const base64Body = match[2].replace(/\s+/g, "");
  const approxBytes = Math.floor((base64Body.length * 3) / 4);
  if (approxBytes > MAX_PROOF_IMAGE_BYTES) {
    return {
      valid: false,
      message: "Delivery proof image exceeds the 5 MB limit.",
    };
  }

  return { valid: true };
}

const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    const mimeOk = ALLOWED_VIDEO_MIMES.includes(file.mimetype);
    const extOk = !ext || ALLOWED_VIDEO_EXTS.has(ext);
    if (!mimeOk || !extOk) {
      return cb(new Error("Only supported video files (MP4, WebM, MOV, AVI, MPEG) are allowed."));
    }
    cb(null, true);
  },
});

module.exports = {
  uploadVideo,
  validateVideoBuffer,
  validateDeliveryProofImage,
};
