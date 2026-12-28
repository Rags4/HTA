# Tamil and Hindi regression checks

Run from backend with the local UNESCO index, Ollama, BGE-M3 and Qwen3 8B.
The evaluation scripts select local inference explicitly. Reports stay in reports/.

| Command | What it measures |
| --- | --- |
| python -m tools.evaluate_heritage | 100 fixed questions with model generation disabled |
| python -m tools.evaluate_languages | Nine English, Tamil and Hindi country questions through the application |
| python -m tools.evaluate_languages --model | The same questions with the direct catalogue shortcut bypassed |
| python -m tools.evaluate_history | Six free-form history answers with that shortcut bypassed |
| python -m pytest -q tools/verify_multilingual.py | Retrieval, answer, streaming and unsupported-claim checks |

From ui run node tools/verify-followups.mjs to test context resolution. Only a
single unambiguous previous property may supply its name. No prior passage
or conversation history is sent. Unrecognized questions remain unchanged.

The curated suite contains 40 history, 40 country and 20 topical questions.
It checks the expected site, cited evidence, answer term and grounding result.
The fixtures and translations were developed together against the local snapshot.
They need independent bilingual review and separate holdout questions before
using these results as an estimate of general accuracy.

During P15D all 100 catalogue cases passed. In the separate history diagnostic
all six retrieved the expected site but grounding withheld every generated
answer. Lexical coverage against English passages failed for all six. Two also
lacked citations and one contained an unsupported number. A withheld result
is not proof of a factual error. The diagnostic records strict-mode output
and flags for inspection. Review its JSON even when the script exits successfully.
Keep strict mode enabled. Do not infer free-form performance from the fixed suite.
