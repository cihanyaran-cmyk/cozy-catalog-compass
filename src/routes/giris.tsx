import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Armchair } from "lucide-react";

export const Route = createFileRoute("/giris")({
  head: () => ({
    meta: [
      { title: "Giriş — CA MAĞAZA TAKİP" },
      { name: "description", content: "CA MAĞAZA TAKİP sistemine güvenli giriş." },
      { property: "og:title", content: "Giriş — CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Mobilya mağaza yönetim sistemine giriş." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Login,
});

function Login() {
  const { session } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (session) nav({ to: "/panel" }); }, [session, nav]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) toast.error("Giriş başarısız: e-posta veya şifre hatalı.");
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { emailRedirectTo: window.location.origin, data: { full_name: fullName } },
      });
      if (error) toast.error(error.message);
      else if (!data.session) toast.success("Kayıt alındı. E-postanıza gelen bağlantı ile hesabınızı onaylayın.");
    }
    setBusy(false);
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <Armchair className="h-8 w-8 text-sidebar-primary" />
          <span className="font-display text-xl font-semibold text-sidebar-accent-foreground">CA MAĞAZA TAKİP</span>
        </div>
        <div>
          <h1 className="font-display text-5xl leading-tight text-sidebar-accent-foreground">Mağazanızın tamamı,<br />tek ekranda.</h1>
          <p className="mt-4 max-w-md text-sidebar-foreground/80">Satış, stok, cari hesap, sipariş ve teslimat takibi — mobilya sektörüne özel.</p>
        </div>
        <p className="text-sm text-sidebar-foreground/60">© {new Date().getFullYear()} CA MAĞAZA TAKİP</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <h2 className="font-display text-3xl font-semibold">{mode === "in" ? "Giriş yap" : "Hesap oluştur"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === "in" ? "Hesabınızla devam edin." : "İlk kayıt olan kullanıcı Yönetici olur."}
            </p>
          </div>
          {mode === "up" && (
            <div className="space-y-2"><Label htmlFor="n">Ad Soyad</Label>
              <Input id="n" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
          )}
          <div className="space-y-2"><Label htmlFor="e">E-posta</Label>
            <Input id="e" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="p">Şifre</Label>
            <Input id="p" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <Button type="submit" className="w-full" disabled={busy}>{mode === "in" ? "Giriş yap" : "Kayıt ol"}</Button>
          <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground"
            onClick={() => setMode(mode === "in" ? "up" : "in")}>
            {mode === "in" ? "Hesabınız yok mu? Kayıt olun" : "Zaten hesabınız var mı? Giriş yapın"}
          </button>
        </form>
      </div>
    </div>
  );
}
