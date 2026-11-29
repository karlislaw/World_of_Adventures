# World of Adventures: publikacja na GitHub Pages (etap 1)

## 1. Konto i repozytorium na GitHubie
1. Załóż konto na github.com (jeśli nie masz).
2. Kliknij **+ → New repository**. Nazwa np. `world-of-adventures`, widoczność **Public** (darmowe Pages działają tylko dla publicznych), **bez** README/licencji z kreatora.
3. Na stronie nowego repozytorium kliknij **uploading an existing file** i przeciągnij **zawartość tego folderu** (wszystkie pliki z tego folderu, w tym ikony PNG). Nie wrzucaj samego zipa, tylko jego zawartość. Kliknij **Commit changes**.
   Na telefonie łatwiej przez przeglądarkę w trybie „Wersja na komputer”.

## 2. Włączenie Pages
1. W repozytorium: **Settings → Pages**.
2. W **Build and deployment → Source** wybierz **Deploy from a branch**, branch **main**, folder **/(root)**, **Save**.
3. Po 1-3 minutach strona pokaże adres: `https://TWOJANAZWA.github.io/world-of-adventures/`.

## 3. Logowanie Google (Google Cloud)
Platforma uwierzytelniania Google → **Klienci** → klient „Geo World” → **Autoryzowane źródła JavaScript** → **Dodaj URI**:
`https://TWOJANAZWA.github.io` (tylko źródło: bez nazwy repozytorium i bez `/` na końcu). Zapisz.
Przed zaproszeniem innych: **Odbiorcy → Opublikuj aplikację**.

## 4. Klucz MapTiler
W koncie MapTiler (Account → Keys) ogranicz klucz do swojej domeny (`TWOJANAZWA.github.io`), żeby nikt nie zużył Twojego limitu.

## 5. Test
Otwórz adres z punktu 2 w Chrome na telefonie: Zaloguj → Start. Z menu Chrome (⋮) możesz wybrać **Zainstaluj aplikację** / **Dodaj do ekranu głównego**.

## Aktualizacja gry
Wgraj zmienione pliki do repozytorium (**Add file → Upload files**, nadpisz). Po minucie-dwóch zmiany są na żywo. Czasem trzeba odświeżyć stronę dwa razy.

## Uwagi
- Zapisy w przeglądarce (ekwipunek) są osobne dla każdego adresu, więc nie przeniosą się z `localhost`.
- Plik `.nojekyll` musi zostać (wyłącza przetwarzanie Jekyll).
- Nie wrzucaj do repozytorium klucza tajnego klienta Google (`GOCSPX-...`).
