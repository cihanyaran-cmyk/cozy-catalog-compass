import { describe, expect, it } from "vitest";
import { cashFlowSummary, supplierOrderGroup, supplierOrderMatches, customerApprovalAllows, validateTransfer } from "./business-controls";
describe("virman", () => {
 it("kaynak ve hedef aynı olamaz", () => { expect(validateTransfer("cash:a","cash:a",100,"Virman")).toBe("Kaynak ve hedef aynı olamaz."); });
 it("pozitif iki ondalıklı tutar gerekir", () => { expect(validateTransfer("cash:a","supplier:b",-10,"Virman")).not.toBeNull(); expect(validateTransfer("cash:a","supplier:b",10.001,"Virman")).not.toBeNull(); expect(validateTransfer("cash:a","supplier:b",150.25,"Virman")).toBeNull(); });
});
describe("gelir gider", () => {
 it("silinen giriş çıkışlar gelir gider toplamına katılmaz", () => { expect(cashFlowSummary([{direction:"in",amount:100,ref_type:null,cancelled_at:"2026-11-21"},{direction:"out",amount:50,ref_type:null}])).toEqual({income:0,expense:50,net:-50}); });
 it("kasa banka arası virman gelir gideri şişirmez", () => { expect(cashFlowSummary([{direction:"in",amount:1000,ref_type:"payment"},{direction:"out",amount:250,ref_type:null},{direction:"out",amount:500,ref_type:"virman_internal"},{direction:"in",amount:500,ref_type:"virman_internal"}])).toEqual({income:1000,expense:250,net:750}); });
});
describe("tedarikçi sipariş filtreleri", () => {
 it("bekleyen onaylanmış onaylanmamış grupları", () => { expect(supplierOrderGroup("ordered","requested")).toBe("pending"); expect(supplierOrderGroup("ordered","accepted")).toBe("approved"); expect(supplierOrderGroup("cancelled","rejected")).toBe("unapproved"); });
});

describe("isteğe bağlı onay", () => {
 it("onay alınsın seçiliyken müşteri onayı olmadan ilerlemez", () => { expect(customerApprovalAllows(true,false)).toBe(false); expect(customerApprovalAllows(true,true)).toBe(true); });
 it("onay alınmasın seçiliyken müşteri onayı olmadan ilerler", () => { expect(customerApprovalAllows(false,false)).toBe(true); });
});
describe("bekleyen tedarikçi siparişleri", () => {
 it("henüz teslim alınmayan onaylı ve onaysız siparişleri gösterir", () => { expect(supplierOrderMatches("pending","ordered","requested")).toBe(true); expect(supplierOrderMatches("pending","ordered","accepted")).toBe(true); expect(supplierOrderMatches("pending","received","received")).toBe(false); });
 it("onaylanmamış menüsünde bekleyen ve reddedilen siparişler vardır", () => { expect(supplierOrderMatches("unapproved","ordered","requested")).toBe(true); expect(supplierOrderMatches("unapproved","cancelled","rejected")).toBe(true); expect(supplierOrderMatches("unapproved","ordered","accepted")).toBe(false); });
});
