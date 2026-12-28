"""How often is Gemini wrong when ProofPay asks it a checklist question?

    python accuracy/accuracy.py check   mark the 20 samples yourself, without seeing the answers
    python accuracy/accuracy.py run     ask Gemini about each one, then show the score
    python accuracy/accuracy.py score   show the last score again, without asking

Needs only Python and the project's own node_modules. Every Gemini call goes
through src/lib/reviewer.ts, so this tests the real prompt and quote check.
"""
import hashlib
import json
import subprocess
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CHECKED = HERE / "checked.json"
RESULTS = HERE / "results"
ASK = ["node", "--import", "tsx", "--conditions=react-server", "--env-file-if-exists=.env", "--env-file-if-exists=.env.local", "accuracy/ask.ts"]
ALLOWED_MISTAKES = 1  # of each kind, from docs/BUILD_STRATEGY.md


def load(path, empty):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else empty


def save(path, data):
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def fingerprint(*parts):
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:16]


def load_samples(folder=HERE):
    samples = json.loads((folder / "samples.json").read_text(encoding="utf-8"))
    for s in samples:
        names = [t.strip() for t in s["target"].split(",")]
        s["files"] = {n: (folder / "samples" / s["id"] / n).read_text(encoding="utf-8") for n in names}
        s["hash"] = fingerprint(s["question"], s["files"])
    return samples


def code_print(prompt):
    """Changes when the prompt or the quote check changes, so old answers aren't reused."""
    return fingerprint(prompt, (ROOT / "src" / "lib" / "answers.ts").read_text(encoding="utf-8"))


# ---- check: a person marks the samples ----

def unchecked(samples, checked):
    """Samples nobody has marked in their current form, or where the person disagreed with the answer key."""
    return [s for s in samples if checked.get(s["id"]) != {"answer": s["expected"], "hash": s["hash"]}]


def check(samples, checked, read=input, store=lambda c: None):
    todo = unchecked(samples, checked)
    disagreed = []
    for n, s in enumerate(todo, 1):
        print(f"\n{'=' * 70}\nSample {s['id']} ({n} of {len(todo)} left)\n")
        for name, body in s["files"].items():
            print(f"--- {name} ---\n{body}")
        print(f"QUESTION: {s['question']}")
        while (reply := read("Your answer: y = yes, n = no, q = stop for now > ").strip().lower()) not in ("y", "n", "q"):
            print("Type y, n or q.")
        if reply == "q":
            break
        answer = "pass" if reply == "y" else "fail"
        checked[s["id"]] = {"answer": answer, "hash": s["hash"]}
        store(checked)
        if answer == s["expected"]:
            print(f"Same as the answer key. {s['why']}")
        else:
            disagreed.append(s["id"])
            print(f"DIFFERENT from the answer key, which says {'yes' if s['expected'] == 'pass' else 'no'}: {s['why']}")
    left = len(unchecked(samples, checked))
    print(f"\n{len(samples) - left} of {len(samples)} samples checked and agreed.")
    if disagreed:
        print(f"You disagreed on {', '.join(disagreed)}. If the key is wrong, fix that sample. If you misread it, run check again.")
    return left


# ---- run: Gemini answers ----

