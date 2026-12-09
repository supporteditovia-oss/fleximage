function getOneshotApiConfig() {
  return {
    url: (process.env.ONESHOT_API_URL || "").replace(/\/$/, ""),
    key: process.env.ONESHOT_API_KEY,
  };
}

async function getAppSettings(supabase) {
  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("key, value")
      .in("key", [
        "force_kie_ai",
        "fallback_timeout_ms",
      ]);
    if (error) throw error;
    const map = new Map((data || []).map((row) => [row.key, row.value]));
    return {
      forceKieAi: map.get("force_kie_ai") === "true",
      fallbackTimeoutMs: Number(map.get("fallback_timeout_ms")) || 90000,
    };
  } catch {
    return {
      forceKieAi: false,
      fallbackTimeoutMs: 90000,
    };
  }
}

function isGoogleAiPromptFlagged(input) {
  const text = String(
    input && input.message
      ? input.message
      : input && input.error
        ? typeof input.error === "string"
          ? input.error
          : JSON.stringify(input.error)
        : typeof input === "string"
          ? input
          : JSON.stringify(input || ""),
  )
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    (text.includes("prompt") && text.includes("flagg") && text.includes("google")) ||
    text.includes("prompt flagge par google ai") ||
    text.includes("safety policy") ||
    text.includes("rejected by the model") ||
    text.includes("could not complete the request") ||
    text.includes("content policy") ||
    text.includes("violat") && text.includes("policy") ||
    text.includes("blocked by safety") ||
    text.includes("unsafe")
  );
}

function normalizeUploadContentType(contentType, filename) {
  const raw = String(contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (raw && raw !== "application/octet-stream") return raw;

  const ext = String(filename || "")
    .split(".")
    .pop()
    ?.toLowerCase();
  const byExt = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    heic: "image/heic",
    heif: "image/heif",
  };
  return (ext && byExt[ext]) || "image/jpeg";
}

function buildSignedPutHeaders(signData, contentType, sizeBytes) {
  const headers = {
    "Content-Type": contentType,
    "Content-Length": String(sizeBytes),
  };
  const extra =
    signData?.requiredHeaders ||
    signData?.headers ||
    signData?.uploadHeaders;
  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    for (const [key, value] of Object.entries(extra)) {
      if (value != null && value !== "") {
        headers[key] = String(value);
      }
    }
  }
  // Sign response may pin Content-Type — always match what was declared at sign time.
  if (signData?.contentType) {
    headers["Content-Type"] = String(signData.contentType);
  }
  return headers;
}

async function uploadToOneshotApi(imageBuffer, filename, contentType) {
  const config = getOneshotApiConfig();
  if (!config.url || !config.key) {
    throw new Error("Missing ONESHOT_API_URL or ONESHOT_API_KEY");
  }

  const safeFilename = String(filename || "image.jpg").replace(/[^\w.\-]+/g, "_");
  const normalizedType = normalizeUploadContentType(contentType, safeFilename);
  const bodyBytes =
    imageBuffer instanceof Uint8Array ? imageBuffer : new Uint8Array(imageBuffer);
  const sizeBytes = bodyBytes.byteLength;

  const signResponse = await fetch(`${config.url}/v1/uploads/sign`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.key,
    },
    body: JSON.stringify({
      filename: safeFilename,
      contentType: normalizedType,
      sizeBytes,
    }),
  });
  if (!signResponse.ok) {
    const signText = await signResponse.text().catch(() => "");
    throw new Error(
      `OneshotAPI upload/sign error: ${signResponse.status}${signText ? `: ${signText.slice(0, 120)}` : ""}`,
    );
  }
  const signData = await signResponse.json();
  if (!signData?.uploadUrl || !signData?.fileId) {
    throw new Error("OneshotAPI upload/sign returned invalid payload");
  }

  const putHeaders = buildSignedPutHeaders(signData, normalizedType, sizeBytes);
  const putResponse = await fetch(signData.uploadUrl, {
    method: "PUT",
    headers: putHeaders,
    body: bodyBytes,
  });
  if (!putResponse.ok) {
    const putText = await putResponse.text().catch(() => "");
    console.error("[oneshot] file PUT failed", {
      status: putResponse.status,
      contentType: putHeaders["Content-Type"],
      sizeBytes,
      body: putText.slice(0, 240),
    });
    throw new Error(`OneshotAPI file PUT error: ${putResponse.status}`);
  }

  const completeResponse = await fetch(`${config.url}/v1/uploads/complete`, {
    method: "POST",
    headers: {
      "x-api-key": config.key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fileId: signData.fileId }),
  });
  if (!completeResponse.ok) {
    throw new Error(`OneshotAPI upload/complete error: ${completeResponse.status}`);
  }

  return signData.fileId;
}

