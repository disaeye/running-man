"""Route allow-list and registered path checks for the agent proxy."""

from __future__ import annotations

from fastapi.routing import APIRoute

from presentation.agent import proxy


def test_proxy_routes_are_registered_at_the_expected_paths() -> None:
    """Guard: a leading slash must not be lost when routes are mounted under a prefix."""
    paths = {route.path for route in proxy.router.routes if isinstance(route, APIRoute)}
    assert {"/agent/chat", "/agent/chat/steer", "/agent/sessions", "/agent/access"} <= paths
    assert {"/agent/admin/config", "/agent/admin/models", "/agent/admin/models/bindings"} <= paths
    assert {"/agent/admin/runs", "/agent/admin/jobs", "/agent/admin/knowledge/sources"} <= paths
    assert {"/agent/admin/knowledge/reindex", "/agent/admin/knowledge/debug"} <= paths
    assert {"/agent/preferences", "/agent/memories"} <= paths
    assert not any(path.startswith("/agentchat") for path in paths)


def test_admin_write_routes_resolve_to_admin_write_scope() -> None:
    provider_id = "11111111-1111-1111-1111-111111111111"
    source_id = "22222222-2222-2222-2222-222222222222"
    assert proxy.resolve_route("admin/models", "POST") == ("admin/models", "agent:admin:write")
    assert proxy.resolve_route("admin/models/bindings", "PUT") == (
        "admin/models/bindings",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/models/bindings/decision", "DELETE") == (
        "admin/models/bindings/decision",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/models/bindings/unknown", "DELETE") is None
    assert proxy.resolve_route(f"admin/models/{provider_id}", "PUT") == (
        f"admin/models/{provider_id}",
        "agent:admin:write",
    )
    assert proxy.resolve_route(f"admin/models/{provider_id}", "DELETE") == (
        f"admin/models/{provider_id}",
        "agent:admin:write",
    )
    assert proxy.resolve_route(f"admin/models/{provider_id}/test", "POST") == (
        f"admin/models/{provider_id}/test",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/config", "PATCH") == ("admin/config", "agent:admin:write")
    assert proxy.resolve_route("admin/models/not-a-uuid", "DELETE") is None
    assert proxy.resolve_route("admin/knowledge/sources", "GET") == (
        "admin/knowledge/sources",
        "agent:admin:read",
    )
    assert proxy.resolve_route("admin/knowledge/sources", "POST") == (
        "admin/knowledge/sources",
        "agent:admin:write",
    )
    assert proxy.resolve_route(f"admin/knowledge/sources/{source_id}/chunks", "GET") == (
        f"admin/knowledge/sources/{source_id}/chunks",
        "agent:admin:read",
    )
    assert proxy.resolve_route(f"admin/knowledge/sources/{source_id}/withdraw", "POST") == (
        f"admin/knowledge/sources/{source_id}/withdraw",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/knowledge/reindex", "POST") == (
        "admin/knowledge/reindex",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/knowledge/debug", "POST") == (
        "admin/knowledge/debug",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/knowledge/sources/not-a-uuid/chunks", "GET") is None
    assert proxy.resolve_route("admin/knowledge/sources/not-a-uuid/withdraw", "POST") is None
    assert proxy.resolve_route("preferences", "GET") == ("preferences", "agent:chat")
    assert proxy.resolve_route("preferences", "PATCH") == ("preferences", "agent:chat")
    assert proxy.resolve_route("memories", "GET") == ("memories", "agent:chat")
    assert proxy.resolve_route("memories", "POST") == ("memories", "agent:chat")
    assert proxy.resolve_route(f"memories/{provider_id}", "PATCH") == (
        f"memories/{provider_id}",
        "agent:chat",
    )
    assert proxy.resolve_route(f"memories/{provider_id}", "DELETE") == (
        f"memories/{provider_id}",
        "agent:chat",
    )
    assert proxy.resolve_route("memories/not-a-uuid", "DELETE") is None
    assert proxy.resolve_route(f"drafts/{provider_id}", "GET") == (
        f"drafts/{provider_id}",
        "agent:chat",
    )
    assert proxy.resolve_route(f"drafts/{provider_id}/confirm", "POST") == (
        f"drafts/{provider_id}/confirm",
        "agent:draft:confirm",
    )
    assert proxy.resolve_route(f"drafts/{provider_id}/confirm", "GET") is None
    assert proxy.resolve_route(f"drafts/{provider_id}/reject", "POST") == (
        f"drafts/{provider_id}/reject",
        "agent:chat",
    )
    assert proxy.resolve_route("drafts/not-a-uuid/confirm", "POST") is None
    assert proxy.resolve_route("proactive", "GET") == ("proactive", "agent:chat")
    assert proxy.resolve_route(f"admin/jobs/{provider_id}/retry", "POST") == (
        f"admin/jobs/{provider_id}/retry",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/jobs/trigger", "POST") == (
        "admin/jobs/trigger",
        "agent:admin:write",
    )
    assert proxy.resolve_route(f"admin/events/{provider_id}/replay", "POST") == (
        f"admin/events/{provider_id}/replay",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/events/evt-custom_1:2/replay", "POST") == (
        "admin/events/evt-custom_1:2/replay",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/events/../replay", "POST") is None
    assert proxy.resolve_route("admin/events/evt-bad/replay", "GET") is None
    assert proxy.resolve_route("admin/knowledge/parse", "POST") == (
        "admin/knowledge/parse",
        "agent:admin:write",
    )
    assert proxy.resolve_route("admin/knowledge/parse", "GET") is None
    assert proxy.resolve_route(f"admin/models/{provider_id}/catalog", "GET") == (
        f"admin/models/{provider_id}/catalog",
        "agent:admin:read",
    )
    assert proxy.resolve_route(f"admin/models/{provider_id}/catalog", "POST") is None
    assert proxy.resolve_route("admin/evals", "GET") == ("admin/evals", "agent:admin:read")
    assert proxy.resolve_route(f"admin/evals/{provider_id}", "PATCH") == (
        f"admin/evals/{provider_id}",
        "agent:admin:write",
    )
