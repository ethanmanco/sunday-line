import urllib.error

import pytest

from pipeline import net
from pipeline import score_line as sl


class _Resp:
    def __init__(self, body):
        self.body = body

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _fake(monkeypatch, outcomes):
    """urlopen answers from `outcomes` (an exception to raise or bytes to return); sleeps are recorded."""
    calls, sleeps = [], []

    def urlopen(req, timeout):
        calls.append((req.full_url, req.get_header("User-agent"), req.data, timeout))
        o = outcomes.pop(0)
        if isinstance(o, BaseException):
            raise o
        return _Resp(o)

    monkeypatch.setattr(net.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(net.time, "sleep", sleeps.append)
    return calls, sleeps


def _http(code):
    return urllib.error.HTTPError("http://x", code, "err", {}, None)


def test_retries_then_returns(monkeypatch):
    calls, sleeps = _fake(monkeypatch, [OSError("a"), OSError("b"), b"ok"])
    got = net.get_with_retry("http://x", tries=4, wait=lambda a: 5 * (a + 1), timeout=30)
    assert got == b"ok"
    assert sleeps == [5, 10]
    assert [c[1] for c in calls] == [net.USER_AGENT] * 3 and calls[0][3] == 30


def test_last_failure_raises_without_sleep(monkeypatch):
    _, sleeps = _fake(monkeypatch, [OSError("a"), OSError("b"), OSError("c")])
    with pytest.raises(OSError, match="c"):
        net.get_with_retry("http://x", tries=3, wait=lambda a: 1, timeout=5)
    assert sleeps == [1, 1]


def test_retry_if_and_retry_on(monkeypatch):
    # reference.overpass: busy codes are retried, others raised at once.
    _, sleeps = _fake(monkeypatch, [_http(503), _http(400)])
    with pytest.raises(urllib.error.HTTPError) as e:
        net.get_with_retry("http://x", tries=6, wait=lambda a: 10 * (a + 1), timeout=5,
                           retry_on=(urllib.error.HTTPError,), retry_if=lambda e: e.code in (429, 502, 503, 504))
    assert e.value.code == 400 and sleeps == [10]
    _, sleeps = _fake(monkeypatch, [OSError("down")])
    with pytest.raises(OSError):
        net.get_with_retry("http://x", tries=6, wait=lambda a: 1, timeout=5, retry_on=(urllib.error.HTTPError,))
    assert sleeps == []


def test_read_runs_inside_the_retry(monkeypatch):
    _, sleeps = _fake(monkeypatch, [b"\xff", b"fine"])
    got = net.get_with_retry("http://x", tries=2, wait=lambda a: 3, timeout=5, read=lambda r: r.read().decode("utf-8"),
                             retry_on=(UnicodeDecodeError,))
    assert got == "fine" and sleeps == [3]


def test_score_line_get_keeps_its_policy(monkeypatch):
    calls, sleeps = _fake(monkeypatch, [OSError("1"), OSError("2"), OSError("3"), OSError("4")])
    with pytest.raises(RuntimeError, match=r"fetch failed: http://x \(4\)"):
        sl._get("http://x", data=b"q", timeout=90)
    assert sleeps == [5, 10, 15]
    assert len(calls) == 4 and all(c[1:] == (sl.USER_AGENT, b"q", 90) for c in calls)
    assert sl.USER_AGENT == "SundayLine-road-scorer/1.0 (+https://sundayline.app)"
