const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { VIDEO_V2V_MAX_SIZE_BYTES } = require("./video-limits");

function cleanEnv(value) {
  if (value == null) return "";
  let text = String(value).trim();
  // Strip wrapping quotes accidentally stored in env managers.
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  // Remove BOM / zero-width / stray newlines that break SigV4.
  return text.replace(/^\uFEFF/, "").replace(/[\r\n\u200B-\u200D\uFEFF]/g, "");
}

function getR2Config() {
  const accountId = cleanEnv(process.env.R2_ACCOUNT_ID);
  const accessKeyId = cleanEnv(process.env.R2_ACCESS_KEY_ID);
  const secretAccessKey = cleanEnv(process.env.R2_SECRET_ACCESS_KEY);
  const bucketName = cleanEnv(process.env.R2_BUCKET_NAME);
  const publicUrl = cleanEnv(process.env.R2_PUBLIC_URL);
  const explicitEndpoint = cleanEnv(process.env.R2_ENDPOINT);

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicUrl) {
    throw Object.assign(new Error("Configuration R2 manquante"), {
      status: 500,
      code: "missing_r2_env",
    });
  }

  const endpoint =
    explicitEndpoint ||
    `https://${accountId}.r2.cloudflarestorage.com`;

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
    endpoint,
  };
}

let s3Client = null;

function getS3Client() {
  if (!s3Client) {
    const config = getR2Config();
    s3Client = new S3Client({
      region: "auto",
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // Required for AWS SDK JS >= 3.729 with Cloudflare R2.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      forcePathStyle: true,
    });
  }
  return s3Client;
}

async function uploadToR2(key, body, contentType) {
  const config = getR2Config();
  const client = getS3Client();
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: key,
      Body: payload,
      ContentType: contentType,
      ContentLength: payload.length,
    }),
  );
  return `${config.publicUrl.replace(/\/$/, "")}/${key}`;
}

async function deleteFromR2(key) {
  if (!key) return;
  const config = getR2Config();
  const client = getS3Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucketName,
      Key: key,
    }),
  );
}

async function listR2Objects(prefix, maxKeys = 300) {
  const config = getR2Config();
  const client = getS3Client();
  const objects = [];
  let token;

  while (objects.length < maxKeys) {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: config.bucketName,
        Prefix: prefix,
        ContinuationToken: token,
        MaxKeys: Math.min(1000, maxKeys - objects.length),
      }),
    );

    for (const entry of response.Contents || []) {
      if (!entry.Key) continue;
      objects.push({
        key: entry.Key,
        lastModified: entry.LastModified || null,
      });
    }

    if (!response.IsTruncated || !response.NextContinuationToken) break;
    token = response.NextContinuationToken;
  }

  return objects;
}

async function createPresignedVideoUploadUrl(userId, { contentType, fileSizeBytes }) {
  let mime = String(contentType || "video/mp4").trim().toLowerCase();
  if (mime === "application/octet-stream" || mime === "") {
    mime = "video/mp4";
  }
  if (!mime.startsWith("video/")) {
    throw Object.assign(new Error("Format vidéo invalide"), {
      status: 422,
      code: "INVALID_VIDEO_TYPE",
    });
  }
  const size = Number(fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    throw Object.assign(new Error("Taille vidéo invalide"), {
      status: 422,
      code: "INVALID_VIDEO_SIZE",
    });
  }
  if (size > VIDEO_V2V_MAX_SIZE_BYTES) {
    throw Object.assign(
      new Error(
        `Vidéo trop lourde (max ${Math.round(VIDEO_V2V_MAX_SIZE_BYTES / (1024 * 1024))} Mo).`,
      ),
      { status: 422, code: "VIDEO_TOO_LARGE" },
    );
  }

  const config = getR2Config();
  const ext = mime.split("/")[1]?.replace(/[^a-z0-9+.-]/gi, "") || "mp4";
  const key = `inputs/${userId}/${Date.now()}-source.${ext}`;
  const client = getS3Client();
  const uploadUrl = await getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: key,
      ContentType: mime,
      ContentLength: size,
    }),
    { expiresIn: 900 },
  );
  const videoUrl = `${config.publicUrl.replace(/\/$/, "")}/${key}`;
  return { uploadUrl, videoUrl, key };
}

function isOwnedR2PublicUrl(url) {
  try {
    const config = getR2Config();
    const publicBase = config.publicUrl.replace(/\/$/, "");
    return String(url).startsWith(`${publicBase}/inputs/`);
  } catch {
    return false;
  }
}

