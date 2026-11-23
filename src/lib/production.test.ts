import { describe, it, expect } from "vitest";
import { canShipProcurement, reminderDate, reminderDue, surveyDate, surveyDue } from "./production";

describe("Sevkiyatta tedarikçi mal kabulü", () => {
  it("bekleyen tedarikçi siparişini sevkiyatta teslim alabilir", () => {
    expect(canShipProcurement(true, ["requested", "accepted", "ready", "received"])).toBe(true);
    expect(canShipProcurement(false, ["requested"])).toBe(false);
    expect(canShipProcurement(true, ["rejected"])).toBe(false);
    expect(canShipProcurement(true, [])).toBe(false);
  });
});

describe("Üretim bildirim tarihleri", () => {
  it("termin tarihinden tam 5 gün önce hatırlatır", () => {
    expect(reminderDate("2026-12-03")).toBe("2026-11-28");
    expect(reminderDue("2026-12-03", "accepted", "2026-11-27")).toBe(false);
    expect(reminderDue("2026-12-03", "accepted", "2026-11-28")).toBe(true);
    expect(reminderDue("2026-12-03", "ready", "2026-11-28")).toBe(false);
  });
  it("teslimden tam 1 hafta sonra anket açar", () => {
    expect(surveyDate("2026-12-28")).toBe("2027-01-04");
    expect(surveyDue("2026-12-28", "delivered", "2027-01-03")).toBe(false);
    expect(surveyDue("2026-12-28", "delivered", "2027-01-04")).toBe(true);
    expect(surveyDue("2026-12-28", "shipped", "2027-01-04")).toBe(false);
  });
});