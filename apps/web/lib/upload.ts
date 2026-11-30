import { api } from "./api";

/** Upload one image through the API's upload session (type and size are checked server-side). */
export async function uploadImage(file: File, businessId?: string): Promise<{ id: string; fileUrl: string }> {
  const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", {
    method: "POST", body: { kind: "image", mimeType: file.type, byteSize: file.size, ...(businessId && { businessId }) },
  });
  const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? "Upload failed");
  return body.asset as { id: string; fileUrl: string };
}
