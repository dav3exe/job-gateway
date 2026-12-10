import { PageHeader } from '@/components/page-header';

/** Skeleton in the shape of the Jobs page (header, filters, list beside the selected job), so nothing jumps when data lands. */
export default function Loading() {
  return (
    <div className="page-shell is-wide flex flex-col" aria-busy="true" aria-label="Loading">
      <PageHeader title="Jobs">
        <p className="h-10" />
      </PageHeader>
      <div className="h-7" />
      <div className="h-7" />
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <div className="module h-[28rem] lg:col-span-5" />
        <div className="module h-[28rem] lg:col-span-7" />
      </div>
    </div>
  );
}