def ask_gemini(samples, command=ASK, env=None):
    """Yields what ask.ts prints. The answer key and the sample's reason are never sent."""
    sent = [{k: s[k] for k in ("id", "question", "target", "files")} for s in samples]
    with subprocess.Popen(command, cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8") as p:
        try:
            p.stdin.write(json.dumps(sent))
            p.stdin.close()
            for line in p.stdout:
                yield json.loads(line)
            if p.wait() != 0:
                yield {"stopped": "the Node script failed; see the message above"}
        finally:
            p.kill()


def current_setup():
    """The model, and a fingerprint of the prompt around each question."""
    out = subprocess.run([*ASK, "--model"], cwd=ROOT, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8")
    if out.returncode:
        raise SystemExit(f"Could not start the Node script: {out.stderr.strip()[-500:]}")
    first = json.loads(out.stdout.splitlines()[0])
    return first["model"], code_print(first["prompt"])


def usable(samples, results, code):
    """Saved answers that still belong to these samples and this version of the prompt."""
    return {s["id"]: a for s in samples if (a := results.get("answers", {}).get(s["id"])) and a["hash"] == fingerprint(s["hash"], code)}


def run(samples, results, code, ask=ask_gemini, store=lambda r: None):
    answers = usable(samples, results, code)
    by_id = {s["id"]: s for s in samples}
    todo = [s for s in samples if s["id"] not in answers]
    results.update(date=date.today().isoformat(), answers=answers)
    for reply in ask(todo) if todo else []:
        if "stopped" in reply:
            print(f"\nStopped: {reply['stopped']}\nThe answers so far are saved. Run it again later to ask only the rest.")
            break
        if "id" not in reply:
            continue
        s = by_id[reply.pop("id")]
        answers[s["id"]] = {**reply, "hash": fingerprint(s["hash"], code)}
        store(results)
        print(f"{s['id']}  should be {s['expected']:<4}  Gemini: {reply['status'].lower()}", flush=True)
    return answers


# ---- score ----

def score(samples, answers):
    count = {kind: {"PASS": 0, "FAIL": 0, "UNSURE": 0} for kind in ("pass", "fail")}
    for s in samples:
        if s["id"] in answers:
            count[s["expected"]][answers[s["id"]]["status"]] += 1
    wrong_fail, wrong_pass = count["pass"]["FAIL"], count["fail"]["PASS"]
    return {
        "count": count,
        "wrong_fail": wrong_fail,
        "wrong_pass": wrong_pass,
        "missing": len(samples) - len(answers),
        "ok": len(answers) == len(samples) and max(wrong_fail, wrong_pass) <= ALLOWED_MISTAKES,
    }


def show(samples, results, answers):
    r = score(samples, answers)
    good, bad = r["count"]["pass"], r["count"]["fail"]
    print(f"\nModel: {results['model']}   Date: {results['date']}\n")
    print("                 Gemini: pass   fail   unsure")
    print(f"Correct work     {good['PASS']:>12} {good['FAIL']:>6} {good['UNSURE']:>8}")
    print(f"Broken work      {bad['PASS']:>12} {bad['FAIL']:>6} {bad['UNSURE']:>8}")
    print(f"\nGood work it failed:   {r['wrong_fail']}\nBroken work it passed: {r['wrong_pass']}")
    print(f"Sent to a person:      {good['UNSURE'] + bad['UNSURE']} (unsure is safe, but slower)")
    for s in samples:
        a = answers.get(s["id"])
        if a and a["status"].lower() != s["expected"]:
            print(f"\n{s['id']}: {s['question']}\n  Should be {s['expected']}: {s['why']}\n  Gemini said {a['status'].lower()}: {a['explanation']}")
    if r["missing"]:
        print(f"\nNo result yet: {r['missing']} samples haven't been answered.")
    elif r["ok"]:
        print(f"\nWithin the limit of {ALLOWED_MISTAKES} mistake of each kind. 20 samples is a small test, so this isn't proof.")
    else:
        print("\nToo many mistakes. Make the question more specific, then test again on NEW samples.")
    return r


def main(command):
    samples, checked = load_samples(), load(CHECKED, {})
    if command == "check":
        check(samples, checked, store=lambda c: save(CHECKED, c))
        return 0
    if left := len(unchecked(samples, checked)):
        print(f"{left} of {len(samples)} samples still need a person. Run: python accuracy/accuracy.py check")
        return 1
    model, code = current_setup()
    path = RESULTS / f"{''.join(c if c.isalnum() or c in '.-' else '_' for c in model)}.json"
    results = {**load(path, {}), "model": model}
    if command == "run":
        answers = run(samples, results, code, store=lambda r: save(path, r))
    else:
        answers = usable(samples, results, code)
        if not answers:
            print(f"No saved answers for {model} with the current samples and prompt. Run: python accuracy/accuracy.py run")
            return 1
    return 0 if show(samples, results, answers)["ok"] else 1


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):  # Jupyter's output has no such setting and doesn't need it
            stream.reconfigure(encoding="utf-8")  # Windows would fail on the rupee sign
    if len(sys.argv) != 2 or sys.argv[1] not in ("check", "run", "score"):
        raise SystemExit(__doc__)
    try:
        sys.exit(main(sys.argv[1]))
    except (KeyboardInterrupt, EOFError):
        print("\nStopped. What you finished is saved.")
        sys.exit(1)
