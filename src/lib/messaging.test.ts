import { describe, expect, it } from "vitest";
import { businessPhone } from "./messaging";

describe("İşletme cep telefonu", () => {
  it("Türkiye cep telefonunu ülke koduyla kaydeder", () => {
    expect(businessPhone.parse("0532 123 45 67")).toBe("+905321234567");
    expect(businessPhone.parse("+90 (532) 123-45-67")).toBe("+905321234567");
  });
  it("geçersiz numarayı reddeder", () => {
    expect(businessPhone.safeParse("123").success).toBe(false);
    expect(businessPhone.safeParse("telefon").success).toBe(false);
  });
});