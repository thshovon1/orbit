import { toast } from "@/app/store";

export async function toastCopy(text: string, what = "Value") {
  try {
    await navigator.clipboard.writeText(text);
    toast({ tone: "success", title: `${what} copied` });
  } catch {
    toast({ tone: "error", title: "Clipboard unavailable" });
  }
}
