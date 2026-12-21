import { StatusBadge } from '@/components/status-badge';
import type { JobStatus } from '@/schemas/gateway.schema';

/**
 * Made-up jobs, to show a new visitor what their list will look like. Never real data. The roles are ones in high
 * demand in the US and Canada (BLS 2024-34 projections, Randstad Canada and Indeed 2026, LinkedIn Jobs on the Rise
 * 2026), across health care, sales, office, accounting, transport and software, so job seekers in any field see themselves.
 */
const SAMPLE: { title: string; where: string; from: string; when: string; status: JobStatus; why: string }[] = [
  { title: 'Full-Stack Developer (React, Node.js)', where: 'Remote, US', from: 'Job website', when: '09:51', status: 'shortlisted', why: 'Matches your skills' },
  { title: 'Registered Nurse (RN), night shifts', where: 'Chicago, IL', from: 'WhatsApp group', when: '09:42', status: 'new', why: 'Message drafted, waiting for your approval' },
  { title: 'Sales Representative', where: 'Vancouver, BC', from: 'Job alert email', when: '08:15', status: 'shortlisted', why: 'Fits your experience' },
  { title: 'Administrative Assistant', where: 'Toronto, ON', from: 'Telegram channel', when: '07:58', status: 'skipped', why: 'Asks for 5 years of experience' },
  { title: 'Bookkeeper', where: 'Calgary, AB', from: 'WhatsApp group', when: 'Yesterday', status: 'skipped', why: 'Outside the area you set' },
  { title: 'AI Engineer', where: 'Hybrid, Seattle, WA', from: 'Job alert email', when: 'Yesterday', status: 'applied', why: 'Applied after you approved' },
  { title: 'Truck Driver (CDL Class A)', where: 'Dallas, TX', from: 'Job website', when: 'Yesterday', status: 'duplicate', why: 'Seen in another post' },
];

/** The sample list beside the sign-up steps: rows like the Jobs page's, with nothing to click. */
export function SampleJobs() {
  return (
    <section className="module self-start" aria-labelledby="sample-jobs">
      <h2 id="sample-jobs" className="module-head">
        What you will see
        <span className="border border-line px-1.5 text-[0.6875rem] font-bold text-muted">Sample</span>
      </h2>
      <ul>
        {SAMPLE.map((job) => (
          <li key={job.title} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-b border-line-soft px-4 py-3 last:border-b-0 sm:px-5">
            <div className="min-w-0">
              <p className="text-[0.875rem] font-bold">{job.title}</p>
              <p className="text-xs text-muted">
                {job.where} · {job.from} · <span className="num">{job.when}</span>
              </p>
            </div>
            <StatusBadge status={job.status} />
            <p className="col-span-2 text-xs">{job.why}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
