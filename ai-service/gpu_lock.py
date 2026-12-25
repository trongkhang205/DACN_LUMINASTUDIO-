import glob
from contextlib import contextmanager, nullcontext
from gpu_gate import gpu_slot
import os
import sys
import threading
from typing import Any, List

import onnxruntime as ort

# Khóa toàn cục cho DirectML (DX12) nhằm triệt tiêu 100% lỗi segfault 0xC0000005 khi chạy song song trên DmlExecutionProvider.
GPU_DML_LOCK = threading.RLock()

# Khóa độc lập theo từng model khi chạy trên Native CUDA 12 (mỗi model có CUDA stream riêng, CTD KHÔNG phải đứng chờ LaMa!).
CTD_GPU_LOCK = threading.RLock()
LAMA_GPU_LOCK = threading.RLock()
RTDETR_GPU_LOCK = threading.RLock()

_BOOTSTRAP_LOCK = threading.Lock()
_DLL_BOOTSTRAPPED = False
_DLL_HANDLES: List[Any] = []


def bootstrap_cuda_dlls() -> bool:
    """
    Nạp toàn bộ thư viện CUDA 12 & cuDNN 9 từ các gói wheel `nvidia-*-cu12` trong venv
    (KHÔNG cần cài CUDA Toolkit 3 GB toàn hệ thống, hỗ trợ đầy đủ đường dẫn Windows có dấu Tiếng Việt).
    """
    global _DLL_BOOTSTRAPPED
    if _DLL_BOOTSTRAPPED:
        return True
    with _BOOTSTRAP_LOCK:
        if _DLL_BOOTSTRAPPED:
            return True
        try:
            site_nvidia = os.path.join(sys.prefix, "Lib", "site-packages", "nvidia")
            added_dirs: List[str] = []
            if os.path.isdir(site_nvidia):
                for bin_dir in sorted(glob.glob(os.path.join(site_nvidia, "*", "bin"))):
                    if os.path.isdir(bin_dir):
                        added_dirs.append(bin_dir)
                        if hasattr(os, "add_dll_directory"):
                            try:
                                _DLL_HANDLES.append(os.add_dll_directory(bin_dir))
                            except OSError:
                                pass
            if added_dirs:
                cur_path = os.environ.get("PATH", "")
                os.environ["PATH"] = os.pathsep.join(added_dirs) + (os.pathsep + cur_path if cur_path else "")

            # ONNX Runtime >= 1.21 hỗ trợ preload_dlls tự tìm DLL CUDA/cuDNN từ pip wheels
            if hasattr(ort, "preload_dlls"):
                try:
                    ort.preload_dlls(cuda=True, cudnn=True)
                except Exception as preload_err:
                    print(f"[GPU/CUDA] preload_dlls note: {preload_err}")
        except Exception as e:
            print(f"[GPU/CUDA] DLL bootstrap warning: {e}")
        _DLL_BOOTSTRAPPED = True
        return True


def get_gpu_providers(prefer_gpu: bool = True) -> List[Any]:
    """
    Trả về danh sách Execution Provider tối ưu theo thứ tự:
      1. CUDAExecutionProvider (Native NVIDIA RTX 4060 CUDA 12: nhanh gấp 5-7x DirectML,
         kSameAsRequested chống chiếm trọn 8 GB VRAM, HEURISTIC tránh khựng benchmark nguội!)
      2. DmlExecutionProvider (fallback DirectML nếu máy không có CUDA)
      3. CPUExecutionProvider (fallback an toàn tuyệt đối)
    """
    bootstrap_cuda_dlls()
    avail = ort.get_available_providers()
    if prefer_gpu and "CUDAExecutionProvider" in avail:
        return [
            (
                "CUDAExecutionProvider",
                {
                    "device_id": 0,
                    "arena_extend_strategy": "kSameAsRequested",
                    "cudnn_conv_algo_search": "HEURISTIC",
                    "do_copy_in_default_stream": True,
                },
            ),
            "CPUExecutionProvider",
        ]
    if prefer_gpu and "DmlExecutionProvider" in avail:
        return ["DmlExecutionProvider", "CPUExecutionProvider"]
    return ["CPUExecutionProvider"]


@contextmanager
def gpu_run_lock(active_provider: str, model_lock: threading.RLock):
    """Take the hardware slot first, then the provider-specific lock."""
    slot = nullcontext() if active_provider == "CPUExecutionProvider" else gpu_slot("manga-inference")
    with slot, (GPU_DML_LOCK if active_provider == "DmlExecutionProvider" else model_lock):
        yield
