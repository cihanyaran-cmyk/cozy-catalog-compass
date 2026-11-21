import { describe, it, expect } from "vitest";
import { isLate } from "./orders";

describe("geciken sipariş", () => {
  it("teslim tarihi geçmiş ve açık sipariş gecikmiştir", () => {
    expect(isLate({ status: "production", delivery_date: "2026-11-20" }, "2026-11-21")).toBe(true);
  });
  it("teslim tarihi bugün olan gecikmiş sayılmaz", () => {
    expect(isLate({ status: "ready", delivery_date: "2026-11-21" }, "2026-11-21")).toBe(false);
  });
  it("teslim edilmiş veya iptal sipariş gecikmiş sayılmaz", () => {
    expect(isLate({ status: "delivered", delivery_date: "2026-01-01" }, "2026-11-21")).toBe(false);
    expect(isLate({ status: "cancelled", delivery_date: "2026-01-01" }, "2026-11-21")).toBe(false);
  });
});
