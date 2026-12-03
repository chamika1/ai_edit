import { getJob } from '@/lib/jobs.server';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const job = getJob(id);
  if (!job) return Response.json({ error: 'The job was not found or expired.' }, { status: 404 });
  if (job.status === 'complete' && job.file) {
    return Response.json({ status: job.status, label: job.label, download: `/api/jobs/${id}/download` });
  }
  return Response.json(job);
}
