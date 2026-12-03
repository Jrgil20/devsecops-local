"""Checks that the LoRA recipe declares every key the training vertical needs.

Uses a minimal parser for the flat YAML subset used by recipes: PyYAML is not
a dependency of this project.
"""

import unittest
from pathlib import Path

RECIPE = (
    Path(__file__).resolve().parents[1]
    / "recipes"
    / "qwen2.5-coder-1.5b-review.yaml"
)


def parse_recipe(text):
    data = {}
    current_list = None
    for raw_line in text.splitlines():
        line = raw_line.split("#", 1)[0].rstrip()
        if not line.strip():
            continue
        stripped = line.strip()
        if stripped.startswith("- "):
            data[current_list].append(stripped[2:].strip().strip('"'))
            continue
        key, separator, value = stripped.partition(":")
        assert separator == ":", f"unexpected YAML line: {raw_line!r}"
        key = key.strip()
        value = value.strip().strip('"')
        if value:
            data[key] = value
            current_list = None
        else:
            data[key] = []
            current_list = key
    return data


class RecipeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.recipe = parse_recipe(RECIPE.read_text(encoding="utf-8"))

    def test_targets_the_cached_qwen_model(self):
        self.assertEqual(
            self.recipe["model_id"], "Qwen/Qwen2.5-Coder-1.5B-Instruct"
        )

    def test_declares_the_lora_adapter_shape(self):
        self.assertEqual(int(self.recipe["r"]), 16)
        self.assertEqual(int(self.recipe["lora_alpha"]), 32)
        self.assertAlmostEqual(float(self.recipe["lora_dropout"]), 0.05)
        self.assertEqual(
            set(self.recipe["target_modules"]),
            {
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            },
        )

    def test_declares_the_requested_schedule(self):
        self.assertEqual(int(self.recipe["num_train_epochs"]), 3)
        self.assertAlmostEqual(float(self.recipe["learning_rate"]), 2e-4)
        self.assertEqual(int(self.recipe["batch_size"]), 2)
        self.assertEqual(int(self.recipe["grad_accum_steps"]), 4)
        self.assertEqual(int(self.recipe["max_seq_len"]), 2048)
        self.assertEqual(int(self.recipe["max_time_minutes"]), 15)

    def test_declares_a_chatml_response_template(self):
        self.assertIn("<|im_start|>assistant", self.recipe["response_template"])


if __name__ == "__main__":
    unittest.main()
