# Model and training

## What the published extension uses

The hosted server asks google/gemini-decision-2 one question, `server/src/question.json`. It is the "direct" task from ../clickbait-dataset/bench/run_decisions.py, word for word, and its answer is the score. Nothing is fitted or fine-tuned. On 4,992 answered benchmark videos:

| Score | Label | Share of videos | Clickbait by human majority |
|---|---|---|---|
| over 0.75 | Likely clickbait | 46% | 80% |
| over 0.5, up to 0.75 | Might be clickbait | 15% | 50% |
| 0.5 or lower | none | 39% | 21% |

The rest of this page covers the ten-question rubric and its weights. Only `helper.py` and `train.py` use them. They are kept for later fine-tuning. Run the commands from the repository root.

## Model and language coverage

rubric.json contains the ten v1.1 questions from ../clickbait-dataset/bench/run_decisions.py and the Gemini Decision 2 all_folds logistic coefficients from bench/results/decisions_coefficients.csv. These were fitted on [BanglaTubeBait](https://huggingface.co/datasets/bruteforcebun/bengali-youtube-clickbait-5k) (labels and annotations CC BY-NC 4.0). The benchmark reports 0.787 cross-validated macro-F1 on Bengali videos. Live inputs use current YouTube captions and thumbnails. Results on other languages are unvalidated. The score is an estimate of possible mismatch, not a fact check.

## English training

english-sample.csv contains 1,000 unique video IDs from 917 channels. english-reserve.csv contains another 1,000. Source: [davanstrien/YouTube-Commons-en-sample](https://huggingface.co/datasets/davanstrien/YouTube-Commons-en-sample), default/train, 41,970 rows. The CSV row indices are zero-based. Sampling took a 100-row block from each of 20 consecutive 2,098-row strata, with start offset floor(U * 1998) within each stratum. Both languages had to be en (original and transcription), with at least 80 words and valid IDs. After deduplication the pool was Fisher-Yates shuffled and split in half. Both passes start with seed 20261231 and draw U by updating the seed to (1664525 * seed + 1013904223) modulo 2^32 then dividing by 2^32. This is a clustered sample of Creative Commons videos, not a uniform sample of YouTube or its recommendations. Availability, current content and clickbait labels remain unverified.

Install requirements-training.txt in the Python environment. The following commands use the local workspace environment. Run from this directory.

```sh
../.venv/bin/python train.py collect --limit 2000
../.venv/bin/python train.py label --reviewer 1
../.venv/bin/python train.py label --reviewer 2
../.venv/bin/python train.py label --reviewer 3
../.venv/bin/python train.py features --env-file ../clickbait-dataset/.env --limit 1000
../.venv/bin/python train.py fit
```

- Collection stops at 1,000 usable examples, checking current captions with langdetect and saving thumbnails and transcripts locally in training-data/. Reruns skip completed items. Five consecutive extraction exceptions stop a run.
- Have three people review independently and sequentially, following ../clickbait-dataset/docs/RUBRIC.md. Compare title and thumbnail promises with delivery. The CLI opens the thumbnail and prints the transcript and watch URL. Use 1 for clickbait, 0 for fair, s to skip, q to pause. Each reviewer can resume. A label is the majority of three votes.
- Features sends up to the specified number of paid requests for fully labeled examples, reusing completed responses. Start small to estimate costs. The model answers are inputs to the classifier. Human votes provide the targets.
- Fit trains a separate English logistic regression using the Bengali benchmark's regularization strength. It reports five-fold macro-F1 with channels kept separate and compares the original weights on the same English cases. Check sample size, class balance and performance before deployment. helper.py uses a validated candidate for English captions if it is copied to english.json. The hosted server does not load it yet. This does not change Gemini's own parameters.
