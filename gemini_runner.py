import os
from google import genai

def main():
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY tidak ditemukan di environment variables.")

    client = genai.Client(api_key=api_key)
    prompt = os.environ.get("USER_PROMPT", "Halo Gemini, periksa repositori ini.")

    repo_files = []
    for root, dirs, files in os.walk("."):
        if ".git" in root or "node_modules" in root or "__pycache__" in root:
            continue
        for f in files:
            repo_files.append(os.path.join(root, f))

    file_list_str = "\n".join(repo_files[:50])
    full_prompt = f"{prompt}\n\nDaftar file di repositori:\n{file_list_str}"

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=full_prompt,
    )

    output_text = response.text or "Tidak ada respons dari Gemini."
    print("=== HASIL GEMINI ===")
    print(output_text)

    with open("GEMINI_REPORT.md", "w", encoding="utf-8") as f:
        f.write("# Laporan Otomatisasi Gemini AI\n\n")
        f.write(output_text)

if __name__ == "__main__":
    main()
