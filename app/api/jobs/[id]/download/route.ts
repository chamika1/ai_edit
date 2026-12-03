import { getJob } from '@/lib/jobs.server';
import { serveFile } from '@/lib/media.server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const job = getJob(id);
  if (job?.status !== 'complete' || !job.file) return new Response(null, { status: 404 });
  return serveFile(job.file.path, job.file.mime, request.headers.get('range'), new URL(request.url).searchParams.has('preview') ? undefined : job.file.name);
}
