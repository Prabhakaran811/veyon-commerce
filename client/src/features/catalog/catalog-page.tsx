import { EmptyState } from "@/components/page-state";
import { PageContainer } from "@/components/store-shell";

export function CatalogPage({ title, subject }: { title: string; subject: string }) {
  return (
    <PageContainer className="space-y-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <EmptyState title={`No ${subject} to display`} description="This catalogue section will be available when catalogue data is published." />
    </PageContainer>
  );
}
