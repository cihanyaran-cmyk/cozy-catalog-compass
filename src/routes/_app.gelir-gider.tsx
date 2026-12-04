import { createFileRoute } from "@tanstack/react-router";
import { ExpenseReport } from "@/components/app/ExpenseReport";
import { PageHeader } from "@/components/app/PageHeader";
import { PinnedList } from "@/components/app/PinnedList";

export const Route = createFileRoute("/_app/gelir-gider")({
  head: () => ({
    meta: [
      { title: "İşletme Giderleri (Masraf) Raporu — CA MAĞAZA TAKİP" },
      {
        name: "description",
        content:
          "Tarih aralığına göre gerçek işletme giderleri (masraf) raporu; tahsilat, tedarikçi ödemesi ve virman hariç.",
      },
      { property: "og:title", content: "İşletme Giderleri (Masraf) Raporu — CA MAĞAZA TAKİP" },
      {
        property: "og:description",
        content: "Kira, personel, elektrik/su, nakliye ve diğer masraf başlıklarının dağılımı.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OperatingExpenses,
});

function OperatingExpenses() {
  return (
    <PinnedList
      header={
        <PageHeader
          title="İşletme Giderleri (Masraf) Raporu"
          description="Yalnızca gerçek işletme giderleri: tahsilat, müşteri iadesi, tedarikçi ödemesi, virman, açılış/devir ve sayım farkı dekontları sayılmaz."
        />
      }
    >
      <ExpenseReport embedded />
    </PinnedList>
  );
}
