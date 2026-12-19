import unittest

from llm_provider import configured_providers, extract_text, model_for, ProviderError


class MultiProviderTests(unittest.TestCase):
    def test_provider_order_skips_missing_credentials(self):
        env = {
            "GEMINI_API_KEY": "g",
            "GROQ_API_KEY": "q",
            "CLOUDFLARE_API_TOKEN": "c",
            "CLOUDFLARE_ACCOUNT_ID": "account",
        }
        self.assertEqual(
            configured_providers(env),
            ["gemini", "groq", "cloudflare"],
        )

    def test_cloudflare_requires_account_id(self):
        env = {"CLOUDFLARE_API_TOKEN": "token"}
        self.assertEqual(configured_providers(env), [])

    def test_review_can_use_separate_provider_order(self):
        env = {
            "GEMINI_API_KEY": "g",
            "GROQ_API_KEY": "q",
            "ENCEP_REVIEW_PROVIDER_ORDER": "groq,gemini",
        }
        self.assertEqual(configured_providers(env, review=True), ["groq", "gemini"])

    def test_model_override(self):
        env = {"GROQ_MODEL": "custom/model"}
        self.assertEqual(model_for("groq", env), "custom/model")

    def test_extracts_openai_compatible_response(self):
        payload = {"choices": [{"message": {"content": "{\\"ok\\":true}"}}]}
        self.assertEqual(extract_text("groq", payload), '{"ok":true}')

    def test_extracts_cloudflare_response(self):
        payload = {"success": True, "result": {"response": "hello"}}
        self.assertEqual(extract_text("cloudflare", payload), "hello")

    def test_rejects_unknown_response_shape(self):
        with self.assertRaises(ProviderError):
            extract_text("openrouter", {"choices": []})


if __name__ == "__main__":
    unittest.main()
