from app import webview2_runtime


def test_no_runtimes_is_not_a_problem():
    assert webview2_runtime.broken_reason([]) is None


def test_healthy_runtime_is_not_a_problem(tmp_path):
    version_dir = tmp_path / "158.0.1.2"
    version_dir.mkdir()
    (version_dir / "msedge.dll").write_bytes(b"")

    assert webview2_runtime.broken_reason([("158.0.1.2", str(tmp_path))]) is None


def test_missing_msedge_dll_is_reported(tmp_path):
    reason = webview2_runtime.broken_reason([("158.0.1.2", str(tmp_path))])

    assert reason is not None
    assert "msedge.dll" in reason
    assert webview2_runtime.FIX_URL in reason


def test_missing_version_folder_is_reported(tmp_path):
    reason = webview2_runtime.broken_reason([("158.0.1.2", str(tmp_path / "нет-такой"))])

    assert reason is not None
