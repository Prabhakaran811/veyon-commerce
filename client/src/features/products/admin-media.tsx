"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Star, Upload } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { withAccess } from "@/features/catalog/catalog-client";
import { inputStyle } from "@/features/catalog/taxonomy";
import { ApiRequestError, mutateApiData } from "@/services/api";
import { ProductImage } from "./card";
import { assetUrl, documentTypes, type AdminProduct, type ProductOptions } from "./model";

const updated = z.object({ id: z.uuid() });
const removed = z.object({ deleted: z.literal(true) });
function upload(path: string, method: "POST" | "PATCH", file: File, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, assetUrl(path));
    request.withCredentials = true;
    request.timeout = 45000;
    request.setRequestHeader("X-VEYON-CSRF", "1");
    request.setRequestHeader("Content-Type", file.type);
    request.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(100 * event.loaded / event.total)); };
    request.onerror = request.ontimeout = () => reject(new Error("Upload interrupted. Check your connection and try again."));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve();
      const response = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
      let message;
      try { message = response.safeParse(JSON.parse(request.responseText)).data?.error; } catch {}
      reject(new ApiRequestError(request.status, message?.code ?? "UPLOAD_FAILED", message?.message ?? "Upload failed"));
    };
    request.send(file);
  });
}

function UploadPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = URL.createObjectURL(file);
    // Wait for the effect to allocate the preview URL after mount.
    const timer = setTimeout(() => setUrl(value), 0);
    return () => { clearTimeout(timer); URL.revokeObjectURL(value); };
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={file.name} className="size-12 rounded border border-border object-contain" /> : null;
}

