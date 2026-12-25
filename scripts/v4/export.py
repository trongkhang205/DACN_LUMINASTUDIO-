"""Merge the local Q/V adapter without requantizing untouched Qwen3 weights."""
import argparse
import os
from pathlib import Path

import gguf
import numpy as np
from safetensors.numpy import load_file
from train import gguf_path, SCALE, FIRST, RANK


def export(checkpoint: Path):
    out = checkpoint.with_suffix(".gguf")
    tmp = out.with_suffix(".gguf.partial")
    if out.exists() or tmp.exists():
        raise FileExistsError(out)
    adapter = load_file(str(checkpoint))
    keys = {f"blk.{i}.attn_{k}" for i in range(FIRST, 36) for k in ("q", "v")}
    if set(adapter) != {k + suffix for k in keys for suffix in (".A", ".B")}:
        raise ValueError("Unexpected adapter keys")
    reader = gguf.GGUFReader(str(gguf_path()))
    assert reader.fields["general.architecture"].contents() == "qwen3"
    writer = gguf.GGUFWriter(tmp, "qwen3")
    for f in reader.fields.values():
        if f.name.startswith("GGUF.") or f.name == "general.architecture":
            continue
        subtype = f.types[-1] if f.types[0] == gguf.GGUFValueType.ARRAY else None
        value = "Lumina Story V4 " + checkpoint.stem if f.name == "general.name" else f.contents()
        if value is not None:
            writer.add_key_value(f.name, value, f.types[0], sub_type=subtype)
    seen = set()
    for t in reader.tensors:
        k = t.name.removesuffix(".weight")
        if k not in keys:
            writer.add_tensor_info(t.name, t.data.shape, t.data.dtype, t.data.nbytes, t.tensor_type)
            continue
        a, b = adapter[k+".A"], adapter[k+".B"]
        shape = (b.shape[0], a.shape[1])
        assert a.shape[0] == b.shape[1] == RANK and shape == tuple(reversed(t.shape))
        writer.add_tensor_info(t.name, shape, np.dtype("float16"), int(np.prod(shape))*2, gguf.GGMLQuantizationType.F16)
        seen.add(k)
    assert seen == keys
    try:
        writer.write_header_to_file()
        writer.write_kv_data_to_file()
        writer.write_ti_data_to_file()
        for t in reader.tensors:
            k = t.name.removesuffix(".weight")
            data = t.data
            if k in keys:
                base = gguf.dequantize(data, t.tensor_type)
                data = (base + SCALE * (adapter[k+".B"] @ adapter[k+".A"])).astype(np.float16)
                assert np.isfinite(data).all() and np.any(data != base.astype(np.float16))
            writer.write_tensor_data(data, tensor_endianess=reader.endianess)
    finally:
        writer.close()
    check = gguf.GGUFReader(str(tmp))
    for old, new in zip(reader.tensors, check.tensors, strict=True):
        assert new.name == old.name and np.array_equal(old.shape, new.shape)
        if old.name.removesuffix(".weight") not in keys:
            assert np.array_equal(old.data, new.data)
    del check, new
    os.rename(tmp, out)
    out.with_suffix(".Modelfile").write_text(
        f"FROM ./{out.name}\nPARAMETER temperature 0.15\nPARAMETER num_ctx 4096\n", encoding="utf8")
    print(out, out.stat().st_size, len(reader.tensors), "tensors,", len(seen), "modified")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("checkpoint", type=Path)
    export(ap.parse_args().checkpoint)
