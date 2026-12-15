"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Modal } from "@/features/catalog/admin-editor";
import { withAccess } from "@/features/catalog/catalog-client";
import { inputStyle } from "@/features/catalog/taxonomy";
import { mutateApiData } from "@/services/api";
import { BrandArtwork } from "./artwork";
import { brandNameSlug, brandSchema, type Brand } from "./model";

type Fields = {
  name: string; slug: string; shortDescription: string; description: string; websiteUrl: string; country: string;
  displayOrder: number; featured: boolean; active: boolean; metaTitle: string; metaDescription: string;
};

function ImageControl({ id, kind, url, available, saved }: {
  id: string; kind: "logo" | "banner"; url?: string | null; available: boolean; saved: (brand: Brand) => void;
}) {
  const [selection, setSelection] = useState<{ file: File; preview: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => { if (selection) URL.revokeObjectURL(selection.preview); }, [selection]);
  const name = kind === "logo" ? "Brand logo" : "Brand banner";

  async function update(remove: boolean) {
    if (!remove && !selection) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { data } = await withAccess(() => mutateApiData("/admin/brands/" + id + "/images/" + kind,
        remove ? "DELETE" : "POST", remove ? undefined : selection?.file, brandSchema));
      setSelection(undefined);
      setMessage(remove ? "Image removed." : "Image saved.");
      saved(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Image update failed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-3 rounded-md border border-border p-3">
    <BrandArtwork url={selection?.preview ?? url} banner={kind === "banner"} />
    <label className="grid gap-1 text-sm font-medium">{name}
      <input type="file" className={inputStyle} accept="image/png,image/jpeg,image/webp" disabled={busy || !available}
        key={url ?? kind} onChange={event => {
          const file = event.target.files?.[0];
          setError(""); setMessage("");
          if (file && (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))) {
            setSelection(undefined); setError("Choose a PNG, JPEG or WebP image up to 2 MB."); return;
          }
          setSelection(file ? { file, preview: URL.createObjectURL(file) } : undefined);
        }} />
    </label>
    {!available && <p className="text-sm text-muted-foreground">Image upload is unavailable.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm text-primary">{message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" disabled={busy || !selection || !available} onClick={() => void update(false)}>Save {kind}</Button>
      {url && <Button type="button" variant="secondary" disabled={busy} onClick={() => void update(true)}>Remove {kind}</Button>}
    </div>
  </section>;
}

export function BrandEditor({ item, images, close, done, imageChanged }: {
  item?: Brand; images: boolean; close: () => void; done: (brand: Brand) => void; imageChanged: () => void;
}) {
  const [record, setRecord] = useState(item);
  const [manualSlug, setManualSlug] = useState(Boolean(item));
  const { register, handleSubmit, setValue, setError, formState: { errors, isSubmitting } } = useForm<Fields>({
    defaultValues: {
      name: item?.name ?? "", slug: item?.slug ?? "", shortDescription: item?.shortDescription ?? "",
      description: item?.description ?? "", country: item?.country ?? "", websiteUrl: item?.websiteUrl ?? "",
      displayOrder: item?.displayOrder ?? 0, active: item?.active ?? true, featured: item?.featured ?? false,
      metaTitle: item?.metaTitle ?? "", metaDescription: item?.metaDescription ?? "",
    },
  });

  const field = (key: "name" | "slug" | "shortDescription" | "country" | "websiteUrl" | "metaTitle" | "metaDescription",
    label: string, maxLength: number) => <label className="grid gap-1 text-sm font-medium">
    {label}
    <input className={inputStyle} {...register(key, {
      required: key === "name" ? "Enter a brand name." : false,
      maxLength: { value: maxLength, message: `Use up to ${maxLength} characters.` },
      pattern: key === "slug" ? { value: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, message: "Use lowercase letters, digits and hyphens." } : undefined,
      validate: key === "websiteUrl" ? value => {
        if (!value) return true;
        try { const url = new URL(value); if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return true; } catch {}
        return "Enter a valid HTTP or HTTPS website address.";
      } : undefined,
      onChange: event => {
        if (key === "slug") setManualSlug(true);
        if (key === "name" && !manualSlug) setValue("slug", brandNameSlug(event.target.value));
      },
    })} aria-invalid={Boolean(errors[key])} />
    {errors[key] && <span role="alert" className="text-destructive">{errors[key]?.message}</span>}
  </label>;

  async function submit(values: Fields) {
    try {
      const { data } = await withAccess(() => mutateApiData("/admin/brands" + (item ? "/" + item.id : ""), item ? "PATCH" : "POST",
        { ...values, slug: values.slug || undefined }, brandSchema));
      done(data);
    } catch (error) {
      setError("root", { message: error instanceof Error ? error.message : "Could not save the brand." });
    }
  }

  return <Modal title={item ? "Edit brand" : "Create brand"} close={() => { if (!isSubmitting) close(); }}>
    <form className="space-y-4" onSubmit={handleSubmit(submit)} noValidate>
      <div className="grid gap-3 sm:grid-cols-2">{field("name", "Brand name", 120)}{field("slug", "Slug", 120)}</div>
      {field("shortDescription", "Short description", 400)}
      <label className="grid gap-1 text-sm font-medium">Detailed description
        <textarea rows={4} maxLength={12000} className={inputStyle} {...register("description")} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">{field("websiteUrl", "Official website URL", 2048)}{field("country", "Country of origin", 100)}</div>
      <label className="grid gap-1 text-sm font-medium">Display order
        <input type="number" min={0} max={100000} className={inputStyle} {...register("displayOrder", {
          valueAsNumber: true, validate: value => Number.isInteger(value) && value >= 0 && value <= 100000 || "Enter a whole number between 0 and 100000.",
        })} />
        {errors.displayOrder && <span role="alert" className="text-destructive">{errors.displayOrder.message}</span>}
      </label>
      <div className="flex flex-wrap gap-5 text-sm">
        <label><input type="checkbox" {...register("featured")} /> Featured brand</label>
        <label><input type="checkbox" {...register("active")} /> Active</label>
      </div>
      {field("metaTitle", "SEO meta title", 70)}
      {field("metaDescription", "SEO meta description", 160)}
      {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={isSubmitting} onClick={close}>Close</Button>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Saving…" : "Save brand"}</Button></div>
    </form>
    {record && <div className="mt-5 grid gap-3 border-t border-border pt-5 sm:grid-cols-2">
      {(["logo", "banner"] as const).map(kind => <ImageControl key={kind} id={record.id} kind={kind} available={images}
        url={kind === "logo" ? record.logoUrl : record.bannerUrl} saved={brand => { setRecord(brand); imageChanged(); }} />)}
    </div>}
  </Modal>;
}
