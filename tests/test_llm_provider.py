import unittest

from llm_provider import configured_providers, extract_text, model_for, ProviderError


class MultiProviderTests(unittest.TestCase):
    def test_provider_order_skips_missing_credentials(self):
        env = {
            "GEMINI_API_KEY": "g",
            "GROQ_API_KEY": "q",
            "CLOUDFLARE_API_TOKEN": "c",
            "CLOUDFLARE_ACCOUNT_ID": "account",
            "CLOUDFLARE_MODEL": "@cf/example/model",
        }
        self.assertEqual(configured_providers(env), ["gemini", "groq", "cloudflare"])

    def test_cloudflare_requires_account_id_and_explicit_model(self):
        base = {"CLOUDFLARE_API_TOKEN": "token", "CLOUDFLARE_ACCOUNT_ID": "account"}
        self.assertEqual(configured_providers(base), [])
        self.assertEqual(configured_providers({**base, "CLOUDFLARE_MODEL": "@cf/example/model"}), ["cloudflare"])

    def test_cloudflare_review_model_can_be_configured_separately(self):
        env = {
            "CLOUDFLARE_API_TOKEN": "token",
            "CLOUDFLARE_ACCOUNT_ID": "account",
            "ENCEP_REVIEW_CLOUDFLARE_MODEL": "@cf/example/reviewer",
            "ENCEP_REVIEW_PROVIDER_ORDER": "cloudflare",
        }
        self.assertEqual(configured_providers(env, review=True), ["cloudflare"])
        self.assertEqual(model_for("cloudflare", env, review=True), "@cf/example/reviewer")

    def test_review_can_use_separate_provider_order(self):
        env = {
            "GEMINI_API_KEY": "g",
            "GROQ_API_KEY": "q",
            "ENCEP_REVIEW_PROVIDER_ORDER": "groq,gemini",
        }
        self.assertEqual(configured_providers(env, review=True), ["groq", "gemini"])

    def test_model_override(self):
        self.assertEqual(model_for("groq", {"GROQ_MODEL": "custom/model"}), "custom/model")

    def test_extracts_openai_compatible_response(self):
        payload = {"choices": [{"message": {"content": "valid response"}}]}
        self.assertEqual(extract_text("groq", payload), "valid response")

    def test_extracts_cloudflare_response(self):
        payload = {"success": True, "result": {"response": "hello"}}
        self.assertEqual(extract_text("cloudflare", payload), "hello")

    def test_rejects_unknown_response_shape(self):
        with self.assertRaises(ProviderError):
            extract_text("openrouter", {"choices": []})


if __name__ == "__main__":
    unittest.main()