async function uploadImageUrlsToOneshot(imageUrls) {
  let lastError = null;
  const ids = await Promise.all(
    imageUrls.map(async (publicUrl) => {
      try {
        const imgResp = await fetch(publicUrl);
        if (!imgResp.ok) throw new Error(`Failed to download ${publicUrl}`);
        const contentType = imgResp.headers.get("content-type") || "image/jpeg";
        const buffer = Buffer.from(await imgResp.arrayBuffer());
        const filename = publicUrl.split("/").pop()?.split("?")[0] || "image.jpg";
        return await uploadToOneshotApi(buffer, filename, contentType);
      } catch (err) {
        lastError = err;
        console.error("Failed to upload image to OneshotAPI", err);
        return null;
      }
    }),
  );
  const fileIds = ids.filter((id) => typeof id === "string");
  if (fileIds.length !== imageUrls.length) {
    throw (
      lastError ||
      new Error("OneshotAPI reference upload failed for one or more images")
    );
  }
  return fileIds;
}

/** Nano Banana 2 only — never Pro (`default` / `pro` are blocked). */
const ONESHOT_MODEL_VARIANT = "fast";

function resolveOneshotModelVariant(requested) {
  const raw = String(requested || ONESHOT_MODEL_VARIANT).toLowerCase();
  if (raw !== ONESHOT_MODEL_VARIANT) {
    console.warn(
      "[oneshot] Blocked modelVariant",
      raw,
      "→ forcing fast (Nano Banana 2 only; Pro forbidden)",
    );
  }
  return ONESHOT_MODEL_VARIANT;
}

/**
 * OneShot refuse > 3000 caractères. Si on doit couper, on garde le début (consignes clés)
 * ET la demande du client en fin de prompt (« User request: … ») au lieu de la perdre.
 */
function fitOneshotPrompt(prompt, max = 3000) {
  const text = String(prompt || "");
  if (text.length <= max) return text;
  const idx = text.lastIndexOf("User request:");
  if (idx < 0) return text.slice(0, max);
  const tail = text.slice(idx, idx + 600);
  return `${text.slice(0, max - tail.length - 1)} ${tail}`.slice(0, max);
}

async function createOneshotJob(prompt, options = {}) {
  const config = getOneshotApiConfig();
  if (!config.url || !config.key) {
    throw new Error("Missing ONESHOT_API_URL or ONESHOT_API_KEY");
  }

  if (!options.generationId || typeof options.generationId !== "string") {
    throw new Error(
      "createOneshotJob requires options.generationId — call via generateImageOnce only",
    );
  }

  const modelVariant = resolveOneshotModelVariant(
    options && options.modelVariant,
  );

  const payload = {
    model: "nano-banana",
    // OneShot returns 422 validation_error if prompt > 3000 chars.
    prompt: fitOneshotPrompt(prompt),
    options: {
      modelVariant,
      // Allow glamorous / adult-leaning lifestyle prompts (Google may still refuse some).
      safetyFilters: false,
      // Request max output; OneShot may still deliver ~1K today — we upscale on store.
      imageSize: "4K",
      aspectRatio: (options && options.aspectRatio) || "9:16",
      // Strict single-image policy — never request variants or multiple candidates.
      numberOfImages: 1,
      candidateCount: 1,
      n: 1,
      ...((options && options.referenceFileIds && options.referenceFileIds.length > 0)
        ? { referenceFileIds: options.referenceFileIds }
        : {}),
    },
  };

  console.log(
    "[oneshot] createJob BILLABLE",
    JSON.stringify({
      generationId: options.generationId,
      modelVariant: payload.options.modelVariant,
      aspectRatio: payload.options.aspectRatio,
      promptLen: payload.prompt.length,
      refs: (payload.options.referenceFileIds || []).length,
      numberOfImages: payload.options.numberOfImages,
      candidateCount: payload.options.candidateCount,
      caller: options.caller || "unknown",
    }),
  );

  const response = await fetch(`${config.url}/v1/jobs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.key,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    const error = new Error(`OneshotAPI error: ${response.status}: ${text}`);
    error.status = response.status;
    error.body = text;
    throw error;
  }

  const json = await response.json();
  if (json && typeof json === "object") {
    json._requestedModelVariant = modelVariant;
  }
  return json;
}

async function getOneshotJobStatus(jobId) {
  const config = getOneshotApiConfig();
  if (!config.url || !config.key) {
    throw new Error("Missing ONESHOT_API_URL or ONESHOT_API_KEY");
  }

  const response = await fetch(`${config.url}/v1/jobs/${jobId}`, {
    method: "GET",
    headers: { "x-api-key": config.key },
  });

  if (!response.ok) {
    const text = await response.text();
    const error = new Error(`OneshotAPI error: ${response.status}: ${text}`);
    error.status = response.status;
    error.body = text;
    throw error;
  }

  return response.json();
}

module.exports = {
  fitOneshotPrompt,
  ONESHOT_MODEL_VARIANT,
  resolveOneshotModelVariant,
  getOneshotApiConfig,
  getAppSettings,
  isGoogleAiPromptFlagged,
  uploadImageUrlsToOneshot,
  createOneshotJob,
  getOneshotJobStatus,
};
