"""Exercise service handlers locally, without downloads, synthesis or external sources."""
import asyncio
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ai-service"))
with patch.dict("os.environ", {"MANGA_WARMUP_ON_BOOT": "0"}), patch("tts_engine.warmup_local_tts_background"):
    import main as api
import lncrawl_adapter
import kokoro_multi_engine
import kokoro_vi_engine
import setup_kokoro_models
import tts_engine
import key_router


async def rejected(call, status):
    try:
        await call
    except api.HTTPException as exc:
        assert exc.status_code == status, exc.status_code
    else:
        raise AssertionError("expected rejection")


async def check():
    assert lncrawl_adapter._html_body_to_text("<p>QA</p><script>discard</script>") == "QA"
    with patch.object(api, "probe_ollama_models", return_value=[]):
        assert api.health_check()["status"] == "healthy"
    await rejected(api.api_edge_tts(api.EdgeTTSRequest(text=" "), None), 400)
    invalid = "file:///invalid"
    await rejected(api.api_crawl_fetch_html(api.CrawlFetchHtmlRequest(url=invalid)), 403)
    await rejected(api.api_crawl_paginated_toc(api.CrawlPaginatedTocRequest(url=invalid)), 403)
    await rejected(api.api_crawl_chapters_batch(api.CrawlChaptersBatchRequest(chapters=[])), 400)
    await rejected(api.api_crawl_lncrawl_inspect(api.LnCrawlInspectRequest(url=invalid)), 403)
    await rejected(api.api_crawl_lncrawl_fetch_chapters(
        api.LnCrawlFetchChaptersRequest(novel_url=invalid, chapters=[])), 403)
    assert await api.api_crawl_mangadex_search("") == {"ok": True, "items": []}
    assert not (await api.api_crawl_mangadex_metadata(api.MangaDexMetadataRequest(url="invalid")))["ok"]
    await rejected(api.api_crawl_mangadex_chapter_images(api.MangaDexChaptersImagesRequest(chapters=[])), 400)
    assert not kokoro_multi_engine.supports_kokoro_multi("unknown")
    assert kokoro_vi_engine.normalize_vi_speech_text("  Xin chào  ").strip() == "Xin chào"
    assert tts_engine._parse_rate_pct("+15%") == 15
    assert key_router._build_diagonal_pairs([], []) == []
    with TemporaryDirectory() as folder, patch("urllib.request.urlopen", side_effect=AssertionError):
        cached = Path(folder) / "qa.bin"
        cached.write_bytes(b"QA")
        setup_kokoro_models.download_with_check(folder, cached.name, "https://example.invalid", 2)
        assert cached.read_bytes() == b"QA"
    print("G07 offline service checks passed")


if __name__ == "__main__":
    asyncio.run(check())