async function uploadInputVideoToR2(userId, dataUrl) {
  const match = String(dataUrl).match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length) return null;
  const { normalizeVideoDataUrlContentType } = require("./media-buffer-sniff");
  const contentType = normalizeVideoDataUrlContentType(match[1], buffer);
  const ext =
    contentType === "video/quicktime"
      ? "mov"
      : contentType.split("/")[1]?.replace(/[^a-z0-9+.-]/gi, "") || "mp4";
  const key = `inputs/${userId}/${Date.now()}-source.${ext}`;
  return uploadToR2(key, buffer, contentType);
}

/** Limites d'upload : taille par image et nombre max (anti-abus / coûts). */
const INPUT_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const INPUT_IMAGE_MAX_COUNT = 6;

/**
 * Détecte le VRAI type d'image par sa signature binaire (ignore le type déclaré
 * par le navigateur). Seuls JPEG, PNG et WebP sont acceptés : pas de SVG, HTML, etc.
 */
function sniffInputImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }
  if (buffer[0] === 0x89 && buffer.toString("ascii", 1, 4) === "PNG") {
    return { contentType: "image/png", ext: "png" };
  }
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { contentType: "image/webp", ext: "webp" };
  }
  return null;
}

async function uploadInputImagesToR2(userId, images) {
  if (!images || images.length === 0) return [];

  const list = images.slice(0, INPUT_IMAGE_MAX_COUNT);
  const uploaded = await Promise.all(
    list.map(async (dataUrl, i) => {
      const match = String(dataUrl).match(/^data:image\/[\w+.-]+;base64,([\s\S]+)$/);
      if (!match) return null;
      const buffer = Buffer.from(match[1], "base64");
      if (buffer.length === 0 || buffer.length > INPUT_IMAGE_MAX_BYTES) return null;
      const sniffed = sniffInputImageType(buffer);
      if (!sniffed) return null;
      const key = `inputs/${userId}/${Date.now()}-${i}.${sniffed.ext}`;
      return uploadToR2(key, buffer, sniffed.contentType);
    }),
  );

  return uploaded.filter((url) => typeof url === "string");
}

async function downloadAndStoreImages(larpId, sourceUrls) {
  const { enhanceGeneratedImageBuffer } = require("./enhance-image");
  const r2Urls = [];
  for (let i = 0; i < sourceUrls.length; i++) {
    const sourceUrl = sourceUrls[i];
    try {
      const controller = new AbortController();
      const fetchTimer = setTimeout(() => controller.abort(), 15_000);
      let response;
      try {
        response = await fetch(sourceUrl, { signal: controller.signal });
      } finally {
        clearTimeout(fetchTimer);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let contentType = response.headers.get("content-type") || "image/jpeg";
      let buffer = Buffer.from(await response.arrayBuffer());
      const enhanced = await enhanceGeneratedImageBuffer(buffer, contentType);
      buffer = enhanced.buffer;
      contentType = enhanced.contentType;
      const ext = enhanced.extension;
      const key = `larps/${larpId}/${i}${ext}`;
      r2Urls.push(await uploadToR2(key, buffer, contentType));
    } catch (err) {
      console.error("R2 re-upload failed, keeping source URL", err);
      r2Urls.push(sourceUrl);
    }
  }
  return r2Urls;
}

async function downloadAndStoreVideo(larpId, sourceUrl) {
  try {
    const controller = new AbortController();
    const fetchTimer = setTimeout(() => controller.abort(), 45_000);
    let response;
    try {
      response = await fetch(sourceUrl, { signal: controller.signal });
    } finally {
      clearTimeout(fetchTimer);
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "video/mp4";
    const buffer = Buffer.from(await response.arrayBuffer());
    const key = `larps/${larpId}/video.mp4`;
    return [await uploadToR2(key, buffer, contentType)];
  } catch (err) {
    console.error("R2 video store failed, keeping source URL", err);
    return [sourceUrl];
  }
}

module.exports = {
  uploadToR2,
  deleteFromR2,
  listR2Objects,
  uploadInputImagesToR2,
  uploadInputVideoToR2,
  createPresignedVideoUploadUrl,
  isOwnedR2PublicUrl,
  downloadAndStoreImages,
  downloadAndStoreVideo,
  getR2Config,
  getS3Client,
};
