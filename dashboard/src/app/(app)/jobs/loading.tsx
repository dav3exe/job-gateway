/** Skeleton in the shape of the Jobs page (header, filters, list beside the selected job), so nothing jumps when data lands. */
export default function Loading() {
  return (
    <div className="page-wide flex flex-col gap-2" aria-busy="true" aria-label="Loading">
      <div className="px-1 pt-2 pb-1">
        <h1 className="text-2xl leading-tight font-bold">Jobs</h1>
        <div className="mt-1 h-10 max-w-prose" />
      </div>
      <div className="h-7" />
      <div className="h-7" />
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <div className="module h-[28rem] lg:col-span-5" />
        <div className="module h-[28rem] lg:col-span-7" />
      </div>
    </div>
  );
}
