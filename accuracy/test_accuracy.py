"""python accuracy/test_accuracy.py   Never contacts Gemini: a fake answers instead."""
import contextlib
import io
import os
import unittest

import accuracy as a

SAMPLES = a.load_samples()
KEY = {s["id"]: {"answer": s["expected"], "hash": s["hash"]} for s in SAMPLES}


def quiet(f, *args, **kw):
    with contextlib.redirect_stdout(io.StringIO()) as out:
        result = f(*args, **kw)
    return result, out.getvalue()


def replies(status):
    """A fake ask(): status is a function of the sample ID."""
    return lambda todo: iter([{"model": "fake"}] + [{"id": s["id"], "status": status(s["id"]), "file": "", "line": 0, "quote": "", "explanation": ""} for s in todo])


RIGHT = {s["id"]: s["expected"].upper() for s in SAMPLES}


class Samples(unittest.TestCase):
    def test_ten_correct_and_ten_broken_in_pairs(self):
        self.assertEqual(len(RIGHT), 20)
        by_question = {}
        for s in SAMPLES:
            by_question.setdefault((s["question"], s["target"]), []).append(s["expected"])
        self.assertEqual({tuple(sorted(v)) for v in by_question.values()}, {("fail", "pass")})

    def test_every_file_on_disk_is_sent(self):
        for s in SAMPLES:
            folder = a.HERE / "samples" / s["id"]
            self.assertEqual({p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}, set(s["files"]))


class Checking(unittest.TestCase):
    def test_answer_key_is_shown_only_after_the_answer(self):
        shown_before = []

        def read(prompt):
            shown_before.append(out.getvalue())
            return "q" if len(shown_before) == 2 else "y"

        with contextlib.redirect_stdout(io.StringIO()) as out:
            a.check(SAMPLES, {}, read=read)
        self.assertNotIn(SAMPLES[0]["why"], shown_before[0])
        self.assertIn(SAMPLES[0]["why"], shown_before[1])

    def test_agreeing_with_all_twenty_unlocks_the_run(self):
        order = iter(SAMPLES)
        left, _ = quiet(a.check, SAMPLES, {}, read=lambda _: "y" if next(order)["expected"] == "pass" else "n")
        self.assertEqual(left, 0)

    def test_disagreeing_or_changing_a_sample_keeps_it_locked(self):
        self.assertEqual(a.unchecked(SAMPLES, KEY), [])
        self.assertEqual(len(a.unchecked(SAMPLES, {**KEY, "s01": {**KEY["s01"], "answer": "pass"}})), 1)
        self.assertEqual(len(a.unchecked([{**SAMPLES[0], "hash": "new"}, *SAMPLES[1:]], KEY)), 1)


class Scoring(unittest.TestCase):
    def go(self, changes, results=None):
        results = {"model": "fake"} if results is None else results
        answers, _ = quiet(a.run, SAMPLES, results, "code", ask=replies(lambda i: {**RIGHT, **changes}[i]))
        return a.score(SAMPLES, answers)

    def test_counts_each_kind_of_mistake(self):
        self.assertTrue(self.go({})["ok"])
        r = self.go({"s02": "FAIL", "s01": "PASS", "s03": "UNSURE"})  # one of each is allowed
        self.assertEqual((r["wrong_fail"], r["wrong_pass"], r["count"]["fail"]["UNSURE"], r["ok"]), (1, 1, 1, True))
        self.assertFalse(self.go({"s02": "FAIL", "s04": "FAIL"})["ok"])
        self.assertFalse(self.go({"s01": "PASS", "s03": "PASS"})["ok"])

    def test_a_stopped_run_is_no_result_and_continues_later(self):
        asked = []

        def stops(todo):
            asked.append(len(todo))
            yield from [r for r in replies(RIGHT.get)(todo[:5])]
            yield {"stopped": "busy"}

        results = {"model": "fake"}
        answers, _ = quiet(a.run, SAMPLES, results, "code", ask=stops)
        r = a.score(SAMPLES, answers)
        self.assertEqual((r["missing"], r["ok"]), (15, False))
        quiet(a.run, SAMPLES, results, "code", ask=stops)
        self.assertEqual(asked, [20, 15])

    def test_a_new_prompt_makes_old_answers_unusable(self):
        results = {"model": "fake"}
        quiet(a.run, SAMPLES, results, "code", ask=replies(RIGHT.get))
        self.assertEqual(len(a.usable(SAMPLES, results, "code")), 20)
        self.assertEqual(a.usable(SAMPLES, results, "new code"), {})


class ThroughProofPay(unittest.TestCase):
    """The real ask.ts and reviewer.ts, with only the network replaced."""

    def ask(self, fake):
        command = ["node", "--import", "./accuracy/fake-gemini.mjs", *a.ASK[1:]]
        env = {**os.environ, "GEMINI_API_KEY": "not-a-real-key", "GEMINI_MODEL": "fake-model", "FAKE": fake, "ACCURACY_WAITS": "0,0"}
        return list(a.ask_gemini([SAMPLES[1], SAMPLES[8]], command, env))

    def test_answers_come_back_checked(self):
        model, *answers = self.ask("")
        self.assertEqual(model["model"], "fake-model")
        self.assertEqual(len(model["prompt"]), 16)
        self.assertEqual([(x["id"], x["status"]) for x in answers], [("s02", "PASS"), ("s09", "PASS")])

    def test_an_invented_quote_becomes_unsure(self):
        self.assertEqual([x["status"] for x in self.ask("invented")[1:]], ["UNSURE", "UNSURE"])

    def test_busy_is_asked_again_and_never_counted(self):
        self.assertEqual(len(self.ask("busy-once")), 3)
        self.assertEqual(list(self.ask("always-busy")[-1]), ["stopped"])


if __name__ == "__main__":
    unittest.main()
