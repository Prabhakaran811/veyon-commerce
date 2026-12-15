"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/page-state";
import { AdminBreadcrumb } from "@/features/catalog/admin-taxonomy";
import { Modal } from "@/features/catalog/admin-editor";
import { withAccess } from "@/features/catalog/catalog-client";
import { inputStyle } from "@/features/catalog/taxonomy";
import { getApiData, mutateApiData } from "@/services/api";
import { useProductOptions } from "./admin-editor";
import { productKey, templateSchema, types, type TemplateField } from "./model";

type Template = z.infer<typeof templateSchema>;
function TemplateEditor({ record, subcategories, close, done }: {
  record?: Template; subcategories: { id: string; name: string }[]; close: () => void; done: () => void;
}) {
  const [fields, setFields] = useState(record?.fields ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function edit(index: number, data: Partial<TemplateField>) {
    setFields(items => items.map((item, at) => at === index ? { ...item, ...data } : item));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      await withAccess(() => mutateApiData("/admin/specification-templates" + (record ? "/" + record.id : ""), record ? "PATCH" : "POST",
        { name: data.get("name"), subcategoryId: data.get("subcategoryId"), fields }, templateSchema));
      done();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Template save failed."); }
    finally { setBusy(false); }
  }
  return <Modal title={record ? "Edit specification template" : "Create specification template"} close={() => { if (!busy) close(); }}>
    <form onSubmit={save} className="space-y-4">
      <label className="grid gap-1 text-sm">Template name<input className={inputStyle} name="name" defaultValue={record?.name} required maxLength={120} /></label>
      <label className="grid gap-1 text-sm">Subcategory<select className={inputStyle} name="subcategoryId" defaultValue={record?.subcategoryId ?? ""} required>
        <option value="">Select a subcategory</option>{subcategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {fields.map((field, index) => <fieldset key={index} className="grid gap-2 rounded border border-border p-3 sm:grid-cols-2">
        <legend className="text-sm font-semibold">Specification field</legend>
        {(["group", "name", "unit"] as const).map(key => <label key={key} className="grid gap-1 text-sm capitalize">{key}
          <input required={key !== "unit"} className={inputStyle} value={field[key] ?? ""} onChange={event => edit(index, { [key]: event.target.value })} />
        </label>)}
        <label className="grid gap-1 text-sm">Type<select className={inputStyle} value={field.type} onChange={event => edit(index, { type: event.target.value as TemplateField["type"] })}>
          {types.map(type => <option key={type}>{type}</option>)}</select></label>
        {field.type === "OPTION" && <label className="grid gap-1 text-sm">Options separated by commas<input className={inputStyle} required
          defaultValue={field.options.join(", ")} onChange={event => edit(index, { options: event.target.value.split(",").map(value => value.trim()).filter(Boolean) })} /></label>}
        <label className="grid gap-1 text-sm">Order<input type="number" min={0} className={inputStyle} value={field.position}
          onChange={event => edit(index, { position: Number(event.target.value) })} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={field.filterable} onChange={event => edit(index, { filterable: event.target.checked })} />Filterable</label>
        <Button variant="secondary" onClick={() => setFields(items => items.filter((_, at) => at !== index))}>Remove field</Button>
      </fieldset>)}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setFields(items => [...items, { group: "General", name: "", unit: null, type: "TEXT", position: items.length, filterable: true, options: [] }])}>Add field</Button>
        <Button type="submit" disabled={busy}>Save template</Button>
      </div>
    </form>
  </Modal>;
}

export function SpecificationTemplates() {
  const client = useQueryClient();
  const options = useProductOptions();
  const query = useQuery({
    queryKey: [...productKey, "templates", "all"], retry: false,
    queryFn: async () => (await withAccess(() => getApiData("/admin/specification-templates", z.array(templateSchema)))).data,
  });
  const [current, setCurrent] = useState<Template | "new">();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const subcategories = options.data?.categories.flatMap(category => category.subcategories.map(sub => ({
    id: sub.id, name: category.name + " / " + sub.name,
  }))) ?? [];
  function reload(message: string) {
    setCurrent(undefined);
    setNotice(message);
    void client.invalidateQueries({ queryKey: [...productKey, "templates"] });
  }
  async function remove(template: Template) {
    if (!window.confirm("Delete this specification template? Existing product values are preserved.")) return;
    setError("");
    try {
      await withAccess(() => mutateApiData("/admin/specification-templates/" + template.id, "DELETE", undefined, z.object({ deleted: z.literal(true) })));
      reload("Template deleted.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete template."); }
  }
  return <section className="space-y-4">
    <AdminBreadcrumb current="Specification templates" />
    <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">Specification templates</h1>
      <Button disabled={!options.data} onClick={() => setCurrent("new")}>Create template</Button></div>
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {query.isError && <ErrorState retry={() => void query.refetch()} />}
    {query.isPending && <p role="status">Loading templates…</p>}
    {query.data?.length === 0 && <p className="rounded-lg bg-background p-4 text-sm">No specification templates have been created.</p>}
    <ul className="space-y-2">{query.data?.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-4">
      <div><h2 className="font-semibold">{item.name}</h2><p className="text-sm text-muted-foreground">{subcategories.find(sub => sub.id === item.subcategoryId)?.name} · {item.fields.length} fields</p></div>
      <div className="flex gap-2"><Button variant="secondary" onClick={() => setCurrent(item)}>Edit</Button>
        <Button variant="secondary" onClick={() => void remove(item)}>Delete</Button></div>
    </li>)}</ul>
    {current && <TemplateEditor record={current === "new" ? undefined : current} subcategories={subcategories} close={() => setCurrent(undefined)} done={() => reload("Template saved.")} />}
  </section>;
}
