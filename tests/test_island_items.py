"""ホームの島の飾り（#956）の検証・冪等・3つの上限・内部API。"""

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import database, internal_auth, island_items

ART = [".KK.", "KWWK", ".ss."]


@pytest.fixture(autouse=True)
def mock_file(tmp_path, monkeypatch):
    monkeypatch.setattr(island_items, "FILE_PATH", tmp_path / "island_items.json")


def add(key, **over):
    body = {"idempotency_key": key, "kind": "gym", "name": key, "art": ART, **over}
    return island_items.add_item(body)


def items():
    return island_items.list_items()["items"]


def shown():
    return {item["name"]: item["slot"] for item in items() if item["on_island"]}


def test_only_newest_three_are_on_island_and_others_keep_their_slot():
    for key in "abc":
        add(key)
    before = shown()
    assert sorted(before.values()) == ["0", "1", "2"]
    add("d")
    after = shown()
    assert set(after) == {"b", "c", "d"}
    assert after["b"] == before["b"] and after["c"] == before["c"]
    assert after["d"] == before["a"]
    assert len(items()) == 4


def test_only_one_item_is_on_the_raft_and_it_stays():
    add("fish", afloat=True)
    add("sea", afloat=True)
    slots = shown()
    assert slots["fish"] == "raft"
    assert slots["sea"] in island_items.ISLAND_SLOTS
    assert list(slots.values()).count("raft") == 1


def test_sign_is_not_on_the_sea_until_art_arrives():
    assert add("fish", afloat=True, art=None)["status"] == "created"
    assert shown()["fish"] != "raft"
    assert add("fish", afloat=True)["status"] == "filled"
    assert shown()["fish"] == "raft"
    # 絵がある飾りは書き換えない
    assert add("fish", afloat=True, art=["rr"])["status"] == "duplicate"
    assert items()[0]["art"] == ART


def test_same_key_does_not_add_again_even_after_delete():
    first = add("a")
    assert add("a", name="別の名前") == {"status": "duplicate", "id": first["id"]}
    assert [item["name"] for item in items()] == ["a"]
    island_items.delete_item(first["id"])
    assert add("a") == {"status": "duplicate", "id": None}
    assert items() == []


def test_put_away_and_restore():
    ids = {key: add(key)["id"] for key in "abcd"}
    island_items.set_on_island(ids["d"], False)
    assert set(shown()) == {"b", "c"}  # しまっても古いものは勝手に戻らない
    island_items.set_on_island(ids["a"], True)
    assert set(shown()) == {"a", "b", "c"}
    island_items.set_on_island(ids["d"], True)
    assert set(shown()) == {"a", "c", "d"}  # 出したのが古い b が外れる
    with pytest.raises(island_items.IslandItemNotFound):
        island_items.set_on_island("none", True)


@pytest.mark.parametrize(
    "over",
    [
        {"art": []},
        {"art": ["K"] * 11},
        {"art": ["K" * 15]},
        {"art": ["KzK"]},
        {"art": ["KLK"]},
        {"art": ["..ss"]},
        {"art": "KK"},
        {"art": [1]},
        {"name": " "},
        {"name": "あ" * 21},
        {"kind": "Gym!"},
        {"idempotency_key": ""},
        {"idempotency_key": "x" * 65},
        {"date": "2999-01-01"},
        {"date": "2026/01/01"},
    ],
)
def test_invalid_input_is_not_saved(over):
    with pytest.raises(island_items.IslandItemError):
        island_items.add_item({"idempotency_key": "k", "kind": "gym", "name": "n", "art": ART, **over})
    assert items() == []


def test_full_document_fits_in_text_column():
    big = {"art": ["K" * 14] * 10, "kind": "k" * 20, "name": "𠮷" * 20}
    for i in range(island_items.MAX_ITEMS + island_items.MAX_RETIRED_KEYS + 5):
        add(f"{i:064d}", **big)
    document = island_items._get_document(None)
    assert len(document["items"]) == island_items.MAX_ITEMS
    assert len(document["retired_keys"]) == island_items.MAX_RETIRED_KEYS
    assert len(json.dumps(document, ensure_ascii=False).encode()) < 65535


def test_art_colors_match_frontend_palette():
    source = (Path(__file__).resolve().parents[1] / "frontend/lib/pixel-island.ts").read_text()
    block = source[source.index("export const PALETTE") : source.index("const TIME_INDEX")]
    keys = set(re.findall(r"^  (\w): \[", block, re.MULTILINE))
    assert island_items.ART_COLORS == keys - {"L"}


def test_internal_api_needs_dedicated_token_and_rejects_extra_fields(monkeypatch):
    from backend.main import app

    monkeypatch.setattr(database, "DB_MOCK", True)
    tokens = {}
    monkeypatch.setattr(internal_auth, "get_shared_token", tokens.get)
    client = TestClient(app)
    url = "/api/internal/island-items"
    body = {"idempotency_key": "k1", "kind": "onsen", "name": "温泉", "art": ART}
    headers = {"Authorization": "Bearer secret"}

    assert client.post(url, json=body, headers=headers).status_code == 503
    tokens[internal_auth.ISLAND_WRITE_SHARED_TOKEN_NAME] = "secret"
    assert client.post(url, json=body).status_code == 401
    assert client.post(url, json=body, headers={"Authorization": "Bearer x"}).status_code == 401
    assert client.post(url, json={**body, "talk": "会話"}, headers=headers).status_code == 422
    assert client.post(url, json={**body, "art": ["Z"]}, headers=headers).status_code == 422
    assert client.post(url, json=body, headers=headers).json()["status"] == "created"
    assert client.post(url, json=body, headers=headers).json()["status"] == "duplicate"
