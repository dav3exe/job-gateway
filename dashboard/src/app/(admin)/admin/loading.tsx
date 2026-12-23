import { Skel, SkelHeader, SkelPage, SkelRows, SkelTabs } from '@/components/skeleton';

/** The Admin page while its tab is read: the title, the tab row, and a table of rows. */
export default function Loading() {
  return (
    <SkelPage label="the admin page" className="is-narrow flex flex-col">
      <SkelHeader title="Admin" intro={0} />
      <SkelTabs widths={['w-20', 'w-28', 'w-24', 'w-24']} />
      <div aria-hidden="true" className="module">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <Skel className="h-3.5 w-20" />
          <Skel className="h-3.5 w-28" />
        </div>
        <SkelRows count={4} />
      </div>
    </SkelPage>
  );
}
