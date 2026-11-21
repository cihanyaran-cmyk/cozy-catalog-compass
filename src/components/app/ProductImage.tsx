import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
export function ProductImage({ value, alt, className }: { value: string; alt: string; className?: string }) {
 const path = value.startsWith("storage:") ? value.slice(8) : "";
 const image = useQuery({ queryKey: ["product-image", path], enabled: Boolean(path), staleTime: 50 * 60 * 1000, queryFn: async () => {
  const { data, error } = await supabase.storage.from("product-images").createSignedUrl(path, 3600); if (error) throw error; return data.signedUrl;
 } });
 const url = path ? image.data : value;
 return url ? <img src={url} alt={alt} className={className} /> : null;
}
