import base64
import hashlib
import json
import re
import secrets
import webbrowser
from urllib.parse import urlencode, urlparse, parse_qs

import requests

# Pixiv Android app OAuth settings
CLIENT_ID = "MOBrBDS8blbauoSck0ZfDbtuzpyT"
CLIENT_SECRET = "lsACyCD94FhDUtGTXi3QzcFE2uU1hqtDaKeqrdwj"
REDIRECT_URI = "https://app-api.pixiv.net/web/v1/users/auth/pixiv/callback"
LOGIN_URL = "https://app-api.pixiv.net/web/v1/login"
AUTH_TOKEN_URL = "https://oauth.secure.pixiv.net/auth/token"
USER_AGENT = "PixivAndroidApp/5.0.234 (Android 11; Pixel 5)"


def generate_code_verifier():
    return secrets.token_urlsafe(32)


def generate_code_challenge(code_verifier):
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def extract_code(value):
    """Accept either the authorization code alone or the full callback URL."""
    value = value.strip().strip('"').strip("'")

    # If the user pasted a URL, extract ?code=... from it.
    if "://" in value or value.startswith("www."):
        parsed = urlparse(value if "://" in value else "https://" + value)
        params = parse_qs(parsed.query)
        codes = params.get("code")
        if codes:
            return codes[0]

        # Some browser URLs may encode the query unusually; try a safe fallback.
        match = re.search(r"(?:[?&])code=([^&#]+)", value)
        if match:
            from urllib.parse import unquote
            return unquote(match.group(1))

        raise ValueError(
            "URL yang ditempel tidak memiliki parameter 'code'. "
            "Pastikan salin URL callback lengkap dari address bar."
        )

    # Also accept a raw code, or a fragment copied from the URL.
    match = re.search(r"(?:^|[?&])code=([^&#]+)", value)
    if match:
        from urllib.parse import unquote
        return unquote(match.group(1))

    return value


def login():
    code_verifier = generate_code_verifier()
    code_challenge = generate_code_challenge(code_verifier)

    login_params = {
        "client": "pixiv-android",
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    login_url = f"{LOGIN_URL}?{urlencode(login_params)}"

    print("=" * 60)
    print("PIXIV LOGIN - MODE GAMPANG (TANPA F12)")
    print("=" * 60)
    print("Browser akan dibuka. Login ke akun Pixiv seperti biasa.")
    print("Kalau halaman menjadi blank setelah login:")
    print("  1. Klik address bar browser (bagian alamat situs).")
    print("  2. Salin URL lengkap yang ada di address bar.")
    print("  3. Tempel URL itu ke terminal di bawah.")
    print()
    print("Kalau URL callback tidak menampilkan 'code=', coba salin")
    print("alamat yang terlihat setelah halaman blank. Jangan kirim token")
    print("atau URL login ke orang lain.")
    print("=" * 60)

    try:
        opened = webbrowser.open(login_url)
        if not opened:
            print("\nBrowser tidak terbuka otomatis. Buka URL ini secara manual:\n")
            print(login_url)
    except Exception:
        print("\nBuka URL ini secara manual:\n")
        print(login_url)

    pasted = input("\nTempel URL callback lengkap (atau authorization code): ").strip()
    try:
        code = extract_code(pasted)
    except ValueError as exc:
        print(f"\nGagal membaca input: {exc}")
        return

    if not code:
        print("\nGagal: authorization code kosong.")
        return

    try:
        response = requests.post(
            AUTH_TOKEN_URL,
            data={
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "code": code,
                "code_verifier": code_verifier,
                "grant_type": "authorization_code",
                "include_policy": "true",
                "redirect_uri": REDIRECT_URI,
            },
            headers={"User-Agent": USER_AGENT},
            timeout=30,
        )
        try:
            data = response.json()
        except ValueError:
            print(f"\nPixiv mengembalikan respons yang bukan JSON (HTTP {response.status_code}).")
            print(response.text[:1000])
            return
    except requests.RequestException as exc:
        print(f"\nGagal menghubungi Pixiv: {exc}")
        return

    if response.ok and "access_token" in data and "refresh_token" in data:
        print("\nLOGIN BERHASIL! Refresh token:")
        print("=" * 60)
        print(data["refresh_token"])
        print("=" * 60)
        print("Simpan token ini secara privat. Jangan unggah ke GitHub atau bagikan.")
    else:
        print(f"\nLogin gagal (HTTP {response.status_code}). Respons Pixiv:")
        print(json.dumps(data, indent=2, ensure_ascii=False))
        print("\nPastikan URL/code berasal dari sesi login yang baru saja dibuka.")
        print("Authorization code biasanya hanya bisa dipakai sekali dan cepat kedaluwarsa.")


if __name__ == "__main__":
    login()
