import os
import sys
import urllib.request

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "manga_v11")
os.makedirs(MODEL_DIR, exist_ok=True)

TARGETS = [
    (
        "detector_int8.onnx",
        "https://huggingface.co/ogkalu/comic-text-and-bubble-detector/resolve/main/detector_int8.onnx",
        10 * 1024 * 1024,
    ),
    (
        "comic-text-detector.onnx",
        "https://huggingface.co/mayocream/comic-text-detector-onnx/resolve/main/comic-text-detector.onnx",
        20 * 1024 * 1024,
    ),
    (
        "lama-manga-dynamic.onnx",
        "https://huggingface.co/ogkalu/lama-manga-onnx-dynamic/resolve/main/lama-manga-dynamic.onnx",
        50 * 1024 * 1024,
    ),
]


def download_file(filename: str, url: str, min_bytes: int) -> str:
    dst = os.path.join(MODEL_DIR, filename)
    if os.path.exists(dst) and os.path.getsize(dst) >= min_bytes:
        mb = os.path.getsize(dst) / (1024 * 1024)
        print(f"[SKIP] {filename} already present ({mb:.2f} MB)")
        return dst

    tmp = dst + ".part"
    print(f"[GET ] Downloading {filename} from {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 LuminaMangaV11/1.0"})
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as f:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        last_pct = -10
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            f.write(chunk)
            done += len(chunk)
            if total > 0:
                pct = int(done * 100 / total)
                if pct >= last_pct + 20:
                    last_pct = pct
                    print(f"       {filename}: {pct}% ({done / (1024*1024):.1f}/{total / (1024*1024):.1f} MB)")
    if os.path.getsize(tmp) < min_bytes:
        raise RuntimeError(f"Downloaded {filename} too small: {os.path.getsize(tmp)} bytes")
    os.replace(tmp, dst)
    print(f"[DONE] {filename} ({os.path.getsize(dst) / (1024*1024):.2f} MB)")
    return dst


def inspect_models():
    import onnxruntime as ort

    print("\n=== ONNX TENSOR CONTRACT INSPECTION ===")
    print("ORT Version:", ort.__version__, "Providers:", ort.get_available_providers())
    for fname, _, _ in TARGETS:
        fpath = os.path.join(MODEL_DIR, fname)
        with open(fpath, "rb") as f:
            raw = f.read()
        sess = ort.InferenceSession(raw, providers=["CPUExecutionProvider"])
        print(f"\nModel: {fname} ({len(raw)/(1024*1024):.2f} MB)")
        for inp in sess.get_inputs():
            print(f"  INPUT : name={inp.name!r} shape={inp.shape} type={inp.type}")
        for out in sess.get_outputs():
            print(f"  OUTPUT: name={out.name!r} shape={out.shape} type={out.type}")


if __name__ == "__main__":
    for name, url, min_b in TARGETS:
        download_file(name, url, min_b)
    inspect_models()
    print("\nALL_V11_MODELS_VERIFIED_OK")
