from pathlib import Path
from urllib.parse import urlparse
import re
import httpx
import logging
from typing import Optional

# Настройка логирования
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

DOWNLOADS_DIR = Path(__file__).resolve().parent.parent / "downloads"

_ALLOWED_EXTS = {".mp3", ".ogg", ".m4a", ".wav"}

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    ),
}


def _sanitize_filename(name: str) -> str:
    """Очищает имя файла от недопустимых символов."""
    if not name:
        return "track"

    # Заменяем недопустимые символы на подчеркивание
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", name).strip()

    # Убираем лишние пробелы в начале и конце
    cleaned = cleaned.strip()

    # Если после очистки строка пустая, возвращаем дефолтное значение
    return cleaned or "track"


def _is_valid_hitmos_url(url: str) -> bool:
    """Проверяет, является ли URL корректной ссылкой на hitmos.fm."""
    if not url:
        return False

    try:
        parsed = urlparse(url.strip())
        host = (parsed.hostname or "").lower()

        # Проверяем схему и домен
        is_valid_scheme = parsed.scheme in {"http", "https"}
        is_valid_host = host == "hitmos.fm" or host.endswith(".hitmos.fm")

        return is_valid_scheme and is_valid_host
    except Exception:
        return False


def _extract_song_id(url: str) -> Optional[int]:
    """Извлекает ID песни из URL."""
    if not url:
        return None

    try:
        match = re.search(r"/song/(\d+)", urlparse(url).path)
        return int(match.group(1)) if match else None
    except (ValueError, AttributeError):
        return None


async def _resolve_download_url(client: httpx.AsyncClient, url: str) -> tuple[str, str]:
    """
    Извлекает прямую ссылку на скачивание и название файла со страницы трека.

    Returns:
        Tuple containing download URL and display name (artist - title)
    """
    logger.info(f"Получение информации о треке: {url}")

    try:
        response = await client.get(url)
        response.raise_for_status()
    except httpx.HTTPStatusError as e:
        raise ValueError(f"Ошибка при получении страницы трека: {e.response.status_code}")
    except httpx.RequestError as e:
        raise ValueError(f"Ошибка соединения: {str(e)}")

    # Нормализуем экранированные кавычки в JSON-данных
    html = response.text.replace('\\"', '"')

    song_id = _extract_song_id(url)
    match = None

    if song_id is not None:
        # Пытаемся найти данные по конкретному ID
        pattern = (
            rf'\{{"id":{song_id},"title":"(?P<title>[^"]+)",'
            r'"artist":"(?P<artist>[^"]+)".*?'
            r'"download":"(?P<download>https://[^"]+)"'
        )
        match = re.search(pattern, html, re.DOTALL)

    if not match:
        # Запасной вариант: ищем первый трек с download на странице
        pattern = (
            r'"title":"(?P<title>[^"]+)","artist":"(?P<artist>[^"]+)".*?'
            r'"download":"(?P<download>https://[^"]+)"'
        )
        match = re.search(pattern, html, re.DOTALL)

    if not match:
        raise ValueError("На странице трека не найдена ссылка на скачивание.")

    # Очищаем название и артиста
    title = re.sub(r"[\\/:*?\"<>|]+", " ", match.group("title")).strip()
    artist = match.group("artist").strip()

    # Формируем читаемое имя
    display_name = f"{artist} - {title}" if artist and title else title or artist or "unknown_track"

    download_url = match.group("download")
    logger.info(f"Найден трек: {display_name}")

    return download_url, display_name


async def download_track_from_url(url: str) -> dict:
    """
    Скачивает трек с hitmos.fm по указанному URL.

    Args:
        url: Ссылка на страницу трека или прямой URL аудиофайла

    Returns:
        Dictionary with download information

    Raises:
        ValueError: If URL is invalid or download fails
    """
    # Валидация URL
    if not _is_valid_hitmos_url(url):
        raise ValueError("Укажите корректную ссылку на трек с hitmos.fm.")

    # Создаем директорию для загрузок
    DOWNLOADS_DIR.mkdir(parents=True, exist_ok=True)

    # Настраиваем заголовки
    headers = {**_HEADERS, "Referer": "https://hitmos.fm/"}

    async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=30.0,
            headers=headers
    ) as client:

        song_id = _extract_song_id(url)

        # Определяем URL для скачивания и имя файла
        if song_id is not None:
            # Это страница трека, нужно получить прямую ссылку
            file_url, display_name = await _resolve_download_url(client, url)
        else:
            # Предполагаем, что это прямая ссылка на файл
            file_url = url
            display_name = ""
            logger.info("Используется прямая ссылка на файл")

        # Скачиваем файл
        logger.info(f"Скачивание файла: {file_url}")
        try:
            response = await client.get(file_url)
            response.raise_for_status()
        except httpx.HTTPStatusError as e:
            raise ValueError(f"Ошибка при скачивании файла: {e.response.status_code}")
        except httpx.RequestError as e:
            raise ValueError(f"Ошибка соединения при скачивании: {str(e)}")

        # Проверяем тип контента
        content_type = (response.headers.get("content-type") or "").lower()
        if "text/html" in content_type:
            raise ValueError(
                "По ссылке открылась HTML-страница, а не прямой аудиофайл. "
                "Укажите корректную ссылку на трек с hitmos.fm."
            )

        # Определяем расширение файла
        parsed_path = Path(urlparse(str(response.url)).path)
        ext = parsed_path.suffix.lower()

        # Если расширение не поддерживается, используем .mp3 по умолчанию
        if ext not in _ALLOWED_EXTS:
            logger.warning(f"Неподдерживаемое расширение '{ext}', используется .mp3")
            ext = ".mp3"

        # Формируем имя файла
        if display_name:
            filename = f"{_sanitize_filename(display_name)}{ext}"
        else:
            # Для прямых ссылок используем имя из URL
            stem = parsed_path.stem or "hitmos_track"
            filename = f"{_sanitize_filename(stem)}{ext}"

        # Сохраняем файл
        target_path = DOWNLOADS_DIR / filename

        # Проверяем, не существует ли уже файл с таким именем
        if target_path.exists():
            logger.warning(f"Файл {filename} уже существует, будет перезаписан")

        target_path.write_bytes(response.content)

        file_size = len(response.content)
        logger.info(f"Файл сохранен: {target_path} ({file_size} байт)")

    return {
        "filename": filename,
        "saved_to": str(target_path),
        "size_bytes": file_size,
        "url": file_url,
    }
