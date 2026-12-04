import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUTO_SYNC_MINUTES,
  MAX_AUTO_SYNC_MINUTES,
  MIN_AUTO_SYNC_MINUTES,
  computeNextAutoSyncAt,
  isAutoSyncDue,
  normalizeAutoSyncInterval,
} from "./auto-sync";

describe("enable-banking auto-sync helpers", () => {
  it("normalizes and clamps interval minutes within allowed bounds", () => {
    expect(normalizeAutoSyncInterval(undefined)).toBe(DEFAULT_AUTO_SYNC_MINUTES);
    expect(normalizeAutoSyncInterval(Number.NaN)).toBe(DEFAULT_AUTO_SYNC_MINUTES);
    expect(normalizeAutoSyncInterval(5)).toBe(MIN_AUTO_SYNC_MINUTES);
    expect(normalizeAutoSyncInterval(999999)).toBe(MAX_AUTO_SYNC_MINUTES);
    expect(normalizeAutoSyncInterval(44.6)).toBe(45);
    expect(normalizeAutoSyncInterval("180")).toBe(180);
  });

  it("evaluates due state based on enabled flag and last run timestamp", () => {
    const now = Date.parse("2026-12-03T12:00:00.000Z");

    expect(isAutoSyncDue(false, 60, null, now)).toBe(false);
    expect(isAutoSyncDue(true, 60, null, now)).toBe(true);
    expect(isAutoSyncDue(true, 60, "2026-12-03T11:30:00.000Z", now)).toBe(false);
    expect(isAutoSyncDue(true, 60, "2026-12-03T11:00:00.000Z", now)).toBe(true);
    expect(isAutoSyncDue(true, 60, "2026-12-03T10:15:00.000Z", now)).toBe(true);
  });

  it("computes next run ISO timestamp when enabled", () => {
    const now = Date.parse("2026-12-03T12:00:00.000Z");

    expect(computeNextAutoSyncAt(false, 60, null, now)).toBeNull();
    expect(computeNextAutoSyncAt(true, 60, null, now)).toBe("2026-12-03T12:01:00.000Z");
    expect(computeNextAutoSyncAt(true, 60, "2026-12-03T11:30:00.000Z", now)).toBe(
      "2026-12-03T12:30:00.000Z"
    );
    expect(computeNextAutoSyncAt(true, 60, "2026-12-03T10:00:00.000Z", now)).toBe(
      "2026-12-03T12:00:00.000Z"
    );
  });
});
