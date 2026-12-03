import os
import sys
import time
import urllib.request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
KOKORO_VI_DIR = os.path.join(BASE_DIR, "models", "kokoro_vi")
KOKORO_MULTI_DIR = os.path.join(BASE_DIR, "models", "kokoro_multi")

HF_VI = "https://huggingface.co/contextboxai/Kokoro-Vietnamese/resolve/main"
VI_FILES = [
    ("config.json", f"{HF_VI}/config.json?download=true", 1000),
    ("kokoro_vi.onnx", f"{HF_VI}/kokoro_vi.onnx?download=true", 300_000_000),
    ("voicepacks/ngoc_huyen.pt", f"{HF_VI}/voicepacks/ngoc_huyen.pt?download=true", 400_000),
    ("voicepacks/diem_trinh.pt", f"{HF_VI}/voicepacks/diem_trinh.pt?download=true", 400_000),
    ("voicepacks/mai_linh.pt", f"{HF_VI}/voicepacks/mai_linh.pt?download=true", 400_000),
    ("voicepacks/manh_dung.pt", f"{HF_VI}/voicepacks/manh_dung.pt?download=true", 400_000),
    ("voicepacks/hung_thinh.pt", f"{HF_VI}/voicepacks/hung_thinh.pt?download=true", 400_000),
    ("voicepacks/tuan_ngoc.pt", f"{HF_VI}/voicepacks/tuan_ngoc.pt?download=true", 400_000),
]

GH_MULTI = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
MULTI_FILES = [
    ("kokoro-v1.0.int8.onnx", f"{GH_MULTI}/kokoro-v1.0.int8.onnx", 100_000_000),
    ("voices-v1.0.bin", f"{GH_MULTI}/voices-v1.0.bin", 25_000_000),
]


def download_with_check(dest_dir: str, rel_path: str, url: str, min_bytes: int):
    dest = os.path.join(dest_dir, rel_path.replace("/", os.sep))
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) >= min_bytes:
        print(f"[CACHE] {rel_path}: {os.path.getsize(dest)/1024/1024:.2f} MB", flush=True)
        return

    tmp = dest + ".part"
    print(f"[DL] {rel_path} ...", flush=True)
    t0 = time.perf_counter()
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as out:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
    size = os.path.getsize(tmp)
    if size < min_bytes:
        os.remove(tmp)
        raise RuntimeError(f"Downloaded {rel_path} too small: {size} bytes < {min_bytes}")
    if os.path.exists(dest):
        os.remove(dest)
    os.replace(tmp, dest)
    print(f"[OK] {rel_path}: {size/1024/1024:.2f} MB in {time.perf_counter()-t0:.1f}s", flush=True)


def main():
    include_multi = "--no-multi" not in sys.argv
    print("=== Downloading Kokoro-Vietnamese ONNX + 6 Voicepacks ===", flush=True)
    for rel, url, min_b in VI_FILES:
        download_with_check(KOKORO_VI_DIR, rel, url, min_b)

    if include_multi:
        print("=== Downloading Kokoro-82M INT8 Multilingual Fallback ===", flush=True)
        for rel, url, min_b in MULTI_FILES:
            download_with_check(KOKORO_MULTI_DIR, rel, url, min_b)

    print("ALL KOKORO MODELS READY!", flush=True)


if __name__ == "__main__":
    main()
