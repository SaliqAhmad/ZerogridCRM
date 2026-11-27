import config from '@payload-config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getPayload } from 'payload';
import { defaultResources, isResourceUrl } from '../../../data/default-resources.mjs';

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function authorized(request) {
  const token = process.env.CRM_RESOURCES_TOKEN;
  if (!token || token.length < 32) return false;
  const provided = request.headers.get('authorization') || '';
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(provided), digest(`Bearer ${token}`));
}

const validText = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

function resourceFields(value) {
  if (
    !value ||
    !validText(value.title, 90) ||
    !validText(value.introduction, 400) ||
    !Array.isArray(value.links) ||
    !value.links.length ||
    !value.links.every(link =>
      link &&
      validText(link.title, 90) &&
      validText(link.description, 240) &&
      (link.category == null || (typeof link.category === 'string' && link.category.length <= 36)) &&
      isResourceUrl(link.url) &&
      (link.id == null || typeof link.id === 'string')
    )
  ) return null;

  return {
    title: value.title.trim(),
    introduction: value.introduction.trim(),
    links: value.links.map(({ id, title, description, category, url }) => ({
      ...(id ? { id } : {}),
      title: title.trim(),
      description: description.trim(),
      category: category?.trim() || '',
      url,
    })),
  };
}

function revision(document) {
  return typeof document.updatedAt === 'string' ? document.updatedAt : null;
}

function editorDocument(document) {
  return {
    content: {
      title: document.title ?? defaultResources.title,
      introduction: document.introduction ?? defaultResources.introduction,
      links: document.links ?? defaultResources.links,
    },
    revision: revision(document),
    status: document._status === 'published' ? 'published' : 'draft',
  };
}

export async function GET(request) {
  if (!authorized(request)) return reply({ error: 'Unauthorized' }, 401);
  try {
    const edit = new URL(request.url).searchParams.get('view') === 'editor';
    const payload = await getPayload({ config });
    const document = await payload.findGlobal({
      slug: 'resources',
      depth: 0,
      draft: edit,
      overrideAccess: edit,
    });
    if (edit) return reply(editorDocument(document));
    const links = document.links?.filter(link => isResourceUrl(link.url));
    const published = document._status === 'published' && links?.length
      ? resourceFields({ ...document, links })
      : null;
    return reply({ content: published || defaultResources, revision: null, status: 'published' });
  } catch {
    return reply({ error: 'Could not read website resources.' }, 503);
  }
}

export async function POST(request) {
  if (!authorized(request)) return reply({ error: 'Unauthorized' }, 401);
  const body = await request.json().catch(() => null);
  const content = resourceFields(body?.content);
  if (
    !content ||
    !['draft', 'published'].includes(body?.status) ||
    (body.revision !== null && typeof body.revision !== 'string')
  ) return reply({ error: 'Check the resource fields before saving.' }, 400);

  try {
    const payload = await getPayload({ config });
    const current = await payload.findGlobal({
      slug: 'resources',
      depth: 0,
      draft: true,
      overrideAccess: true,
    });
    if (revision(current) !== body.revision) {
      return reply({ error: 'Website resources changed since you opened them. Reload before saving.' }, 409);
    }
    const saved = await payload.updateGlobal({
      slug: 'resources',
      depth: 0,
      draft: body.status === 'draft',
      overrideAccess: true,
      data: { ...content, _status: body.status },
    });
    return reply(editorDocument(saved));
  } catch {
    return reply({ error: 'Could not save website resources.' }, 503);
  }
}
