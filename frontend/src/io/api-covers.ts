import { request, type Media } from './api';

export const putCoverImage = (id: string, image: Blob, name: string, signal?: AbortSignal): Promise<Media> => {
  const form = new FormData();
  form.append('file', image, name);
  return request('PUT', `/media/${encodeURIComponent(id)}/cover`, form, { signal });
};

export const putCoverFrom = (id: string, sourceId: string, signal?: AbortSignal): Promise<Media> =>
  request('PUT', `/media/${encodeURIComponent(id)}/cover`, { mediaId: sourceId }, { signal });
