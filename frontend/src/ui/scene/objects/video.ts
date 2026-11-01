import * as THREE from 'three';
import type { Builder } from '../contract';
import { LOAD_GUARD_MS } from './palette';
import { checkAbort, MESSAGES } from './common';
import { assemblePlane, mediaId } from './plane';

const FRAME_EPSILON = 0.0005;
const SETTLE_GUARD_MS = 3000;

function open(url: string, signal: AbortSignal): Promise<HTMLVideoElement> {
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.loop = false;
  video.controls = false;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  return new Promise((resolve, reject) => {
    let timer = 0;
    const fail = (err: Error): void => {
      done();
      video.removeAttribute('src');
      video.load();
      reject(err);
    };
    const onLoaded = (): void => {
      if (video.videoWidth < 1 || video.videoHeight < 1) {
        fail(new Error(MESSAGES.video));
        return;
      }
      done();
      resolve(video);
    };
    const onError = (): void => fail(new Error(MESSAGES.video));
    const onAbort = (): void => {
      try {
        checkAbort(signal);
      } catch (err) {
        fail(err as Error);
      }
    };
    const done = (): void => {
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort);
    timer = window.setTimeout(onError, LOAD_GUARD_MS);
    if (signal.aborted) {
      onAbort();
      return;
    }
    video.src = url;
    video.load();
  });
}

export const videoBuilder: Builder = {
  kind: 'video',
  async build(obj, env) {
    const id = mediaId(obj);
    if (!id) throw new Error(MESSAGES.video);
    const video = await open(env.mediaUrl(id), env.signal);
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    const aspect = video.videoWidth / video.videoHeight;
    const parts = assemblePlane(obj, env, texture, aspect);
    const built = parts.built;
    built.root.userData.duration = video.duration;
    let pending: number | null = null;
    let waiters: Array<() => void> = [];
    let dead = false;

    const flush = (): void => {
      const list = waiters;
      waiters = [];
      for (const fn of list) fn();
    };

    const kick = (): void => {
      if (dead || pending === null || video.seeking) return;
      const target = pending;
      pending = null;
      if (Math.abs(video.currentTime - target) < 1e-4) {
        texture.needsUpdate = true;
        env.requestRender();
        flush();
        return;
      }
      video.currentTime = target;
    };

    const onSeeked = (): void => {
      texture.needsUpdate = true;
      env.requestRender();
      if (pending !== null) kick();
      else flush();
      parts.refresh();
    };
    video.addEventListener('seeked', onSeeked);

    built.seek = (time) => {
      const length = video.duration;
      const wrapped = Number.isFinite(length) && length > 0 ? ((time % length) + length) % length : 0;
      pending = Number.isFinite(length) && length > 0 ? Math.min(wrapped + FRAME_EPSILON, Math.max(0, length - 0.001)) : 0;
      kick();
      parts.refresh();
    };

    built.whenSeeked = () => {
      if (dead || (pending === null && !video.seeking)) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const guard = window.setTimeout(resolve, SETTLE_GUARD_MS);
        waiters.push(() => {
          window.clearTimeout(guard);
          resolve();
        });
      });
    };

    parts.hook({
      active: () => pending !== null,
      step: () => kick(),
    });

    parts.release(() => {
      dead = true;
      video.removeEventListener('seeked', onSeeked);
      video.pause();
      video.removeAttribute('src');
      video.load();
      pending = null;
      flush();
    });
    return built;
  },
};
