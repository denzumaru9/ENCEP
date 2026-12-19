"""Bounded multi-provider text generation for ENCEP's coding and review workers.

Provider credentials are read only from environment variables. No provider is
required: unavailable providers are skipped, and every request fails closed
when no configured provider can return a response.
"""
import json
import os
import random
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


DEFAULT_ORDER = ("gemini", "groq", "openrouter", "cloudflare")
REVIEW_ORDER = ("groq", "openrouter", "cloudflare", "gemini")
DEFAULT_MODELS = {
    "gemini": "gemini-3.5-flash-lite",
    "groq": "openai/gpt-oss-20b",
    "openrouter": "openrouter/free",
    "cloudflare": "",  # require an explicit model to avoid deprecated/paid defaults
}
RETRYABLE_STATUS = {408, 429, 500, 502, 503, 504}


class ProviderError(RuntimeError):
    def __init__(self, provider, message, status=None):
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.status = status


def configured_providers(env=None, review=False):
    env = os.environ if env is None else env
    key_names = {
        "gemini": "GEMINI_API_KEY",
        "groq": "GROQ_API_KEY",
        "openrouter": "OPENROUTER_API_KEY",
        "cloudflare": "CLOUDFLARE_API_TOKEN",
    }
    setting = "ENCEP_REVIEW_PROVIDER_ORDER" if review else "ENCEP_PROVIDER_ORDER"
    default = REVIEW_ORDER if review else DEFAULT_ORDER
    requested = [x.strip().lower() for x in env.get(setting, ",".join(default)).split(",")]
    order = list(dict.fromkeys(x for x in requested if x in key_names))
    def cloudflare_model_configured():
        model_keys = ("ENCEP_REVIEW_CLOUDFLARE_MODEL", "CLOUDFLARE_MODEL") if review else ("ENCEP_CLOUDFLARE_MODEL", "CLOUDFLARE_MODEL")
        return any(env.get(key, "").strip() for key in model_keys)

    return [name for name in order if env.get(key_names[name], "").strip()
            and (name != "cloudflare" or (env.get("CLOUDFLARE_ACCOUNT_ID", "").strip() and cloudflare_model_configured()))]


def model_for(provider, env=None, review=False):
    env = os.environ if env is None else env
    prefix = "ENCEP_REVIEW_" if review else "ENCEP_"
    specific = env.get(prefix + provider.upper() + "_MODEL", "").strip()
    if specific:
        return specific
    if provider == "gemini":
        return env.get("GEMINI_REVIEW_MODEL" if review else "GEMINI_MODEL", DEFAULT_MODELS[provider]).strip()
    return env.get(provider.upper() + "_MODEL", DEFAULT_MODELS[provider]).strip()


def extract_text(provider, payload):
    if not isinstance(payload, dict):
        raise ProviderError(provider, "response was not a JSON object")
    choices = payload.get("choices")
    if isinstance(choices, list) and choices and isinstance(choices[0], dict):
        message = choices[0].get("message", {})
        if isinstance(message, dict) and isinstance(message.get("content"), str):
            return message["content"]
    result = payload.get("result")
    if isinstance(result, dict):
        for key in ("response", "text", "output"):
            if isinstance(result.get(key), str):
                return result[key]
    if isinstance(payload.get("response"), str):
        return payload["response"]
    raise ProviderError(provider, "response did not contain generated text")


def _openai_request(provider, prompt, model, env, json_mode):
    if provider == "groq":
        url, key = "https://api.groq.com/openai/v1/chat/completions", env["GROQ_API_KEY"]
    elif provider == "openrouter":
        url, key = "https://openrouter.ai/api/v1/chat/completions", env["OPENROUTER_API_KEY"]
    else:
        account = env["CLOUDFLARE_ACCOUNT_ID"].strip()
        url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions"
        key = env["CLOUDFLARE_API_TOKEN"]
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.1,
        "max_tokens": int(env.get("ENCEP_MAX_OUTPUT_TOKENS", "12000")),
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if provider == "openrouter":
        headers["HTTP-Referer"] = env.get("OPENROUTER_SITE_URL", "https://github.com/denzumaru9/encep")
        headers["X-Title"] = "ENCEP Autonomous Engineering"
    request = Request(url, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST")
    with urlopen(request, timeout=int(env.get("ENCEP_PROVIDER_TIMEOUT_SECONDS", "90"))) as response:
        raw = response.read().decode("utf-8")
    try:
        return extract_text(provider, json.loads(raw))
    except json.JSONDecodeError as exc:
        raise ProviderError(provider, f"invalid JSON response: {exc}") from exc


def _gemini_request(prompt, model, env, json_mode):
    try:
        from google import genai
    except ImportError as exc:
        raise ProviderError("gemini", "google-genai SDK is not installed") from exc
    client = genai.Client(api_key=env["GEMINI_API_KEY"])
    config = {"max_output_tokens": int(env.get("ENCEP_MAX_OUTPUT_TOKENS", "12000"))}
    if json_mode:
        config["response_mime_type"] = "application/json"
    try:
        response = client.models.generate_content(model=model, contents=prompt, config=config)
    except Exception as exc:
        raise ProviderError("gemini", f"{type(exc).__name__}: {str(exc)[:1200]}") from exc
    text = (response.text or "").strip()
    if not text:
        raise ProviderError("gemini", "empty response")
    return text


def generate_text(prompt, *, json_mode=False, review=False, env=None, sleep=time.sleep):
    """Try configured providers in order; retry transient failures once, then fail over."""
    env = os.environ if env is None else env
    providers = configured_providers(env, review=review)
    if not providers:
        raise ProviderError("none", "no provider credentials configured (Gemini, Groq, OpenRouter, Cloudflare)")
    failures = []
    for provider in providers:
        model = model_for(provider, env, review=review)
        for attempt in range(2):
            try:
                print(f"LLM provider={provider} model={model} attempt={attempt + 1}/2")
                if provider == "gemini":
                    return _gemini_request(prompt, model, env, json_mode), provider, model
                return _openai_request(provider, prompt, model, env, json_mode), provider, model
            except HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace")[:1000]
                error = ProviderError(provider, f"HTTP {exc.code}: {detail}", exc.code)
            except (URLError, TimeoutError, OSError) as exc:
                error = ProviderError(provider, f"network error: {str(exc)[:800]}")
            except ProviderError as exc:
                error = exc
            except Exception as exc:
                error = ProviderError(provider, f"{type(exc).__name__}: {str(exc)[:800]}")
            failures.append(str(error))
            transient = error.status in RETRYABLE_STATUS or error.status is None
            if attempt == 0 and transient:
                delay = min(2 ** attempt + random.random(), 3)
                print(f"Temporary {provider} failure; retrying once in {delay:.1f}s: {error}")
                sleep(delay)
                continue
            print(f"Provider {provider} unavailable; failover: {error}")
            break
    raise ProviderError("all", "all configured providers failed: " + " | ".join(failures)[-5000:])
