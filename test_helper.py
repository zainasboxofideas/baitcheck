import json
import unittest
from unittest.mock import patch

import helper
import train


class Tests(unittest.TestCase):
    def test_saved(self):
        root = helper.ROOT.parent / "clickbait-dataset"
        saved = helper.saved_scores(root)
        if not saved:
            self.skipTest("Optional benchmark missing")
        self.assertEqual(len(saved), 4993)
        self.assertAlmostEqual(next(v for (k, _), v in saved.items() if k == "-Fb1QrbLZ6w"), .8974182068)

    def test_limit(self):
        with patch("helper.decide", return_value={"status": "no captions"}) as mock:
            app = helper.create_app({("01234567890", "original"): .8}, "fake", 1)
            lookup = next(r.endpoint for r in app.routes if r.path == "/score")
            self.assertEqual(lookup(helper.Video(id="01234567890", title="original"))["score"], .8)
            for _ in range(2):
                lookup(helper.Video(id="01234567890", title="changed"))
            self.assertEqual(lookup(helper.Video(id="01234567890", title="other"))["status"], "limit reached")
            mock.assert_called_once()

    @patch("helper.requests.post")
    @patch("helper.thumbnail", return_value=b"jpg")
    @patch("helper.get_captions")
    def test_live(self, captions, image, post):
        captions.return_value = None
        self.assertEqual(helper.decide("id", "title", "key")["status"], "no captions")
        post.assert_not_called()
        captions.return_value = "en", "x" * 120000, "title"
        answers = {k: {"noul": .5} for k in train.NAMES}
        post.return_value.json.return_value = {"answers": answers}
        english = dict(weights=helper.SPEC["weights"], intercept=2)
        self.assertGreater(helper.decide("id", "title", "key", english)["score"], .9)
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["model"], "google/gemini-decision-2")
        self.assertEqual(len(payload["questions"]), 10)
        self.assertIn("middle of transcript omitted", payload["state"][-1])
        answers.pop("title_overhyped")
        self.assertNotIn("score", helper.decide("id", "title", "key"))

    def test_sample(self):
        rows = list(train.sample())
        self.assertEqual(len(set(r["video_id"] for r in rows)), 2000)
        self.assertEqual(len(set(r["channel_id"] for r in rows[:1000])), 917)

    def test_fit(self):
        data = [dict(channel_id=str(i // 2), labels={"1": i%2, "2": i%2, "3": 0},
                     answers=dict.fromkeys(train.NAMES, i%2)) for i in range(100)]
        model = train.fit(data)
        self.assertEqual(model["macro_f1"], 1)
        self.assertLess(helper.score(data[0]["answers"], model), .5)
        json.dumps(model)


if __name__ == "__main__":
    unittest.main()
