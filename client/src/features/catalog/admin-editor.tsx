"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { getApiData } from "@/services/api";
import { cn } from "@/lib/utils";
import { mutateApiData, withAccess } from "./catalog-client";
import { adminCatalogKey, adminItemSchema, inputStyle, type Kind, type TaxonomyItem } from "./taxonomy";

export const parentSchema = z.object({ id: z.uuid(), name: z.string() });
export function useParents(enabled: boolean) {
  return useQuery({
    queryKey: [...adminCatalogKey, "parents"],
    enabled,
    queryFn: async () => (await withAccess(() => getApiData("/admin/catalog/parents", z.array(parentSchema)))).data,
    retry: false,
  });
}

export function Modal({ title, children, close, className }: { title: string; children: ReactNode; close: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}
      className={cn("m-auto max-h-[90dvh] w-[min(94vw,44rem)] overflow-auto rounded-xl border border-border bg-background p-5 text-foreground shadow-xl backdrop:bg-navy/65 sm:p-7", className)}>
      <h2 className="mb-5 text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

type FormFields = {
  name: string; slug: string; shortDescription: string; description: string; displayOrder: number; active: boolean;
  featured: boolean; metaTitle: string; metaDescription: string; categoryId: string; image: FileList; removeImage: boolean;
};

export function AdminEditor({ kind, item, parentId, close, done }: {
  kind: Kind; item?: TaxonomyItem; parentId?: string; close: () => void; done: (message: string) => void;
}) {
  const main = kind === "categories";
  const parents = useParents(!main);
  const options = useQuery({
    queryKey: [...adminCatalogKey, "options"],
    queryFn: async () => (await withAccess(() => getApiData("/admin/catalog/options", z.object({ images: z.boolean() })))).data,
    retry: false,
  });
  const [manualSlug, setManualSlug] = useState(Boolean(item));
  const [upload, setUpload] = useState<{ file: File; imagePath: string } | null>(null);
  const { register, setValue, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<FormFields>({
    defaultValues: {
      name: item?.name ?? "", slug: item?.slug ?? "", shortDescription: item?.shortDescription ?? "",
      description: item?.description ?? "", displayOrder: item?.displayOrder ?? 0, active: item?.active ?? true,
      featured: item?.featured ?? false, metaTitle: item?.metaTitle ?? "", metaDescription: item?.metaDescription ?? "",
      categoryId: item?.categoryId ?? parentId ?? "", removeImage: false,
    },
  });

  async function submit(data: FormFields) {
    let imagePath = data.removeImage ? null : item?.imagePath ?? null;
    const file = data.image?.[0];
    try {
      if (file) {
        if (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
          setError("image", { message: "Choose a PNG, JPEG, or WebP image under 2 MB." });
          return;
        }
        if (upload?.file !== file) {
          const { data: stored } = await withAccess(() => mutateApiData("/admin/catalog/images", "POST", file,
            z.object({ imagePath: z.string() })));
          setUpload({ file, imagePath: stored.imagePath });
          imagePath = stored.imagePath;
        } else imagePath = upload.imagePath;
      }
      const body = {
        name: data.name, slug: data.slug, shortDescription: data.shortDescription, description: data.description,
        imagePath, displayOrder: data.displayOrder, active: data.active, metaTitle: data.metaTitle,
        metaDescription: data.metaDescription, ...(main ? { featured: data.featured } : { categoryId: data.categoryId }),
      };
      await withAccess(() => mutateApiData("/admin/" + kind + (item ? "/" + item.id : ""), item ? "PATCH" : "POST", body, adminItemSchema));
      done(item ? "Changes saved." : main ? "Category created." : "Subcategory created.");
    } catch (error) {
      setError("root", { message: error instanceof Error ? error.message : "The changes could not be saved." });
    }
  }

  const field = (name: "name" | "slug" | "shortDescription" | "metaTitle" | "metaDescription", label: string, maxLength: number) => (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      <input className={inputStyle} {...register(name, {
        required: name === "name" || name === "slug" ? "This field is required." : false,
        maxLength: { value: maxLength, message: `Use up to ${maxLength} characters.` },
        pattern: name === "slug" ? { value: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, message: "Use lowercase letters, numbers, and hyphens." } : undefined,
        onChange: event => {
          if (name === "slug") setManualSlug(true);
          if (name === "name" && !manualSlug) {
            setValue("slug", String(event.target.value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
              .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
          }
        },
      })} aria-invalid={Boolean(errors[name])} />
      {errors[name] && <span role="alert" className="text-destructive">{errors[name]?.message}</span>}
    </label>
  );

  return (
    <Modal title={(item ? "Edit " : "Create ") + (main ? "category" : "subcategory")} close={() => { if (!isSubmitting) close(); }}>
      <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
        {!main && <label className="grid gap-1 text-sm font-medium">Parent category
          {parents.data ? <select className={inputStyle} {...register("categoryId", { required: "Choose a parent category." })}>
            <option value="">Select a category</option>
            {parents.data?.map(parent => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
          </select> : <span className="text-muted-foreground">{parents.isPending ? "Loading parent categories…" : "Parent choices unavailable"}</span>}
          {parents.isError && <span role="alert" className="text-destructive">Parent categories could not be loaded.</span>}
          {errors.categoryId && <span role="alert" className="text-destructive">{errors.categoryId.message}</span>}
        </label>}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("name", main ? "Category name" : "Subcategory name", 120)}
          {field("slug", "Slug", 120)}
        </div>
        {field("shortDescription", "Short description", 400)}
        <label className="grid gap-1 text-sm font-medium">Detailed description
          <textarea rows={4} maxLength={12000} className={inputStyle} {...register("description")} />
        </label>
        <label className="grid gap-1 text-sm font-medium">Display order
          <input type="number" min={0} max={100000} className={inputStyle} {...register("displayOrder", {
            valueAsNumber: true, validate: value => Number.isInteger(value) && value >= 0 && value <= 100000 || "Enter a whole number between 0 and 100000.",
          })} />
          {errors.displayOrder && <span role="alert" className="text-destructive">{errors.displayOrder.message}</span>}
        </label>
        <div className="flex flex-wrap gap-5 text-sm">
          <label><input type="checkbox" {...register("active")} /> Active</label>
          {main && <label><input type="checkbox" {...register("featured")} /> Featured category</label>}
        </div>
        {options.data?.images
          ? <label className="grid gap-1 text-sm font-medium">Image (optional)
            <input className={inputStyle} type="file" accept="image/png,image/jpeg,image/webp" {...register("image")} />
            {errors.image && <span role="alert" className="text-destructive">{errors.image.message}</span>}
          </label> : <p className="text-sm text-muted-foreground">Optional image upload is unavailable.</p>}
        {item?.imagePath && <label className="block text-sm"><input type="checkbox" {...register("removeImage")} /> Remove current image</label>}
        {field("metaTitle", "SEO meta title", 70)}
        {field("metaDescription", "SEO meta description", 160)}
        {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" disabled={isSubmitting} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={isSubmitting || (!main && !parents.data)}>{isSubmitting ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>
  );
}
