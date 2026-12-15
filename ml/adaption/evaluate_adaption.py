"""Evaluate the Adaption-trained model on the HELD-OUT test subjects (s09, s10) only.

Adaption documents no hosted inference for AutoScientist checkpoints (Inference Stacks list hosted base
models only, checked 2026-12-15), so the trained LoRA adapter has to be served by us. Two backends:

  endpoint  any OpenAI-compatible chat-completions server that serves the adapter, e.g. vLLM:
              vllm serve Qwen/Qwen3.5-2B --enable-lora --lora-modules moveguard=<extracted checkpoint dir>
            python evaluate_adaption.py endpoint --base-url http://localhost:8000/v1 --model moveguard
  local     transformers + peft on this machine (pip install -r ml/adaption/requirements-eval.txt):
            python evaluate_adaption.py local --checkpoint <dir> --base-model Qwen/Qwen3.5-2B

Predictions are cached (resumable) next to the run record; metrics use the same task definitions as
baselines.py and go to ml/adaption/reports/adaption_eval.{json,md}. No probabilities are available from
generated text, so calibration metrics are reported as not applicable. Nothing here is a training or
validation number: every row comes from participants the model never saw.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.adaption_client import load_record, now_iso  # noqa: E402
from uiprmd_adaption.constants import DEFAULT_PROCESSED_DIR, DEFAULT_RUNS_DIR, EXERCISES, TEST_SUBJECTS  # noqa: E402
from uiprmd_adaption.metrics import classification_summary  # noqa: E402
from uiprmd_adaption.render import parse_response  # noqa: E402
from uiprmd_adaption.secrets import load_secret  # noqa: E402

REPORTS = HERE / "reports"
CODE_BY_LABEL = {v: k for k, v in EXERCISES.items()}
MAX_NEW_TOKENS = 48


class EndpointBackend:
    def __init__(self, base_url: str, model: str, key_name: str):
        import httpx

        key = load_secret(key_name) or load_secret("ADAPTION_API_KEY")
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = f"Bearer {key}"
        self.client = httpx.Client(base_url=base_url.rstrip("/"), headers=headers, timeout=60)
        self.model = model
        self.name = f"endpoint:{model}"

    def generate(self, prompt: str) -> str:
        body = {"model": self.model, "messages": [{"role": "user", "content": prompt}], "temperature": 0,
                "max_tokens": MAX_NEW_TOKENS}
        for attempt in range(3):
            r = self.client.post("/chat/completions", json=body)
            if r.status_code in (429, 500, 502, 503) and attempt < 2:
                time.sleep(2 * (attempt + 1))
                continue
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"] or ""
        return ""


class LocalBackend:
    def __init__(self, checkpoint: Path, base_model: str, prompt_style: str, dtype_name: str = "bfloat16"):
        import os

        os.environ.setdefault("HF_HOME", r"D:\MoveGuardData\hf-cache")  # keep multi-GB weights off C:
        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.torch = torch
        tok_src = checkpoint if (checkpoint / "tokenizer.json").is_file() else base_model
        self.tok = AutoTokenizer.from_pretrained(tok_src)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = getattr(torch, dtype_name)  # bfloat16 by default: the checkpoint's dtype, and half the RAM of fp32
        # Adaption trains Qwen3.5 small models as Qwen3_5ForConditionalGeneration (adapter keys are
        # model.language_model.layers.*), so load the image-text-to-text class first; a text-only class would
        # leave the LoRA unattached (caught by _check_adapter_attached below).
        try:
            from transformers import AutoModelForImageTextToText

            base = AutoModelForImageTextToText.from_pretrained(base_model, dtype=dtype)
        except (ValueError, KeyError, ImportError):
            base = AutoModelForCausalLM.from_pretrained(base_model, dtype=dtype)
        self.model = PeftModel.from_pretrained(base, str(checkpoint)).to(device).eval()
        self.adapter_check = self._check_adapter_attached()
        self.device, self.prompt_style = device, prompt_style
        self.name = f"local:{base_model}+{checkpoint.name} ({device}, {prompt_style} prompt)"

    def _check_adapter_attached(self) -> dict:
        """Fail loudly if the LoRA weights did not load (module-name mismatch would silently evaluate the base model)."""
        lora_b = [(n, p) for n, p in self.model.named_parameters() if "lora_B" in n]
        nonzero = sum(1 for _, p in lora_b if float(p.detach().abs().sum()) > 0)
        if not lora_b or nonzero == 0:
            raise SystemExit(f"LoRA adapter did not attach ({len(lora_b)} lora_B tensors, {nonzero} non-zero); "
                             "check adapter_config.json target modules against the base model class")
        return {"lora_B_tensors": len(lora_b), "nonzero": nonzero}

    def generate(self, prompt: str) -> str:
        if self.prompt_style == "chat" and getattr(self.tok, "chat_template", None):
            text = self.tok.apply_chat_template([{"role": "user", "content": prompt}], tokenize=False,
                                                add_generation_prompt=True)
        else:
            text = prompt
        ids = self.tok(text, return_tensors="pt").to(self.device)
        with self.torch.no_grad():
            out = self.model.generate(**ids, max_new_tokens=MAX_NEW_TOKENS, do_sample=False)
        return self.tok.decode(out[0, ids["input_ids"].shape[1]:], skip_special_tokens=True)


def load_test(processed: Path) -> pd.DataFrame:
    test = pd.read_csv(processed / "adaption" / "test.csv")
    meta = pd.read_csv(processed / "adaption" / "test_meta.csv")
    df = pd.concat([test, meta], axis=1)
    assert set(df.subject) <= set(TEST_SUBJECTS), "test.csv must only contain held-out subjects"
    return df


def summarise(df: pd.DataFrame) -> list[dict]:
    """Same tasks as baselines.py, from parsed predictions ('invalid' when unparseable)."""
    results = []
    tasks = (("exercise", "exercise", None, "full"), ("form_all_exercises", "form", None, "full"),
             ("form_deep_squat", "form", "m01", "full"), ("form_deep_squat", "form", "m01", "camera_front"),
             ("form_deep_squat", "form", "m01", "camera_side"))
    for task, target, exercise, profile in tasks:
        d = df[(df.profile == profile) & ((df.exercise == exercise) if exercise else True)]
        if d.empty:  # profile not evaluated in this run (see --profiles)
            continue
        if exercise is None and d.exercise.nunique() < len(EXERCISES):  # --exercises subset: no all-exercise claim
            continue
        labels = list(EXERCISES) if target == "exercise" else ["correct", "incorrect"]
        pred_col = "pred_exercise" if target == "exercise" else "pred_form"
        s = classification_summary(d[target].tolist(), d[pred_col].tolist(), labels)
        s["calibration"] = "not applicable (generated text has no class probabilities)"
        s["accuracy_per_test_subject"] = {subj: float((g[pred_col] == g[target]).mean()) for subj, g in d.groupby("subject")}
        results.append({"task": task, "profile": profile, "heldout_test": s})
    return results


def write_markdown(results: list[dict], meta: dict, path: Path) -> None:
    lines = ["# Adaption-trained model: held-out test evaluation (generated by evaluate_adaption.py)", "",
             f"Run `{meta.get('run_id')}`, backend `{meta['backend']}`, evaluated {meta['evaluated_at']}. "
             f"Test subjects {', '.join(TEST_SUBJECTS)} (never uploaded). Rows: {meta['rows']} "
             f"(unparseable outputs count as errors: {meta['unparseable']}).", "",
             "| Task | Profile | Test accuracy [95% CI] (n) | Macro-F1 | Balanced acc. |", "|---|---|---|---|---|"]
    for r in results:
        t = r["heldout_test"]
        lo, hi = t["accuracy_ci95_wilson"]
        lines.append(f"| {r['task']} | {r['profile']} | {100 * t['accuracy']:.1f}% [{100 * lo:.1f}%, {100 * hi:.1f}%] ({t['n']}) "
                     f"| {100 * t['macro_f1']:.1f}% | {100 * t['balanced_accuracy']:.1f}% |")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Evaluate the Adaption-trained model on held-out subjects")
    sub = ap.add_subparsers(dest="backend", required=True)
    e = sub.add_parser("endpoint")
    e.add_argument("--base-url", required=True)
    e.add_argument("--model", required=True)
    e.add_argument("--key-name", default="ADAPTION_INFERENCE_KEY")
    lo = sub.add_parser("local")
    lo.add_argument("--checkpoint", type=Path, required=True)
    lo.add_argument("--base-model", default="Qwen/Qwen3.5-2B")
    lo.add_argument("--prompt-style", choices=("chat", "plain"), default="chat")
    lo.add_argument("--dtype", choices=("bfloat16", "float32"), default="bfloat16",
                    help="bfloat16 (checkpoint dtype, ~4.5 GB RAM) or float32 (~9 GB RAM)")
    for p in (e, lo):
        p.add_argument("--processed", type=Path, default=DEFAULT_PROCESSED_DIR)
        p.add_argument("--run-id", default=None)
        p.add_argument("--limit", type=int, default=0, help="evaluate only the first N rows (smoke test; not reported)")
        p.add_argument("--profiles", default="full,camera_front,camera_side",
                       help="comma-separated profiles to evaluate (squat rows of the camera profiles first if time-boxed)")
        p.add_argument("--squat-only-camera", action="store_true",
                       help="for camera profiles evaluate only deep-squat rows (the in-app use case)")
        p.add_argument("--exercises", default="",
                       help="comma-separated exercise codes to evaluate (e.g. m01); default all. Cached predictions "
                            "are reused, so a time-boxed squat-first pass can be widened later")
    args = ap.parse_args(argv)

    run_id = args.run_id or load_record().get("run", {}).get("id") or "unknown-run"
    backend = (EndpointBackend(args.base_url, args.model, args.key_name) if args.backend == "endpoint"
               else LocalBackend(args.checkpoint, args.base_model, args.prompt_style, args.dtype))
    df = load_test(args.processed)
    wanted = [x.strip() for x in args.profiles.split(",") if x.strip()]
    df = df[df.profile.isin(wanted)]
    if args.squat_only_camera:
        df = df[(df.profile == "full") | (df.exercise == "m01")]
    exercises = [x.strip() for x in args.exercises.split(",") if x.strip()]
    if exercises:
        df = df[df.exercise.isin(exercises)]
    df = df.reset_index(drop=True)
    if args.limit:
        df = df.head(args.limit)
    cache_path = DEFAULT_RUNS_DIR / run_id / f"eval_predictions_{args.backend}.jsonl"
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache = {}
    if cache_path.is_file():
        for line in cache_path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            cache[row["instruction"]] = row["output"]
    with cache_path.open("a", encoding="utf-8") as fh:
        for i, prompt in enumerate(df.instruction):
            if prompt not in cache:
                cache[prompt] = backend.generate(prompt)
                fh.write(json.dumps({"instruction": prompt, "output": cache[prompt]}) + "\n")
                fh.flush()
            if (i + 1) % 50 == 0:
                print(f"[{now_iso()}] {i + 1}/{len(df)} generated")
    parsed = [parse_response(cache[p]) for p in df.instruction]
    df = df.assign(pred_exercise=[CODE_BY_LABEL[x["exercise"]] if x else "invalid" for x in parsed],
                   pred_form=[x["form"] if x else "invalid" for x in parsed])
    results = summarise(df)
    meta = {"run_id": run_id, "backend": backend.name, "evaluated_at": now_iso(), "rows": int(len(df)),
            "adapter_check": getattr(backend, "adapter_check", None),
            "profiles": wanted, "squat_only_camera": bool(args.squat_only_camera), "exercises": exercises or "all",
            "unparseable": int(sum(1 for x in parsed if x is None)), "smoke_test_only": bool(args.limit)}
    for r in results:
        print(f"{r['task']:20s} {r['profile']:13s} TEST acc {r['heldout_test']['accuracy']:.3f} "
              f"macroF1 {r['heldout_test']['macro_f1']:.3f} (n={r['heldout_test']['n']})")
    if args.limit:
        print("--limit given: smoke test only, reports not written")
        return 0
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "adaption_eval.json").write_text(json.dumps({**meta, "results": results}, indent=2), encoding="utf-8")
    write_markdown(results, meta, REPORTS / "adaption_eval.md")
    print(f"wrote {REPORTS / 'adaption_eval.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
