import crypto from "node:crypto";

/**
 * Validates the `x-device-key` header against `process.env.DEVICE_API_KEY`
 * using constant-time comparison.
 */
export function deviceAuth(req, res, next) {
  const expectedKey = process.env.DEVICE_API_KEY;
  const providedKey = req.get("x-device-key");

  if (!expectedKey || typeof providedKey !== "string" || providedKey.length === 0) {
    return res.status(401).json({
      ok: false,
      error: "Unauthorized: missing or invalid x-device-key header",
    });
  }

  const expectedBuf = Buffer.from(expectedKey, "utf8");
  const providedBuf = Buffer.from(providedKey, "utf8");

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return res.status(401).json({
      ok: false,
      error: "Unauthorized: missing or invalid x-device-key header",
    });
  }

  return next();
}
