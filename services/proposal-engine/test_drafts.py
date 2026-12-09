from decimal import Decimal

from fastapi.testclient import TestClient

from app import app, equipment_inventory
from saving_engine.pricing import capped_installed_price


def test_draft_endpoint_requires_authentication(monkeypatch):
    monkeypatch.setenv("PROPOSAL_ENGINE_SECRET", "test-only-value")
    with TestClient(app) as client:
        assert client.post("/draft", json={}).status_code == 401
        headers = {"Authorization": "Bearer test-only-value"}
        body = {"action": "inspect", "pdf": "aGVsbG8="}
        response = client.post("/draft", headers=headers, json=body)
        assert response.status_code == 422
        assert "Manual J PDF" in response.json()["detail"]


def test_pricing_uses_market_position_margin_and_ceiling():
    low, high = Decimal("20000"), Decimal("30000")
    assert capped_installed_price(1_100_000, low, high) == (2_350_000, False)
    assert capped_installed_price(1_400_000, low, high) == (2_545_455, False)
    assert capped_installed_price(2_000_000, low, high) == (3_000_000, True)


def test_drafts_reuse_the_bundled_equipment_inventory():
    first = equipment_inventory()
    assert first.by_id
    assert equipment_inventory() is first
