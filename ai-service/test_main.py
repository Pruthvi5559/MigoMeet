from types import SimpleNamespace

import anthropic
import pytest
from fastapi.testclient import TestClient

import main

BODY = {
    "people": [{"id": "p1", "name": "Asha", "host": True}, {"id": "p2", "name": "Rahul"}],
    "segments": [{"id": "seg_1", "speaker": "p1", "text": "Rahul, does the migration change your API?"}],
    "decisions": [{"topic": "Database", "choice": "PostgreSQL"}],
}


def event(**changes):
    return main.Event(**{
        "eventType": "direct_question", "sourceSegmentId": "seg_1", "targets": ["p2"], "topic": "Database",
        "question": "Does the migration change your API?", "choice": None, "task": None, "due": None, **changes,
    })


class FakeMessages:
    def __init__(self):
        self.calls, self.reply = [], None

    async def parse(self, **request):
        self.calls.append(request)
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply


@pytest.fixture
def service(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "fixture-token")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "fixture-key")
    with TestClient(main.app) as client:
        messages = FakeMessages()
        main.app.state.client = SimpleNamespace(beta=SimpleNamespace(messages=messages))
        client.headers["Authorization"] = "Bearer fixture-token"
        yield client, messages


def answer(parsed, stop="end_turn"):
    return SimpleNamespace(stop_reason=stop, parsed_output=parsed)


def test_only_the_meeting_server_gets_in(service):
    client, messages = service
    for value in ("", "Bearer wrong", "Basic fixture-token"):
        assert client.post("/extract", json=BODY, headers={"Authorization": value}).status_code == 401
    assert messages.calls == []
    assert client.get("/health").json() == {"ok": True}


def test_events_must_name_real_people_and_words(service):
    client, messages = service
    messages.reply = answer(main.Events(events=[event(), event(targets=["p9"]), event(sourceSegmentId="seg_9")]))
    reply = client.post("/extract", json=BODY)
    assert [e["targets"] for e in reply.json()["events"]] == [["p2"]]
    request = messages.calls[0]
    assert request["model"] == "claude-opus-5-6"
    assert request["output_format"] is main.Events
    assert "Rahul" in request["messages"][0]["content"] and "Rahul" not in request["system"]


def test_bad_input_never_reaches_the_model(service):
    client, messages = service
    for change in ({"segments": []}, {"people": [{"id": "user_123", "name": "Asha"}]}, {"segments": [{"id": "a", "text": "x" * 1001}]}):
        assert client.post("/extract", json={**BODY, **change}).status_code == 422
    assert messages.calls == []


@pytest.mark.parametrize("stop", ["refusal", "max_tokens", "schema_enforcement_failed"])
def test_an_unfinished_answer_is_no_answer(service, stop):
    client, messages = service
    messages.reply = answer(main.Events(events=[event()]), stop)
    assert client.post("/extract", json=BODY).status_code == 502


def test_a_slow_model_is_reported_as_slow(service):
    client, messages = service
    messages.reply = anthropic.APITimeoutError(request=None)
    assert client.post("/extract", json=BODY).status_code == 504


def test_summary(service):
    client, messages = service
    messages.reply = answer(main.Summary(text="The database is PostgreSQL."))
    assert client.post("/summary", json={"notes": "Database: PostgreSQL."}).json() == {"text": "The database is PostgreSQL."}