export function ProductMedia({ product, options, images, updated: refresh }: {
  product: AdminProduct; options: ProductOptions; images: boolean; updated: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<number>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notification, setNotification] = useState("");
  const allowed = images ? ["image/png", "image/jpeg", "image/webp"] : ["application/pdf"];
  const canUpload = images ? options.images : options.documents;
  const limit = images ? options.imageLimit : options.documentLimit;
  const path = "/admin/products/" + product.id + (images ? "/images" : "/documents");

  function choose(list: FileList | File[]) {
    const received = Array.from(list);
    setError("");
    if (received.some(file => !allowed.includes(file.type) || file.size > limit)) {
      setError(`Choose a supported file up to ${(limit / (1024 * 1024)).toFixed(1)} MB.`);
      return;
    }
    if (images && received.length + product.images.length > 10) {
      setError("Each product can have up to ten images.");
      return;
    }
    setFiles(received);
  }
  async function perform(operation: () => Promise<unknown>, success: string) {
    setWorking(true); setError(""); setNotification("");
    try { await operation(); setNotification(success); }
    catch (error) { setError(error instanceof Error ? error.message : "The file could not be saved"); }
    finally { setProgress(undefined); setWorking(false); refresh(); }
  }
  async function uploadAll() {
    let sent = 0;
    try {
      for (const [index, file] of files.entries()) {
        await withAccess(() => upload(path, "POST", file, value => setProgress(Math.round((index * 100 + value) / files.length))));
        sent++;
      }
    } finally {
      setFiles(files.slice(sent));
    }
  }
  function replace(id: string, file?: File) {
    if (!file) return;
    if (!allowed.includes(file.type) || file.size > limit) { setError("This replacement file is unsupported or too large."); return; }
    void perform(() => withAccess(() => upload(path + "/" + id, "PATCH", file, setProgress)), "File replaced.");
  }
  function reorder(id: string, offset: number) {
    const ids = [...product.images].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map(item => item.id);
    const from = ids.indexOf(id);
    const to = from + offset;
    if (to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    void perform(() => withAccess(() => mutateApiData(path + "/reorder", "PATCH", { ids }, z.object({ updated: z.literal(true) }))), "Image order saved.");
  }

  return <section className="space-y-4">
    <h2 className="text-xl font-semibold">{images ? "Product images" : "Technical documents"}</h2>
    {!canUpload && <p role="status" className="text-sm text-muted-foreground">Upload unavailable. Configure the product Storage bucket on the server.</p>}
    {canUpload && <div className="space-y-3 rounded-lg border border-dashed border-border p-4"
      onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!working) choose(event.dataTransfer.files); }}>
      <label className="grid gap-2 text-sm font-semibold">
        <span className="flex items-center gap-2"><Upload size={16} aria-hidden="true" />Drop {images ? "images" : "PDFs"} here or choose files</span>
        <input className={inputStyle} type="file" accept={allowed.join(",")} multiple disabled={working} onChange={event => { if (event.target.files) choose(event.target.files); event.target.value = ""; }} />
      </label>
      {files.length > 0 && <ul className="flex flex-wrap gap-3 text-sm">{files.map((file, index) => <li className="max-w-40 break-all" key={index}>
        {images && <UploadPreview file={file} />}{file.name}
      </li>)}</ul>}
      <Button disabled={!files.length || working} onClick={() => void perform(uploadAll, "Files uploaded.")}>Upload selected files</Button>
      {progress !== undefined && <progress className="w-full" max={100} value={progress} aria-label="Upload progress" />}
    </div>}
    {notification && <p role="status" className="text-sm text-primary">{notification}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {images ? <ul className="grid gap-3 sm:grid-cols-2">{[...product.images].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((image, index) => <li key={image.id} className="space-y-3 rounded-lg border border-border p-3">
      <ProductImage url={image.url} alt={image.alt} className="aspect-[4/3] w-full" />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" aria-label="Move image up" disabled={working || index === 0} onClick={() => reorder(image.id, -1)}><ArrowUp size={16} /></Button>
        <Button variant="secondary" aria-label="Move image down" disabled={working || index === product.images.length - 1} onClick={() => reorder(image.id, 1)}><ArrowDown size={16} /></Button>
        <Button variant="secondary" disabled={working || image.primary} onClick={() => void perform(() => withAccess(() =>
          mutateApiData(path + "/" + image.id, "PATCH", { primary: true }, updated)), "Primary image saved.")}><Star size={16} />{image.primary ? "Primary" : "Make primary"}</Button>
      </div>
      <form key={image.alt} className="space-y-2" onSubmit={event => {
        event.preventDefault(); const alt = new FormData(event.currentTarget).get("alt");
        void perform(() => withAccess(() => mutateApiData(path + "/" + image.id, "PATCH", { alt }, updated)), "Alt text saved.");
      }}><label className="grid gap-1 text-sm">Alt text<input name="alt" defaultValue={image.alt} maxLength={200} className={inputStyle} /></label>
        <Button type="submit" variant="secondary" disabled={working}>Save alt text</Button>
      </form>
      <label className="grid gap-1 text-sm">Replace image<input type="file" accept={allowed.join(",")} className={inputStyle}
        disabled={working || !canUpload} onChange={event => { replace(image.id, event.target.files?.[0]); event.target.value = ""; }} /></label>
      <Button variant="secondary" disabled={working} onClick={() => { if (window.confirm("Remove this image?")) void perform(() => withAccess(() =>
        mutateApiData(path + "/" + image.id, "DELETE", undefined, removed)), "Image removed."); }}>Remove image</Button>
    </li>)}</ul> : <div className="space-y-3">{product.documents?.map(document => {
      function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        void perform(() => withAccess(() => mutateApiData(path + "/" + document.id, "PATCH",
          { title: values.get("title"), type: values.get("type"), position: Number(values.get("position")) }, updated)), "Document details saved.");
      }
      return <div key={document.id} className="space-y-3 rounded-lg border border-border p-3">
        <a href={assetUrl(document.url)} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary underline">View {document.title}</a>
        <form className="grid gap-2 sm:grid-cols-[1fr_1fr_6rem_auto]" onSubmit={save}>
          <label className="grid gap-1 text-sm">Document title<input name="title" defaultValue={document.title} required maxLength={160} className={inputStyle} /></label>
          <label className="grid gap-1 text-sm">Document type<select name="type" defaultValue={document.type} className={inputStyle}>{documentTypes.map(type => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></label>
          <label className="grid gap-1 text-sm">Order<input name="position" type="number" min={0} defaultValue={document.position ?? 0} className={inputStyle} /></label>
          <Button type="submit" variant="secondary" className="self-end" disabled={working}>Save details</Button>
        </form>
        <label className="grid gap-1 text-sm">Replace PDF<input type="file" accept="application/pdf" className={inputStyle}
          disabled={working || !canUpload} onChange={event => { replace(document.id, event.target.files?.[0]); event.target.value = ""; }} /></label>
        <Button variant="secondary" disabled={working} onClick={() => { if (window.confirm("Remove this PDF?")) void perform(() => withAccess(() =>
          mutateApiData(path + "/" + document.id, "DELETE", undefined, removed)), "Document removed."); }}>Remove document</Button>
      </div>;
    })}</div>}
  </section>;
}
