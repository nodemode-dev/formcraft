import asyncio
import json
import threading

import pytest

from app.core import config
from app.services import events


def _parse(text):
    lines = text.split("\n")
    assert lines[0].startswith("event: ")
    assert lines[1].startswith("data: ")
    return lines[0][7:], json.loads(lines[1][6:])


def _drain(sub):
    out = []
    while not sub.queue.empty():
        out.append(sub.queue.get_nowait())
    return out


def test_frame_is_a_compact_server_sent_event():
    text = events.frame("job", {"id": "a", "n": [1, 2]})
    assert text == 'event: job\ndata: {"id":"a","n":[1,2]}\n\n'
    assert _parse(text) == ("job", {"id": "a", "n": [1, 2]})


def test_frame_keeps_newlines_inside_the_single_data_line():
    text = events.frame("warning", {"message": "a\nb"})
    assert text.count("\n") == 3
    assert _parse(text)[1]["message"] == "a\nb"


def test_publish_without_a_bound_loop_is_ignored():
    bus = events.EventBus()
    sub = bus.subscribe()
    bus.publish("x", {})
    assert sub.queue.empty()


def test_publish_on_the_loop_reaches_every_subscriber_in_order():
    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        a, b = bus.subscribe(), bus.subscribe()
        bus.publish("one", {"n": 1})
        bus.publish("two", {"n": 2})
        return [_parse(t)[0] for t in _drain(a)], [_parse(t)[0] for t in _drain(b)], bus.count()

    assert asyncio.run(main()) == (["one", "two"], ["one", "two"], 2)


def test_publish_from_another_thread_is_handed_to_the_loop():
    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        sub = bus.subscribe()
        worker = threading.Thread(target=bus.publish, args=("job", {"id": "j"}))
        worker.start()
        worker.join()
        item = await asyncio.wait_for(sub.queue.get(), timeout=5)
        return _parse(item)

    assert asyncio.run(main()) == ("job", {"id": "j"})


def test_unsubscribed_clients_receive_nothing_more():
    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        sub = bus.subscribe()
        bus.unsubscribe(sub)
        bus.publish("x", {})
        return sub.queue.empty(), bus.count()

    assert asyncio.run(main()) == (True, 0)


def test_a_subscriber_that_falls_behind_is_dropped_and_ended(monkeypatch):
    monkeypatch.setattr(events, "QUEUE_SIZE", 3)

    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        slow, fast = bus.subscribe(), bus.subscribe()
        for n in range(3):
            bus.publish("e", {"n": n})
        _drain(fast)
        bus.publish("e", {"n": 3})
        return slow.dropped, _drain(slow), fast.dropped, len(_drain(fast)), bus.count()

    dropped, slow_items, fast_dropped, fast_count, count = asyncio.run(main())
    assert dropped is True
    assert slow_items == [None]
    assert fast_dropped is False
    assert fast_count == 1
    assert count == 1


def test_close_ends_every_stream_and_later_subscribers_end_at_once():
    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        sub = bus.subscribe()
        bus.publish("pending", {})
        bus.close()
        late = bus.subscribe()
        return _drain(sub), _drain(late), bus.count()

    assert asyncio.run(main()) == ([None], [None], 0)


def test_close_without_a_loop_marks_the_bus_closed_until_bound_again():
    bus = events.EventBus()
    bus.close()
    assert _drain(bus.subscribe()) == [None]

    async def main():
        bus.bind(asyncio.get_running_loop())
        sub = bus.subscribe()
        bus.publish("x", {})
        return [_parse(t)[0] for t in _drain(sub)]

    assert asyncio.run(main()) == ["x"]


def test_stream_greets_with_the_version_then_relays_and_stops_on_close():
    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        stream = bus.stream()
        hello = await stream.__anext__()
        assert bus.count() == 1
        bus.publish("job", {"id": "1"})
        relayed = await stream.__anext__()
        bus.close()
        with pytest.raises(StopAsyncIteration):
            await stream.__anext__()
        return _parse(hello), _parse(relayed), bus.count()

    hello, relayed, count = asyncio.run(main())
    assert hello == ("hello", {"version": config.VERSION})
    assert relayed == ("job", {"id": "1"})
    assert count == 0


def test_stream_sends_a_heartbeat_when_idle(monkeypatch):
    monkeypatch.setattr(events, "HEARTBEAT_SEC", 0)

    async def main():
        bus = events.EventBus()
        bus.bind(asyncio.get_running_loop())
        stream = bus.stream()
        await stream.__anext__()
        beat = await stream.__anext__()
        await stream.aclose()
        return beat, bus.count()

    assert asyncio.run(main()) == (events.HEARTBEAT_FRAME, 0)


def test_module_helpers_publish_warning_and_collection_shapes(monkeypatch):
    async def main():
        bus = events.EventBus()
        monkeypatch.setattr(events, "bus", bus)
        bus.bind(asyncio.get_running_loop())
        sub = bus.subscribe()
        events.warn("disk low")
        events.collection("project", "delete", "p1")
        events.publish("custom", {"a": 1})
        return [_parse(t) for t in _drain(sub)]

    assert asyncio.run(main()) == [
        ("warning", {"message": "disk low"}),
        ("collection", {"kind": "project", "op": "delete", "id": "p1"}),
        ("custom", {"a": 1}),
    ]
