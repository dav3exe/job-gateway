/**
 * Skeleton in the page shell's shape (title, a full-width module, then a wide and a narrow column), so
 * the layout does not jump when data lands. Pages without their own loading file share it.
 */
export default function Loading() {
  return (
    <div className="page-shell grid grid-cols-1 gap-2 lg:grid-cols-12" aria-busy="true" aria-label="Loading">
      <div className="h-[4.5rem] lg:col-span-12" />
      <div className="module h-[5rem] lg:col-span-12" />
      <div className="module h-[24rem] lg:col-span-8" />
      <div className="module h-[24rem] lg:col-span-4" />
    </div>
  );
}
