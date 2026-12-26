from __future__ import annotations

import pytest
from manifest_cli import acp_agents


@pytest.fixture(autouse=True)
def no_real_adapters(monkeypatch, tmp_path_factory):
    """Tests never use or install this computer's ACP adapters (a 90 MB npm install)."""
    folder = tmp_path_factory.mktemp("acp")
    monkeypatch.setattr(acp_agents, "adapters_dir", lambda: folder)
    monkeypatch.setattr(acp_agents, "install_adapters", lambda out: False)
