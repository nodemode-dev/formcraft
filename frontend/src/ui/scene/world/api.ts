import { request, type Media } from '../../../io/api';

export function completeWorld(mediaId: string, signal?: AbortSignal): Promise<Media> {
  return request<Media>('POST', `/media/${encodeURIComponent(mediaId)}/world/complete`, undefined, { signal });
}
