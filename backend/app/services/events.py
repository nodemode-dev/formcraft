from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
from typing import AsyncIterator

from app.core import config

log = logging.getLogger("formcraft.events")

HEARTBEAT_SEC = 15
QUEUE_SIZE = 256
HEARTBEAT_FRAME = "event: ping\ndata: {}\n\n"


def frame(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


class Subscriber:
    def __init__(self, name: str = "") -> None:
        self.name = name
        self.queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=QUEUE_SIZE)
        self.dropped = False


class EventBus:
    def __init__(self) -> None:
        self._subscribers: set[Subscriber] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._closed = False

    def bind(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._closed = False

    def publish(self, event: str, data: dict) -> None:
        text = frame(event, data)
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            self._deliver(text)
        else:
            loop.call_soon_threadsafe(self._deliver, text)

    def _deliver(self, text: str) -> None:
        for subscriber in list(self._subscribers):
            try:
                subscriber.queue.put_nowait(text)
            except asyncio.QueueFull:
                self._drop(subscriber)

    def _end(self, subscriber: Subscriber) -> None:
        self._subscribers.discard(subscriber)
        while True:
            try:
                subscriber.queue.get_nowait()
            except asyncio.QueueEmpty:
                break
        subscriber.queue.put_nowait(None)

    def _drop(self, subscriber: Subscriber) -> None:
        subscriber.dropped = True
        self._end(subscriber)
        log.warning("an event stream fell %s events behind and was closed; its client reconnects and reloads", QUEUE_SIZE)

    def pong(self, name: str, n: int) -> bool:
        for subscriber in list(self._subscribers):
            if name and subscriber.name == name:
                try:
                    subscriber.queue.put_nowait(frame("pong", {"n": n}))
                except asyncio.QueueFull:
                    self._drop(subscriber)
                    return False
                return True
        return False

    def subscribe(self, name: str = "") -> Subscriber:
        subscriber = Subscriber(name)
        if self._closed:
            subscriber.queue.put_nowait(None)
        else:
            self._subscribers.add(subscriber)
        return subscriber

    def unsubscribe(self, subscriber: Subscriber) -> None:
        self._subscribers.discard(subscriber)

    def count(self) -> int:
        return len(self._subscribers)

    async def stream(self, name: str = "") -> AsyncIterator[str]:
        subscriber = self.subscribe(name)
        loop = asyncio.get_running_loop()
        try:
            yield frame("hello", {"version": config.VERSION})
            due = loop.time() + HEARTBEAT_SEC
            while True:
                remaining = due - loop.time()
                if remaining <= 0:
                    yield HEARTBEAT_FRAME
                    due = loop.time() + HEARTBEAT_SEC
                    continue
                try:
                    item = await asyncio.wait_for(subscriber.queue.get(), timeout=remaining)
                except asyncio.TimeoutError:
                    continue
                if item is None:
                    return
                yield item
        finally:
            self.unsubscribe(subscriber)

    def close(self) -> None:
        loop = self._loop
        if loop is None or loop.is_closed():
            self._closed = True
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            self._finish()
        else:
            loop.call_soon_threadsafe(self._finish)

    def _finish(self) -> None:
        self._closed = True
        for subscriber in list(self._subscribers):
            self._end(subscriber)


bus = EventBus()


def close_on_signals() -> None:
    for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        number = getattr(signal, name, None)
        if number is None:
            continue
        try:
            previous = signal.getsignal(number)

            def handler(received, frame, previous=previous):
                bus.close()
                if callable(previous):
                    previous(received, frame)
                elif previous == signal.SIG_DFL:
                    signal.signal(received, signal.SIG_DFL)
                    os.kill(os.getpid(), received)

            signal.signal(number, handler)
        except (ValueError, OSError):
            return


def publish(event: str, data: dict) -> None:
    bus.publish(event, data)


def warn(message: str) -> None:
    bus.publish("warning", {"message": message})


def collection(kind: str, op: str, item_id: str) -> None:
    bus.publish("collection", {"kind": kind, "op": op, "id": item_id})
