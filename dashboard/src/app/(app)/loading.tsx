/** Skeleton in the shape of the mosaic, so the layout does not jump when data lands. */
export default function Loading() {
  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12" aria-busy="true" aria-label="Loading">
      <div className="module h-[4.25rem] lg:col-span-8" />
      <div className="module h-[4.25rem] lg:col-span-4" />
      <div className="module h-[28rem] lg:col-span-5" />
      <div className="module h-[28rem] lg:col-span-4" />
      <div className="module h-[28rem] lg:col-span-3" />
    </div>
  );
}
