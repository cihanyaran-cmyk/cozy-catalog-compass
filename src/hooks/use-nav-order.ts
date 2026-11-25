import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { moveNavItem, navOrderKey, normalizeNavOrder } from "@/lib/nav-order";

function cachedOrder(userId: string): unknown {
  try { return JSON.parse(localStorage.getItem(navOrderKey(userId)) ?? localStorage.getItem("nav-order") ?? "null"); }
  catch { return null; }
}
function cacheOrder(userId: string, order: string[]) {
  try { localStorage.setItem(navOrderKey(userId), JSON.stringify(order)); } catch { /* Cloud remains the source of truth. */ }
}
async function writeOrder(userId: string, order: string[]) {
  const { error } = await supabase.from("profiles").update({ nav_order: order }).eq("id", userId).select("id").single();
  if (error) throw error;
}

export function useNavOrder(userId: string | undefined, available: readonly string[]) {
  const [state, setState] = useState({ userId: "", order: [...available], ready: false, saving: false, error: "" });
  const latest = useRef([...available]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const currentUser = useRef(userId);
  const version = useRef(0);
  currentUser.current = userId;

  useEffect(() => {
    let active = true;
    version.current += 1;
    if (!userId) return;
    const local = cachedOrder(userId);
    const initial = normalizeNavOrder(local, available);
    latest.current = initial;
    setState({ userId, order: initial, ready: false, saving: false, error: "" });
    void (async () => {
      try {
        await queue.current;
        const { data, error } = await supabase.from("profiles").select("nav_order").eq("id", userId).single();
        if (error) throw error;
        if (!active) return;
        const order = normalizeNavOrder(data.nav_order ?? local, available);
        if (data.nav_order === null && Array.isArray(local) && local.length > 0) await writeOrder(userId, order);
        if (!active) return;
        cacheOrder(userId, order);
        try { localStorage.removeItem("nav-order"); } catch { /* Optional legacy cache. */ }
        latest.current = order;
        setState({ userId, order, ready: true, saving: false, error: "" });
      } catch {
        if (active) setState(s => ({ ...s, ready: false, error: "Menü sırası yüklenemedi. Sayfayı yenileyin." }));
      }
    })();
    return () => { active = false; };
  }, [userId, available]);

  function save(order: string[]) {
    if (!userId || state.userId !== userId || !state.ready) return;
    const id = userId;
    const revision = ++version.current;
    latest.current = order;
    cacheOrder(id, order);
    setState(s => ({ ...s, order, saving: true, error: "" }));
    queue.current = queue.current.then(async () => {
      try {
        await writeOrder(id, order);
        if (currentUser.current === id && revision === version.current) setState(s => ({ ...s, saving: false }));
      } catch {
        if (currentUser.current === id && revision === version.current) setState(s => ({ ...s, saving: false, error: "Menü sırası kaydedilemedi." }));
      }
    });
  }

  return {
    order: state.userId === userId ? state.order : [...available],
    ready: state.userId === userId && state.ready,
    saving: state.userId === userId && state.saving,
    error: state.userId === userId ? state.error : "",
    move: (visible: readonly string[], index: number, direction: number) => save(moveNavItem(latest.current, visible, index, direction)),
    retry: () => save([...latest.current]),
  };
}