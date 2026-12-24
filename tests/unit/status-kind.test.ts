import { describe, expect, it } from 'vitest';
import { jobStatusSchema, statusKindProblem } from '../../src/schemas/website.schema.js';

/** The rule the gateway and the hosted site both use (the hosted site's copy is checked by its shared-rules test). */
describe('which statuses fit a job or an opportunity', () => {
  it('keeps contacted and replied for opportunities, and lets every other status fit both', () => {
    for (const status of jobStatusSchema.options) {
      expect(statusKindProblem(status, 'opportunity'), status).toBeNull();
      if (status !== 'contacted' && status !== 'replied') expect(statusKindProblem(status, 'job'), status).toBeNull();
    }
    expect(statusKindProblem('contacted', 'job')).toBe('Status "contacted" is for opportunities. Set kind to "opportunity" first, or use applied for a job.');
    expect(statusKindProblem('replied', 'job')).toBe('Status "replied" is for opportunities. Set kind to "opportunity" first, or use applied for a job.');
  });
});
