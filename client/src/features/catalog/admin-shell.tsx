import Link from "next/link";
import { LayoutDashboard, Layers3, Settings } from "lucide-react";
import type { ReactNode } from "react";

export function AdminShell({ children, catalogue }: { children: ReactNode; catalogue: boolean }) {
  return (
    <div className="mx-auto grid w-full max-w-[96rem] gap-5 p-4 sm:p-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="rounded-xl bg-navy p-4 text-white lg:min-h-[75vh]">
        <nav aria-label="Administration" className="space-y-4 text-sm">
          <Link href="/admin/dashboard" className="flex items-center gap-2 rounded-md px-3 py-2 hover:bg-white/15"><LayoutDashboard size={18} aria-hidden="true" />Dashboard</Link>
          {catalogue && <details open className="rounded-md bg-white/10 p-2">
            <summary className="cursor-pointer px-2 py-2 font-medium"><Layers3 size={16} className="mr-2 inline" aria-hidden="true" />Catalog Management</summary>
            <ul className="space-y-1 pl-2">
              <li><Link className="block rounded px-3 py-2 hover:bg-white/15" href="/admin/categories">Categories</Link></li>
              <li><Link className="block rounded px-3 py-2 hover:bg-white/15" href="/admin/subcategories">Subcategories</Link></li>
              <li><Link className="block rounded px-3 py-2 hover:bg-white/15" href="/admin/brands">Brands</Link></li>
              <li><Link className="block rounded px-3 py-2 hover:bg-white/15" href="/admin/products">Products</Link></li>
              <li><Link className="block rounded px-3 py-2 hover:bg-white/15" href="/admin/specification-templates">Specification templates</Link></li>
            </ul>
          </details>}
          {catalogue && <Link href="/admin/commerce-settings" className="flex items-center gap-2 rounded-md px-3 py-2 hover:bg-white/15"><Settings size={18} aria-hidden="true" />Commerce Settings</Link>}
          {catalogue && <div className="grid gap-1">
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/inventory">Inventory Management</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/orders">Orders</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/payments/collections">COD collections</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/shipping">Shipping and tracking</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/invoices">Billing and invoices</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/settings/invoice">Invoice Settings</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/payments/settlements">Settlements</Link>
            <Link className="rounded px-3 py-2 hover:bg-white/15" href="/admin/payments/reconciliation">Payment reconciliation</Link>
          </div>}
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
