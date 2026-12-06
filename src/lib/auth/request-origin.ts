import type { NextRequest } from "next/server";

/**
 * Returns true when Monolith is running behind a trusted reverse proxy
 * (`TRUST_PROXY=1`, `true`, or `yes`).
 */
export function isTrustProxyEnabled(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function firstHeaderValue(request: NextRequest, name: string): string {
  return request.headers.get(name)?.split(",")[0]?.trim() || "";
}

/**
 * Returns true if the request arrived over HTTPS directly or via a trusted proxy.
 */
export function isHttpsRequest(request: NextRequest): boolean {
  if (request.nextUrl.protocol === "https:") return true;
  if (!isTrustProxyEnabled()) return false;
  return firstHeaderValue(request, "x-forwarded-proto").toLowerCase() === "https";
}

/**
 * Resolves the public origin for redirects and OAuth callbacks.
 * Forwarded headers (`x-forwarded-proto`, `x-forwarded-host`) are only honored
 * when `TRUST_PROXY` is enabled.
 */
export function getRequestOrigin(request: NextRequest): string {
  if (isTrustProxyEnabled()) {
    const rawProto = firstHeaderValue(request, "x-forwarded-proto").toLowerCase();
    const rawHost =
      firstHeaderValue(request, "x-forwarded-host") || firstHeaderValue(request, "host");

    if (rawHost && (rawProto === "https" || rawProto === "http")) {
      return `${rawProto}://${rawHost}`;
    }
    if (rawHost) {
      const proto = request.nextUrl.protocol === "https:" ? "https" : "http";
      return `${proto}://${rawHost}`;
    }
  }

  if (request.nextUrl.hostname === "0.0.0.0") {
    const hostHeader = firstHeaderValue(request, "host");
    if (hostHeader) {
      const proto = request.nextUrl.protocol === "https:" ? "https" : "http";
      return `${proto}://${hostHeader}`;
    }
  }

  return request.nextUrl.origin;
}

/**
 * Extracts the client IP for rate limiting when `TRUST_PROXY` is enabled.
 */
export function getClientIp(request: NextRequest, fallback = "local"): string {
  if (!isTrustProxyEnabled()) return fallback;
  return (
    firstHeaderValue(request, "x-forwarded-for") ||
    firstHeaderValue(request, "x-real-ip") ||
    fallback
  );
}
