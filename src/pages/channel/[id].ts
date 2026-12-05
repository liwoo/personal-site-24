import type { APIRoute } from 'astro';

export const prerender = false;

// Stray YouTube paths such as /channel/UC... 301 to that channel.
// astro.config redirects do not substitute a dynamic segment into an external
// URL in the server runtime, so this route builds the Location itself.

// One path segment, the characters YouTube allows in a channel id or handle.
// The host is fixed, so the segment cannot choose a different destination.
const SEGMENT = /^[A-Za-z0-9_-]{1,80}$/;

function redirect(id: string | undefined): Response {
  if (!id || !SEGMENT.test(id)) {
    return new Response(null, { status: 404, statusText: 'Not found' });
  }
  return new Response(null, {
    status: 301,
    headers: { Location: `https://www.youtube.com/channel/${id}` },
  });
}

export const GET: APIRoute = ({ params }) => redirect(params.id);
export const HEAD: APIRoute = ({ params }) => redirect(params.id);
